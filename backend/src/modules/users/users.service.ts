import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, IsNull, Not, Repository } from 'typeorm';
import {
  Events,
  SessionsRevokedEvent,
  UserDeletedEvent,
  UserSuspendedEvent,
} from 'src/common/events';
import { Role } from 'src/common/enums/role.enum';
import { CacheService } from 'src/infra/cache/cache.service';
import { isLocale, DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { MailService } from 'src/infra/mail/mail.service';
import { escapeLike, paginate, toSkipTake } from 'src/common/pagination';
import { UploadPurpose } from '../uploads/entities/upload.entity';
import { UploadService } from '../uploads/upload.service';
import { User } from './entities/user.entity';
import {
  AdminChangeEmailDto,
  DeleteAccountDto,
  ListUsersQuery,
  SuspendUserDto,
  UpdateProfileDto,
  UpdateRoleDto,
} from './dto/user.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly events: EventEmitter2,
    private readonly cache: CacheService,
    private readonly uploads: UploadService,
    private readonly mail: MailService,
  ) {}

  async findAll(query: ListUsersQuery) {
    const base: FindOptionsWhere<User> = {
      ...(query.deleted && { deletedAt: Not(IsNull()) }),
      ...(query.role && { role: query.role }),
      ...(query.suspended !== undefined && {
        suspendedAt: query.suspended ? Not(IsNull()) : IsNull(),
      }),
    };
    const term = query.search ? `%${escapeLike(query.search)}%` : undefined;
    const where = term
      ? [
          { ...base, email: ILike(term) },
          { ...base, userName: ILike(term) },
        ]
      : base;

    const [data, total] = await this.users.findAndCount({
      where,
      withDeleted: !!query.deleted,
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });
    return paginate(data, total, query);
  }

  async findById(id: string) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** Admin view of one account, deleted ones included (to recover them). */
  async findForAdmin(id: string) {
    const user = await this.users.findOne({ where: { id }, withDeleted: true });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateProfile(id: string, dto: UpdateProfileDto) {
    await this.findById(id);
    await this.users.update(id, {
      ...(dto.userName !== undefined && { userName: dto.userName }),
      ...(dto.phone !== undefined && { phone: dto.phone || null }),
      ...(dto.bio !== undefined && { bio: dto.bio || null }),
      ...(dto.locale !== undefined && { locale: dto.locale }),
    });
    await this.catalogChanged(); // instructor names and bios are public
    return this.findById(id);
  }

  /** Sets the profile picture (replacing the previous one). */
  async setAvatar(id: string, file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException(
        'An image is required (field name: "image")',
      );
    }
    const current = await this.users.findOne({
      where: { id },
      select: { id: true, avatarPublicId: true },
    });
    if (!current) throw new NotFoundException('User not found');
    const stored = await this.uploads.upload(file, 'images/avatars', {
      uploadedById: id,
      purpose: UploadPurpose.AVATAR,
    });
    await this.users.update(id, {
      avatar: stored.url,
      avatarPublicId: stored.publicId,
    });
    // The old picture goes only once the new one is saved.
    if (current.avatarPublicId) {
      await this.uploads.destroy(current.avatarPublicId, 'image');
    }
    await this.catalogChanged(); // instructors' pictures are public
    return this.findById(id);
  }

  async removeAvatar(id: string) {
    const current = await this.users.findOne({
      where: { id },
      select: { id: true, avatarPublicId: true },
    });
    if (!current) throw new NotFoundException('User not found');
    await this.users.update(id, { avatar: null, avatarPublicId: null });
    if (current.avatarPublicId) {
      await this.uploads.destroy(current.avatarPublicId, 'image');
    }
    await this.catalogChanged();
    return this.findById(id);
  }

  async updateRole(actorId: string, id: string, dto: UpdateRoleDto) {
    if (actorId === id)
      throw new BadRequestException('You cannot change your own role');
    await this.findById(id);
    await this.users.update(id, { role: dto.role });
    // Force existing tokens (which carry the old role) to be re-issued.
    await this.users.increment({ id }, 'tokenVersion', 1);
    await this.sessionsRevoked(id);
    await this.catalogChanged();
    return this.findById(id);
  }

  /**
   * [Admin] For someone who lost access to their email: the new address is
   * set directly (the admin checked who they are). Every session ends; both
   * addresses are told, and they log in with the new one (or reset their
   * password through it).
   */
  async changeEmail(actorId: string, id: string, dto: AdminChangeEmailDto) {
    if (actorId === id) {
      throw new BadRequestException(
        'Change your own email from your account (POST /auth/change-email)',
      );
    }
    const user = await this.users.findOne({
      where: { id },
      select: {
        id: true,
        email: true,
        userName: true,
        locale: true,
        role: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role === Role.ADMIN) {
      // An admin account's email (its way to reset the password) is changed
      // only by its owner.
      throw new BadRequestException(
        'Admins change their own email from their account',
      );
    }
    if (dto.email === user.email) {
      throw new BadRequestException('This is already their email');
    }
    if (await this.users.exists({ where: { email: dto.email } })) {
      throw new ConflictException('Email already registered');
    }
    await this.users.update(id, {
      email: dto.email,
      isConfirmed: true,
      pendingEmail: null,
      emailChangeCodeHash: null,
      emailChangeExpires: null,
      emailChangeAttempts: 0,
      // A reset code sent to the old address stops working
      resetCodeHash: null,
      resetCodeExpires: null,
      resetAttempts: 0,
    });
    await this.users.increment({ id }, 'tokenVersion', 1);
    await this.sessionsRevoked(id);
    const locale = isLocale(user.locale) ? user.locale : DEFAULT_LOCALE;
    for (const [to, toNewAddress] of [
      [user.email, false],
      [dto.email, true],
    ] as const) {
      await this.mail.sendEmailChanged(
        to,
        user.userName,
        { newEmail: dto.email, byAdmin: true, toNewAddress },
        locale,
      );
    }
    return this.findById(id);
  }

  /**
   * Soft delete: the account disappears for the app (sessions end, the email
   * can be used again) but its history — orders, earnings, reviews — stays,
   * and an admin can recover it.
   */
  async delete(actorId: string, id: string) {
    if (actorId === id)
      throw new BadRequestException('You cannot delete your own account here');
    await this.findById(id);
    await this.softDelete(id);
    return { message: 'User deleted successfully', id };
  }

  /** The user closes their own account (password required when they have one). */
  async deleteMe(id: string, dto: DeleteAccountDto) {
    const user = await this.users.findOne({
      where: { id },
      select: { id: true, role: true, password: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role === Role.ADMIN) {
      throw new BadRequestException(
        'Admins cannot close their own account: ask another admin',
      );
    }
    if (
      user.password &&
      !(dto.password && (await bcrypt.compare(dto.password, user.password)))
    ) {
      throw new ForbiddenException('Wrong password');
    }
    await this.softDelete(id);
    return { message: 'Your account was closed', id };
  }

  /** Admin: brings a deleted account back (unless its email was taken since). */
  async recover(id: string) {
    const user = await this.users.findOne({ where: { id }, withDeleted: true });
    if (!user?.deletedAt) throw new NotFoundException('Deleted user not found');
    if (await this.users.exists({ where: { email: user.email } })) {
      throw new ConflictException(
        'Another account uses this email now: the account cannot be recovered',
      );
    }
    await this.users.restore(id);
    await this.catalogChanged();
    return this.findById(id);
  }

  private async softDelete(id: string) {
    // Every session ends (their rows go with SESSIONS_REVOKED).
    await this.users.increment({ id }, 'tokenVersion', 1);
    await this.users.softDelete(id);
    await this.catalogChanged();
    await this.sessionsRevoked(id);
    await this.events.emitAsync(Events.USER_DELETED, {
      userId: id,
    } satisfies UserDeletedEvent);
  }

  /** Course pages and instructor profiles show user data. */
  private catalogChanged() {
    return this.cache.invalidate('catalog');
  }

  private async sessionsRevoked(userId: string) {
    await this.events.emitAsync(Events.SESSIONS_REVOKED, {
      userId,
    } satisfies SessionsRevokedEvent);
  }

  /**
   * Blocks an account: every session ends now and logging in is refused
   * until an admin lifts the suspension. Content stays as it is.
   */
  async suspend(actorId: string, id: string, dto: SuspendUserDto) {
    if (actorId === id) {
      throw new BadRequestException('You cannot suspend your own account');
    }
    const user = await this.findById(id);
    if (user.role === Role.ADMIN) {
      throw new BadRequestException(
        'Admins cannot be suspended: change their role first',
      );
    }
    const result = await this.users.update(
      { id, suspendedAt: IsNull() },
      {
        suspendedAt: new Date(),
        suspensionReason: dto.reason,
      },
    );
    if (!result.affected) {
      throw new ConflictException('This account is already suspended');
    }
    await this.users.increment({ id }, 'tokenVersion', 1);
    await this.sessionsRevoked(id);
    await this.events.emitAsync(Events.USER_SUSPENDED, {
      userId: id,
      reason: dto.reason,
    } satisfies UserSuspendedEvent);
    return this.findById(id);
  }

  async unsuspend(id: string) {
    const result = await this.users.update(
      { id, suspendedAt: Not(IsNull()) },
      { suspendedAt: null, suspensionReason: null },
    );
    if (!result.affected) {
      await this.findById(id);
      throw new ConflictException('This account is not suspended');
    }
    return this.findById(id);
  }
}
