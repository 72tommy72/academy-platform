import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  Events,
  PayoutAccountChangedEvent,
  PayoutEvent,
} from 'src/common/events';
import { paginate, toSkipTake } from 'src/common/pagination';
import { fromMinor, toMinor } from '../commerce/pricing.service';
import { User } from '../users/entities/user.entity';
import { EarningsService, PAYABLE_EARNINGS } from './earnings.service';
import { Earning } from './entities/earning.entity';
import { PayoutAccount } from './entities/payout-account.entity';
import { Payout } from './entities/payout.entity';
import { isValidIban } from './iban';
import { PayoutMethod, PayoutStatus } from './payouts.enums';
import {
  ListPayoutsQuery,
  PayoutAccountDto,
  PayPayoutDto,
  RejectPayoutDto,
  RequestPayoutDto,
} from './dto/payouts.dto';

const EGYPT_MOBILE = /^01[0125]\d{8}$/;
const BANK_ACCOUNT = /^\d{6,24}$/;
const INSTAPAY_ADDRESS = /^[a-z0-9._-]{3,50}@instapay$/;
const OPEN = [PayoutStatus.REQUESTED, PayoutStatus.PROCESSING];

/**
 * Instructor payouts: the available balance (earnings past the refund window)
 * is requested in one go, then paid manually by an admin (bank transfer,
 * InstaPay, wallet).
 *
 *   requested ──start──▶ processing ──pay──▶ paid
 *       │                    │
 *     cancel (instructor)  reject (admin) ──▶ earnings released
 *     reject (admin)
 *
 * `start` freezes the amount (refunds that came in meanwhile are deducted),
 * so the admin sends exactly what the payout says and the instructor can't
 * cancel or redirect it while the transfer is being made.
 */
@Injectable()
export class PayoutsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(Payout) private readonly payouts: Repository<Payout>,
    @InjectRepository(PayoutAccount)
    private readonly accounts: Repository<PayoutAccount>,
    private readonly earnings: EarningsService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
  ) {}

  get minimum() {
    return this.config.get<number>('PAYOUT_MINIMUM', 100);
  }

  /** Hours after a destination change during which no payout can be requested */
  get cooldownHours() {
    return this.config.get<number>('PAYOUT_ACCOUNT_COOLDOWN_HOURS', 24);
  }

  // ---------------------------------------------------------------------------
  // Instructor
  // ---------------------------------------------------------------------------

  /** Balances + the rules that apply to them. */
  async summary(user: AuthUser) {
    const [balances, account, open] = await Promise.all([
      this.earnings.balances(user.id),
      this.accounts.findOne({ where: { userId: user.id } }),
      this.payouts.find({
        where: { instructorId: user.id, status: In(OPEN) },
        select: {
          id: true,
          status: true,
          currency: true,
          amount: true,
          createdAt: true,
        },
      }),
    ]);
    const cooldownEndsAt = account ? this.cooldownEnd(account) : null;
    return {
      balances,
      openPayouts: open,
      hasPayoutAccount: !!account,
      /** Payouts can be requested again from this time (after a destination change) */
      payoutsBlockedUntil:
        cooldownEndsAt && cooldownEndsAt > new Date() ? cooldownEndsAt : null,
      rules: {
        platformFeePercent: this.earnings.feePercent,
        holdDays: this.earnings.holdDays,
        minimumPayout: this.minimum,
        accountChangeCooldownHours: this.cooldownHours,
      },
    };
  }

  async getAccount(userId: string) {
    const account = await this.accounts.findOne({ where: { userId } });
    if (!account) throw new NotFoundException('No payout details yet');
    return account;
  }

  /**
   * Sets where payouts go. Changing the destination is a favourite of account
   * takeovers, so the owner is emailed and payouts are blocked for a cooldown.
   */
  async saveAccount(userId: string, dto: PayoutAccountDto) {
    const next = this.normalizeAccount(dto);
    const current = await this.accounts.findOne({ where: { userId } });
    const destinationChanged =
      !current ||
      current.method !== next.method ||
      current.accountNumber !== next.accountNumber;

    await this.accounts.upsert(
      {
        userId,
        ...next,
        ...(destinationChanged && { destinationUpdatedAt: new Date() }),
      },
      { conflictPaths: ['userId'] },
    );
    if (destinationChanged) {
      await this.events.emitAsync(Events.PAYOUT_ACCOUNT_CHANGED, {
        userId,
        method: next.method,
        maskedAccount: `•••• ${next.accountNumber.slice(-4)}`,
      } satisfies PayoutAccountChangedEvent);
    }
    return this.getAccount(userId);
  }

  /** Requests the whole available balance in one currency. */
  async request(user: AuthUser, dto: RequestPayoutDto) {
    const currency = dto.currency ?? 'EGP';
    const payout = await this.db.transaction(async (em) => {
      await this.lock(em, `payout:${user.id}`);

      const account = await em.findOne(PayoutAccount, {
        where: { userId: user.id },
      });
      if (!account) {
        throw new BadRequestException(
          'Add your payout details first (PUT /payouts/account)',
        );
      }
      const cooldownEnd = this.cooldownEnd(account);
      if (cooldownEnd > new Date()) {
        throw new ConflictException(
          `Your payout details changed recently: payouts can be requested again from ${cooldownEnd.toISOString()}`,
        );
      }
      if (
        await em.exists(Payout, {
          where: { instructorId: user.id, currency, status: In(OPEN) },
        })
      ) {
        throw new ConflictException(
          `You already have a ${currency} payout waiting to be processed`,
        );
      }

      const rows = await em.query<{ id: string; net: string }[]>(
        `SELECT e.id, e.net FROM earnings e
          LEFT JOIN orders o ON o.id = e."orderId"
          WHERE e."instructorId" = $1 AND e.currency = $2 AND ${PAYABLE_EARNINGS}
          FOR UPDATE OF e`,
        [user.id, currency],
      );
      const totalMinor = rows.reduce((s, r) => s + toMinor(Number(r.net)), 0);
      if (totalMinor < toMinor(this.minimum) || totalMinor <= 0) {
        throw new BadRequestException(
          `Your available balance (${fromMinor(totalMinor)} ${currency}) is below the minimum payout of ${this.minimum} ${currency}`,
        );
      }

      const created = await em.save(
        em.create(Payout, {
          instructorId: user.id,
          currency,
          amount: fromMinor(totalMinor),
          status: PayoutStatus.REQUESTED,
          destination: {
            method: account.method,
            accountName: account.accountName,
            accountNumber: account.accountNumber,
            bankName: account.bankName,
          },
          destinationUpdatedAt: account.destinationUpdatedAt,
        }),
      );
      await em.query(
        `UPDATE earnings SET "payoutId" = $1 WHERE id = ANY($2::uuid[])`,
        [created.id, rows.map((r) => r.id)],
      );
      return created;
    });

    await this.emit(Events.PAYOUT_REQUESTED, payout);
    return payout;
  }

  async findMine(user: AuthUser, query: ListPayoutsQuery) {
    const [data, total] = await this.payouts.findAndCount({
      where: {
        instructorId: user.id,
        ...(query.status && { status: query.status }),
      },
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });
    return paginate(data, total, query);
  }

  /** The instructor withdraws a payout nobody started processing yet. */
  cancel(id: string, user: AuthUser) {
    return this.close(id, PayoutStatus.CANCELLED, {
      from: [PayoutStatus.REQUESTED],
      ownerId: user.id,
      note: null,
      processedById: null,
    });
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async findAll(query: ListPayoutsQuery) {
    const [rows, total] = await this.payouts.findAndCount({
      where: {
        ...(query.status && { status: query.status }),
        ...(query.instructorId && { instructorId: query.instructorId }),
      },
      relations: { instructor: true },
      select: {
        instructor: {
          id: true,
          userName: true,
          email: true,
          avatar: true,
          suspendedAt: true,
        },
      },
      order: { createdAt: 'ASC' }, // oldest requests first
      ...toSkipTake(query),
    });
    return paginate(await this.describe(rows), total, query);
  }

  /**
   * What each payout pays for (`sources`: sales, subscriptions, affiliate
   * commissions) and, for a requested one, why it can't be started yet
   * (`blockedReason`), so the admin queue shows it before clicking.
   */
  private async describe(payouts: Payout[]) {
    if (!payouts.length) return [];
    const rows = await this.db.query<
      { payoutId: string; types: string[]; affiliateSuspended: boolean }[]
    >(
      `SELECT e."payoutId", array_agg(DISTINCT e.type::text) AS types,
              COALESCE(bool_or(e.type = 'affiliate' AND a."isActive" = false), false)
                AS "affiliateSuspended"
         FROM earnings e
         LEFT JOIN affiliates a ON a."userId" = e."instructorId"
        WHERE e."payoutId" = ANY($1::uuid[])
        GROUP BY e."payoutId"`,
      [payouts.map((p) => p.id)],
    );
    const byId = new Map(rows.map((r) => [r.payoutId, r]));
    const SOURCES: Record<string, string> = {
      sale: 'sales',
      refund: 'sales',
      subscription: 'subscriptions',
      subscription_refund: 'subscriptions',
      affiliate: 'affiliate_commissions',
      affiliate_refund: 'affiliate_commissions',
    };
    return payouts.map((payout) => {
      const row = byId.get(payout.id);
      // Why "Start" (requested) or "Mark as paid" (processing) would be refused.
      const open =
        payout.status === PayoutStatus.REQUESTED ||
        payout.status === PayoutStatus.PROCESSING;
      const blockedReason = !open
        ? null
        : !payout.instructor
          ? 'account_deleted'
          : payout.instructor.suspendedAt
            ? 'user_suspended'
            : payout.status === PayoutStatus.REQUESTED &&
                row?.affiliateSuspended
              ? 'affiliate_suspended'
              : null;
      return {
        ...payout,
        sources: [
          ...new Set((row?.types ?? []).map((t) => SOURCES[t] ?? t)),
        ].sort(),
        blockedReason,
      };
    });
  }

  /** A payout with the earnings it covers. */
  async findOne(id: string) {
    const payout = await this.payouts.findOne({
      where: { id },
      relations: { instructor: true },
      select: {
        instructor: {
          id: true,
          userName: true,
          email: true,
          avatar: true,
          suspendedAt: true,
        },
      },
    });
    if (!payout) throw new NotFoundException('Payout not found');
    const entries = await this.db.getRepository(Earning).find({
      where: { payoutId: id },
      order: { createdAt: 'ASC' },
    });
    const [described] = await this.describe([payout]);
    return { ...described, entries };
  }

  /**
   * The admin takes the payout to send the money. Refunds of covered sales
   * that arrived since the request are deducted here, so the amount returned
   * is exactly what has to be transferred. A payout with nothing left to pay
   * is rejected automatically.
   */
  async start(id: string, admin: AuthUser) {
    const result = await this.db.transaction(async (em) => {
      const payout = await em.findOne(Payout, {
        where: { id },
        relations: { instructor: true },
      });
      if (!payout) throw new NotFoundException('Payout not found');
      await this.lock(em, `payout:${payout.instructorId}`);
      const current = await em.findOneOrFail(Payout, { where: { id } });
      if (current.status !== PayoutStatus.REQUESTED) {
        throw new ConflictException(
          `A ${current.status} payout can't be started`,
        );
      }
      this.assertPayable(payout, admin);
      await this.assertAffiliateActive(em, id);

      // Reversals of rows in this payout (refunded sales, commissions and
      // subscription shares) that aren't attached anywhere yet.
      await em.query(
        `UPDATE earnings r SET "payoutId" = $1
           FROM earnings s
          WHERE s."payoutId" = $1 AND r."payoutId" IS NULL
            AND r."instructorId" = s."instructorId"
            AND (
                 (s.type = 'sale' AND r.type = 'refund'
                  AND r."orderItemId" = s."orderItemId")
              OR (s.type = 'affiliate' AND r.type = 'affiliate_refund'
                  AND r."orderItemId" = s."orderItemId")
              OR (s.type = 'subscription' AND r.type = 'subscription_refund'
                  AND r."subscriptionPeriodId" = s."subscriptionPeriodId"
                  AND r."courseId" IS NOT DISTINCT FROM s."courseId"))`,
        [id],
      );
      const [{ total }] = await em.query<{ total: string | null }[]>(
        `SELECT SUM(net) AS total FROM earnings WHERE "payoutId" = $1`,
        [id],
      );
      const amountMinor = toMinor(Number(total ?? 0));

      if (amountMinor <= 0) {
        await em.update(Payout, id, {
          status: PayoutStatus.REJECTED,
          amount: 0,
          note: 'Every sale in this payout was refunded before it was processed',
          processedById: admin.id,
          processedAt: new Date(),
        });
        await em.update(Earning, { payoutId: id }, { payoutId: null });
        return {
          payout: await em.findOneOrFail(Payout, { where: { id } }),
          rejected: true,
        };
      }

      await em.update(Payout, id, {
        status: PayoutStatus.PROCESSING,
        amount: fromMinor(amountMinor),
        processedById: admin.id,
      });
      return {
        payout: await em.findOneOrFail(Payout, { where: { id } }),
        rejected: false,
      };
    });

    if (result.rejected) {
      await this.emit(Events.PAYOUT_REJECTED, result.payout, {
        reason: result.payout.note,
      });
    }
    return this.findOne(id);
  }

  /** Records that the money was sent. */
  async pay(id: string, admin: AuthUser, dto: PayPayoutDto) {
    const payout = await this.payouts.findOne({
      where: { id },
      relations: { instructor: true },
    });
    if (!payout) throw new NotFoundException('Payout not found');
    if (payout.status !== PayoutStatus.PROCESSING) {
      throw new ConflictException(
        payout.status === PayoutStatus.REQUESTED
          ? 'Start the payout first (POST /admin/payouts/:id/start), send the money, then record it'
          : `A ${payout.status} payout can't be paid`,
      );
    }
    this.assertPayable(payout, admin);

    const result = await this.payouts.update(
      { id, status: PayoutStatus.PROCESSING },
      {
        status: PayoutStatus.PAID,
        reference: dto.reference,
        note: dto.note ?? null,
        processedById: admin.id,
        processedAt: new Date(),
      },
    );
    if (!result.affected) {
      throw new ConflictException('This payout was just changed, reload it');
    }
    const paid = await this.payouts.findOneOrFail({ where: { id } });
    await this.emit(Events.PAYOUT_PAID, paid, { reference: dto.reference });
    return paid;
  }

  /** Refuses a payout: its earnings become available again. */
  reject(id: string, admin: AuthUser, dto: RejectPayoutDto) {
    return this.close(id, PayoutStatus.REJECTED, {
      from: OPEN,
      note: dto.reason,
      processedById: admin.id,
    });
  }

  // ---------------------------------------------------------------------------

  private async close(
    id: string,
    status: PayoutStatus.REJECTED | PayoutStatus.CANCELLED,
    options: {
      from: PayoutStatus[];
      ownerId?: string;
      note: string | null;
      processedById: string | null;
    },
  ) {
    const payout = await this.db.transaction(async (em) => {
      const current = await em.findOne(Payout, { where: { id } });
      if (
        !current ||
        (options.ownerId && current.instructorId !== options.ownerId)
      ) {
        throw new NotFoundException('Payout not found');
      }
      await this.lock(em, `payout:${current.instructorId}`);

      const result = await em
        .createQueryBuilder()
        .update(Payout)
        .set({
          status,
          note: options.note,
          processedById: options.processedById,
          processedAt: new Date(),
        })
        .where('id = :id AND status IN (:...from)', { id, from: options.from })
        .execute();
      if (!result.affected) {
        const latest = await em.findOneOrFail(Payout, { where: { id } });
        throw new ConflictException(
          latest.status === PayoutStatus.PROCESSING
            ? 'This payout is being processed by an admin and can no longer be cancelled'
            : `A ${latest.status} payout can't be ${status}`,
        );
      }
      await em.update(Earning, { payoutId: id }, { payoutId: null });
      return em.findOneOrFail(Payout, { where: { id } });
    });

    if (status === PayoutStatus.REJECTED) {
      await this.emit(Events.PAYOUT_REJECTED, payout, {
        reason: options.note,
      });
    }
    return payout;
  }

  /** Nobody pays themselves, and suspended accounts wait. */
  private assertPayable(
    payout: Payout & { instructor: User | null },
    admin: AuthUser,
  ) {
    if (payout.instructorId === admin.id) {
      throw new BadRequestException(
        'You cannot process your own payout: ask another admin',
      );
    }
    if (!payout.instructor) {
      throw new ConflictException(
        'The instructor account was deleted: reject this payout',
      );
    }
    if (payout.instructor.suspendedAt) {
      throw new ConflictException(
        'This instructor is suspended: lift the suspension or reject the payout',
      );
    }
  }

  /** Commissions of a suspended affiliate wait (fraud checks) until reactivated. */
  private async assertAffiliateActive(em: EntityManager, payoutId: string) {
    const held = await em.query<unknown[]>(
      `SELECT 1 FROM earnings e
         JOIN affiliates a ON a."userId" = e."instructorId"
        WHERE e."payoutId" = $1 AND e.type = 'affiliate' AND NOT a."isActive"
        LIMIT 1`,
      [payoutId],
    );
    if (held.length) {
      throw new ConflictException(
        'This affiliate is suspended: reactivate them or reject the payout',
      );
    }
  }

  private cooldownEnd(account: PayoutAccount) {
    return new Date(
      account.destinationUpdatedAt.getTime() + this.cooldownHours * 3600_000,
    );
  }

  /** Method-specific checks, so an admin never sends money to a typo. */
  private normalizeAccount(dto: PayoutAccountDto) {
    const accountNumber = dto.accountNumber.trim();
    switch (dto.method) {
      case PayoutMethod.BANK_TRANSFER: {
        const number = accountNumber.toUpperCase();
        if (!dto.bankName) {
          throw new BadRequestException(
            'bankName is required for bank transfers',
          );
        }
        const looksLikeIban = /^[A-Z]{2}\d{2}/.test(number);
        if (looksLikeIban ? !isValidIban(number) : !BANK_ACCOUNT.test(number)) {
          throw new BadRequestException(
            looksLikeIban
              ? 'accountNumber is not a valid IBAN (check the digits)'
              : 'accountNumber must be an IBAN (e.g. EG38...) or a bank account number',
          );
        }
        return {
          method: dto.method,
          accountName: dto.accountName,
          accountNumber: number,
          bankName: dto.bankName,
        };
      }
      case PayoutMethod.INSTAPAY: {
        const address = accountNumber.toLowerCase();
        if (!INSTAPAY_ADDRESS.test(address) && !EGYPT_MOBILE.test(address)) {
          throw new BadRequestException(
            'accountNumber must be an InstaPay address (name@instapay) or a mobile number',
          );
        }
        return {
          method: dto.method,
          accountName: dto.accountName,
          accountNumber: address,
          bankName: null,
        };
      }
      case PayoutMethod.MOBILE_WALLET: {
        if (!EGYPT_MOBILE.test(accountNumber)) {
          throw new BadRequestException(
            'accountNumber must be the wallet mobile number (01xxxxxxxxx)',
          );
        }
        return {
          method: dto.method,
          accountName: dto.accountName,
          accountNumber,
          bankName: null,
        };
      }
    }
  }

  private lock(em: EntityManager, key: string) {
    return em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
  }

  private emit(
    event: string,
    payout: Payout,
    extra: Pick<PayoutEvent, 'reference' | 'reason'> = {},
  ) {
    return this.events.emitAsync(event, {
      payoutId: payout.id,
      instructorId: payout.instructorId,
      amount: payout.amount,
      currency: payout.currency,
      ...extra,
    } satisfies PayoutEvent);
  }
}
