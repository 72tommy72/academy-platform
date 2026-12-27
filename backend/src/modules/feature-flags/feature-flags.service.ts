import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { In, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { CacheService } from 'src/infra/cache/cache.service';
import { User } from '../users/entities/user.entity';
import { UpdateFeatureFlagDto } from './dto/feature-flag.dto';
import { FeatureFlag } from './entities/feature-flag.entity';
import { FEATURES, FeatureKey, isFeatureKey } from './features';

export interface FlagState {
  key: FeatureKey;
  description: string;
  enabled: boolean;
  rolloutPercent: number;
  roles: string[];
  userIds: string[];
  note: string | null;
  /** false = running on the default from the code */
  overridden: boolean;
  updatedAt: string | null;
}

type Viewer = Pick<AuthUser, 'id' | 'role'> | null | undefined;

/**
 * Turns features on and off without a deploy: globally, for some roles, for
 * a stable percentage of users, or for named testers. The flag table is
 * cached (Redis or memory) and invalidated on every change, on every
 * instance.
 */
@Injectable()
export class FeatureFlagsService {
  constructor(
    @InjectRepository(FeatureFlag)
    private readonly flags: Repository<FeatureFlag>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly cache: CacheService,
  ) {}

  async isEnabled(key: FeatureKey, user?: Viewer): Promise<boolean> {
    const state = (await this.states()).find((f) => f.key === key)!;
    return evaluate(state, user);
  }

  /**
   * The flag itself, for background jobs that evaluate it for many users
   * (with the exported `evaluate`) instead of one request's user.
   */
  async state(key: FeatureKey): Promise<FlagState> {
    return (await this.states()).find((f) => f.key === key)!;
  }

  /** 404 when the feature is off for this user: it simply isn't there. */
  async assertEnabled(key: FeatureKey, user?: Viewer) {
    if (!(await this.isEnabled(key, user))) {
      throw new NotFoundException('This feature is not available');
    }
  }

  /** Every flag evaluated for one user (for the frontend). */
  async evaluateAll(user?: Viewer) {
    const states = await this.states();
    return Object.fromEntries(
      states.map((state) => [state.key, evaluate(state, user)]),
    ) as Record<FeatureKey, boolean>;
  }

  /** Admin view: every known flag, its default and its override. */
  async list() {
    return this.withTesters(await this.states());
  }

  async update(key: string, dto: UpdateFeatureFlagDto, actorId: string) {
    if (!isFeatureKey(key)) throw new NotFoundException('Unknown feature flag');
    await this.flags.save(
      this.flags.create({
        key,
        enabled: dto.enabled,
        rolloutPercent: dto.rolloutPercent ?? 100,
        roles: [...new Set(dto.roles ?? [])],
        userIds: [...new Set(dto.userIds ?? [])],
        note: dto.note ?? null,
        updatedById: actorId,
      }),
    );
    await this.cache.invalidate('flags');
    return (await this.list()).find((f) => f.key === key)!;
  }

  /** Back to the default from the code. */
  async reset(key: string) {
    if (!isFeatureKey(key)) throw new NotFoundException('Unknown feature flag');
    await this.flags.delete({ key });
    await this.cache.invalidate('flags');
    return (await this.list()).find((f) => f.key === key)!;
  }

  /** The named testers (`userIds`) with their name and picture, for the admin screen. */
  private async withTesters(states: FlagState[]) {
    const ids = [...new Set(states.flatMap((s) => s.userIds))];
    const users = ids.length
      ? await this.users.find({
          where: { id: In(ids) },
          withDeleted: true,
          select: {
            id: true,
            userName: true,
            email: true,
            avatar: true,
            deletedAt: true,
          },
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));
    return states.map((state) => ({
      ...state,
      /** Unknown ids (accounts purged since) are left out */
      users: state.userIds.flatMap((id) => {
        const user = byId.get(id);
        return user ? [user] : [];
      }),
    }));
  }

  private async states(): Promise<FlagState[]> {
    const rows = await this.cache.wrap(
      'flags',
      'all',
      () => this.flags.find(),
      300,
    );
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return (Object.keys(FEATURES) as FeatureKey[]).map((key) => {
      const row = byKey.get(key);
      return {
        key,
        description: FEATURES[key].description,
        enabled: row ? row.enabled : FEATURES[key].default,
        rolloutPercent: row?.rolloutPercent ?? 100,
        roles: row?.roles ?? [],
        userIds: row?.userIds ?? [],
        note: row?.note ?? null,
        overridden: !!row,
        updatedAt: row?.updatedAt
          ? new Date(row.updatedAt).toISOString()
          : null,
      };
    });
  }
}

/** Pure evaluation of a flag for a user. */
export function evaluate(
  flag: {
    key: string;
    enabled: boolean;
    rolloutPercent: number;
    roles: string[];
    userIds: string[];
  },
  user?: Viewer,
): boolean {
  if (user && flag.userIds.includes(user.id)) return true;
  if (!flag.enabled) return false;
  if (flag.roles.length && (!user || !flag.roles.includes(user.role))) {
    return false;
  }
  if (flag.rolloutPercent >= 100) return true;
  if (!user || flag.rolloutPercent <= 0) return false;
  return rolloutBucket(flag.key, user.id) < flag.rolloutPercent;
}

/** Stable 0-99 bucket per (flag, user): raising the percentage only adds users. */
export function rolloutBucket(key: string, userId: string) {
  const hash = createHash('sha256').update(`${key}:${userId}`).digest();
  return hash.readUInt32BE(0) % 100;
}
