import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';
import { refundLockKey, withAdvisoryLock } from 'src/common/advisory-lock';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { Events, GiftRedeemedEvent } from 'src/common/events';
import { DEFAULT_LOCALE, isLocale, Locale } from 'src/common/i18n/locale';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { MailService } from '../../infra/mail/mail.service';
import { sha256 } from '../auth/session.service';
import { Course } from '../courses/entities/course.entity';
import { EnrollmentService } from '../enrollments/enrollment.service';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { User } from '../users/entities/user.entity';
import { ResendGiftDto } from './dto/gift.dto';
import { OrderStatus } from './commerce.enums';
import { Gift, GiftStatus } from './entities/gift.entity';
import { OrderItem } from './entities/order-item.entity';
import { Order } from './entities/order.entity';

/** Emails a buyer can send again for one gift. */
const MAX_RESENDS = 5;

/** Unambiguous letters and digits: 16 of them ≈ 80 bits. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const newCode = () => {
  const chars = [...randomBytes(16)].map((b) => ALPHABET[b % ALPHABET.length]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-');
};

/** "abcd-EFGH…" as typed -> the stored form. */
const normalize = (code: string) =>
  code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/(.{4})(?=.)/g, '$1-');

/**
 * Courses bought for someone else. Paying emails the recipient a code; they
 * redeem it with any account (courses they already own are skipped). A
 * refund revokes the code, or the access if it was redeemed.
 */
@Injectable()
export class GiftsService {
  private readonly logger = new Logger(GiftsService.name);

  constructor(
    @InjectRepository(Gift) private readonly gifts: Repository<Gift>,
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    private readonly access: EnrollmentService,
    private readonly mail: MailService,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  /**
   * The paid gift goes out: a fresh code, emailed to the recipient. Called
   * on every payment confirmation of a gift order (retries included), does
   * something only the first time. Never throws: the payment stands.
   */
  async deliver(orderId: string) {
    try {
      const gift = await this.gifts.findOne({ where: { orderId } });
      if (gift?.status === GiftStatus.PENDING_PAYMENT) {
        await this.send(gift, GiftStatus.PENDING_PAYMENT);
      }
    } catch (error) {
      this.logger.error(
        `Could not send the gift of order ${orderId}: ${(error as Error).message}`,
      );
    }
  }

  /** For the order screen (buyer or admin). */
  async forOrder(orderId: string) {
    const gift = await this.gifts.findOne({
      where: { orderId },
      relations: { redeemedBy: true },
    });
    return gift ? this.view(gift) : null;
  }

  /** Gifts I bought, newest first. */
  async sent(user: AuthUser, query: PaginationQueryDto) {
    const { skip, take } = toSkipTake(query);
    const [data, total] = await this.gifts
      .createQueryBuilder('g')
      .leftJoinAndSelect('g.order', 'o')
      .leftJoinAndSelect('o.items', 'items')
      .leftJoin('g.redeemedBy', 'redeemedBy')
      .addSelect(['redeemedBy.id', 'redeemedBy.userName'])
      .where('g.buyerId = :me', { me: user.id })
      .orderBy('g.createdAt', 'DESC')
      .addOrderBy('g.id', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    return paginate(
      data.map((g) => ({
        ...this.view(g),
        order: {
          id: g.order.id,
          status: g.order.status,
          total: g.order.total,
          currency: g.order.currency,
          paidAt: g.order.paidAt,
        },
        courses: g.order.items
          .filter((i) => i.courseId)
          .map((i) => ({ id: i.courseId, title: i.courseTitle })),
      })),
      total,
      query,
    );
  }

  /**
   * Sends the email again with a new code (the old one stops working),
   * optionally to a corrected address. Only before it's redeemed, and a few
   * times at most (the platform's address isn't a mailer).
   */
  async resend(id: string, user: AuthUser, dto: ResendGiftDto) {
    const gift = await this.gifts.findOne({ where: { id, buyerId: user.id } });
    if (!gift) throw new NotFoundException('Gift not found');
    const order = await this.orders.findOne({
      where: { id: gift.orderId },
      select: { id: true, status: true },
    });
    // A paid gift whose first email failed can be sent from here too.
    const stuck =
      gift.status === GiftStatus.PENDING_PAYMENT &&
      order?.status === OrderStatus.PAID;
    if (gift.status !== GiftStatus.SENT && !stuck) {
      throw new ConflictException(
        'Only a gift waiting to be redeemed can be sent again',
      );
    }
    if (gift.resendCount >= MAX_RESENDS) {
      throw new ConflictException(
        'This gift was sent too many times: contact support',
      );
    }
    if (dto.recipientEmail && dto.recipientEmail === user.email.toLowerCase()) {
      throw new ConflictException(
        'This is your own email: buy the courses for yourself instead',
      );
    }
    if (dto.recipientEmail) gift.recipientEmail = dto.recipientEmail;
    if (dto.recipientName !== undefined) {
      gift.recipientName = dto.recipientName || null;
    }
    await this.gifts.increment({ id: gift.id }, 'resendCount', 1);
    await this.send(gift, gift.status);
    return this.forOrder(gift.orderId);
  }

  /** What the recipient sees before redeeming (the code is the key). */
  async preview(code: string) {
    const gift = await this.byCode(code);
    const [order, buyer] = await Promise.all([
      this.orders.findOneOrFail({
        where: { id: gift.orderId },
        relations: { items: true },
      }),
      gift.buyerId
        ? this.users.findOne({
            where: { id: gift.buyerId },
            select: { id: true, userName: true, avatar: true },
            withDeleted: true,
          })
        : null,
    ]);
    return {
      status: gift.status,
      from: buyer ? { userName: buyer.userName, avatar: buyer.avatar } : null,
      recipientName: gift.recipientName,
      message: gift.message,
      courses: await this.courseCards(order),
    };
  }

  /**
   * The signed-in user takes the gift: access to its courses they don't have
   * yet. Runs under the order's refund lock, so a refund and a redemption
   * never cross.
   */
  async redeem(code: string, user: AuthUser) {
    const found = await this.byCode(code);
    return withAdvisoryLock(this.db, refundLockKey(found.orderId), () =>
      this.redeemLocked(found.id, sha256(normalize(code)), user),
    );
  }

  private async redeemLocked(giftId: string, codeHash: string, user: AuthUser) {
    const gift = await this.gifts.findOneOrFail({ where: { id: giftId } });
    const order = await this.orders.findOneOrFail({
      where: { id: gift.orderId },
      relations: { items: true },
    });
    if (gift.buyerId === user.id) {
      throw new ConflictException(
        'You bought this gift: send it to the person it is for',
      );
    }
    const retry =
      gift.status === GiftStatus.REDEEMED && gift.redeemedById === user.id;
    if (gift.status === GiftStatus.REDEEMED && !retry) {
      throw new ConflictException('This gift was already redeemed');
    }
    if (!retry && gift.status !== GiftStatus.SENT) {
      throw new ConflictException('This gift is no longer valid');
    }
    // Being refunded (at the provider, or asked by the buyer): wait.
    const pendingRequest = await this.db.query<unknown[]>(
      `SELECT 1 FROM refund_requests WHERE "orderId" = $1 AND status = 'pending'`,
      [order.id],
    );
    if (
      order.status !== OrderStatus.PAID ||
      order.providerRefundId ||
      pendingRequest.length
    ) {
      throw new ConflictException(
        "This gift can't be redeemed right now: try again later",
      );
    }

    const items = order.items.filter((i) => i.courseId);
    const courses = await this.courses.find({
      where: { id: In(items.map((i) => i.courseId as string)) },
      select: { id: true, title: true, teacherId: true },
      withDeleted: true,
    });
    let granted: typeof courses;
    if (retry) {
      // Finishing a redemption that failed half-way: the same courses.
      const given = new Set(
        items.filter((i) => i.accessGranted).map((i) => i.courseId),
      );
      granted = courses.filter((c) => given.has(c.id));
    } else {
      const owned = new Set(
        (
          await this.enrollments.find({
            where: {
              studentId: user.id,
              courseId: In(courses.map((c) => c.id)),
              viaSubscription: false,
            },
            select: { courseId: true },
          })
        ).map((e) => e.courseId),
      );
      granted = courses.filter(
        (c) => !owned.has(c.id) && c.teacherId !== user.id,
      );
      if (!granted.length) {
        // Kept unredeemed: it can still go to someone else.
        throw new ConflictException(
          'You already have every course of this gift',
        );
      }
      const taken = await this.gifts.update(
        { id: gift.id, status: GiftStatus.SENT, codeHash },
        {
          status: GiftStatus.REDEEMED,
          redeemedAt: new Date(),
          redeemedById: user.id,
        },
      );
      if (!taken.affected) {
        throw new ConflictException('This gift was already redeemed');
      }
      // What a refund must take back: only what this gift gave.
      const given = new Set(granted.map((c) => c.id));
      const skipped = items
        .filter((i) => !given.has(i.courseId as string))
        .map((i) => i.id);
      if (skipped.length) {
        await this.db
          .getRepository(OrderItem)
          .update({ id: In(skipped) }, { accessGranted: false });
      }
      await this.db.query(
        `UPDATE order_items i SET "restoreSubscription" = true
           FROM enrollments e
          WHERE i."orderId" = $1 AND i."courseId" = e."courseId"
            AND e."studentId" = $2 AND e."viaSubscription"`,
        [order.id, user.id],
      );
    }
    for (const course of granted) {
      await this.access.ensureAccess(user.id, course);
    }

    if (!retry) {
      const redeemer = await this.users.findOne({
        where: { id: user.id },
        select: { id: true, userName: true },
      });
      await this.events.emitAsync(Events.GIFT_REDEEMED, {
        giftId: gift.id,
        orderId: gift.orderId,
        buyerId: gift.buyerId,
        recipientName: redeemer?.userName ?? '',
        courseTitles: granted.map((c) => c.title),
      } satisfies GiftRedeemedEvent);
    }
    return {
      message: 'Gift redeemed',
      courses: granted.map((c) => ({ id: c.id, title: c.title })),
    };
  }

  // ---------------------------------------------------------------------------

  private async send(gift: Gift, from: GiftStatus) {
    const code = newCode();
    const result = await this.gifts.update(
      { id: gift.id, status: from },
      {
        status: GiftStatus.SENT,
        codeHash: sha256(code),
        sentAt: new Date(),
        recipientEmail: gift.recipientEmail,
        recipientName: gift.recipientName,
      },
    );
    if (!result.affected) return;

    const [order, buyer, recipient] = await Promise.all([
      this.orders.findOneOrFail({
        where: { id: gift.orderId },
        relations: { items: true },
      }),
      gift.buyerId
        ? this.users.findOne({
            where: { id: gift.buyerId },
            select: { id: true, userName: true, locale: true },
          })
        : null,
      this.users.findOne({
        where: { email: gift.recipientEmail },
        select: { id: true, locale: true },
      }),
    ]);
    // The recipient's language if they have an account, else the buyer's.
    const locale: Locale = isLocale(recipient?.locale)
      ? recipient.locale
      : isLocale(buyer?.locale)
        ? buyer.locale
        : DEFAULT_LOCALE;
    await this.mail.sendGift(
      gift.recipientEmail,
      {
        recipientName: gift.recipientName,
        buyerName: buyer?.userName ?? null,
        courseTitles: order.items
          .filter((i) => i.courseId)
          .map((i) => i.courseTitle),
        message: gift.message,
        code,
        link: `${this.config.get<string>('FRONTEND_URL')}/gifts/redeem?code=${code}`,
      },
      locale,
    );
  }

  private async byCode(code: string) {
    const gift = await this.gifts.findOne({
      where: { codeHash: sha256(normalize(code)) },
    });
    if (!gift) throw new NotFoundException('Gift not found');
    return gift;
  }

  private async courseCards(order: Order) {
    const ids = order.items.flatMap((i) => (i.courseId ? [i.courseId] : []));
    if (!ids.length) return [];
    const found = await this.courses.find({
      where: { id: In(ids) },
      select: {
        id: true,
        title: true,
        slug: true,
        thumbnail: true,
        totalDurationSeconds: true,
        lessonsCount: true,
      },
    });
    return found;
  }

  private view(gift: Gift) {
    return {
      id: gift.id,
      orderId: gift.orderId,
      recipientEmail: gift.recipientEmail,
      recipientName: gift.recipientName,
      message: gift.message,
      status: gift.status,
      sentAt: gift.sentAt,
      redeemedAt: gift.redeemedAt,
      redeemedBy: gift.redeemedBy
        ? { id: gift.redeemedBy.id, userName: gift.redeemedBy.userName }
        : null,
      revokedAt: gift.revokedAt,
      createdAt: gift.createdAt,
    };
  }
}
