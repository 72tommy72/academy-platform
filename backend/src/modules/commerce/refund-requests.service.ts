import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  Events,
  OrderEvent,
  RefundRequestDecidedEvent,
  RefundRequestEvent,
} from 'src/common/events';
import { paginate, toSkipTake } from 'src/common/pagination';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { OrderStatus } from './commerce.enums';
import {
  ApproveRefundRequestDto,
  CreateRefundRequestDto,
  ListRefundRequestsQuery,
  RejectRefundRequestDto,
} from './dto/refund-request.dto';
import { OrderItemKind } from './entities/order-item.entity';
import { Order } from './entities/order.entity';
import {
  RefundRequest,
  RefundRequestStatus,
} from './entities/refund-request.entity';
import { OrdersService } from './orders.service';

const DAY_MS = 24 * 3600_000;

/**
 * Why a buyer can't ask for a refund of an order (a stable code the apps
 * turn into their own words).
 */
export type RefundBlock =
  | 'unavailable'
  | 'not_paid'
  | 'free'
  | 'refund_in_progress'
  | 'window_over'
  | 'already_requested'
  | 'declined'
  | 'course_completed'
  | 'gift_redeemed';

/** The error message of each block, when the buyer asks anyway. */
const BLOCK_MESSAGES: Record<Exclude<RefundBlock, 'window_over'>, string> = {
  unavailable: 'Refund requests are not available',
  not_paid: 'Only paid orders can be refunded',
  free: 'Free orders have nothing to refund',
  refund_in_progress: 'A refund of this order is already in progress',
  already_requested: 'You already asked for a refund of this order',
  declined:
    'Your refund request for this order was declined: contact support if you need help',
  course_completed:
    'You completed a course of this order and got its certificate: it cannot be refunded',
  gift_redeemed:
    'This gift was already redeemed: contact support if you need a refund',
};

/** What the buyer sees next to a request (admin-only fields left out). */
const forBuyer = (request: RefundRequest) => {
  const { decidedById: _by, decidedBy: _decider, ...rest } = request;
  return rest;
};

/**
 * Buyers ask for their money back within REFUND_REQUEST_DAYS of paying;
 * admins approve (the normal refund: provider, access, earnings) or decline
 * with a note. A refund made any other way closes the request.
 */
@Injectable()
export class RefundRequestsService {
  private readonly logger = new Logger(RefundRequestsService.name);

  constructor(
    @InjectRepository(RefundRequest)
    private readonly requests: Repository<RefundRequest>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly orders: OrdersService,
    private readonly flags: FeatureFlagsService,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService,
  ) {}

  /** Days after the payment during which a refund can be asked for (0: never). */
  get windowDays() {
    return Number(this.config.get('REFUND_REQUEST_DAYS', 14));
  }

  // ---------------------------------------------------------------------------
  // Buyers
  // ---------------------------------------------------------------------------

  /**
   * For the order screen: whether the buyer can ask for a refund now (else
   * why not), until when, and their latest request.
   */
  async forOrder(order: Order, user: AuthUser) {
    const latest = await this.requests.findOne({
      where: { orderId: order.id },
      order: { createdAt: 'DESC' },
    });
    const mine = order.userId === user.id;
    const blockedBy = mine ? await this.blockedBy(order, user, latest) : null;
    return {
      canRequest: mine && !blockedBy,
      blockedBy: mine ? blockedBy : null,
      deadline: this.deadline(order),
      request: latest ? forBuyer(latest) : null,
    };
  }

  /** Status of the latest request of each order (for "My orders"). */
  async statusOf(orderIds: string[]) {
    if (!orderIds.length) return new Map<string, RefundRequestStatus>();
    const rows = await this.requests
      .createQueryBuilder('r')
      .distinctOn(['r.orderId'])
      .select(['r.id', 'r.orderId', 'r.status'])
      .where('r.orderId IN (:...orderIds)', { orderIds })
      .orderBy('r.orderId')
      .addOrderBy('r.createdAt', 'DESC')
      .getMany();
    return new Map(rows.map((r) => [r.orderId, r.status]));
  }

  async create(orderId: string, user: AuthUser, dto: CreateRefundRequestDto) {
    await this.flags.assertEnabled('refund_requests', user);
    const order = await this.orders.findOne(orderId, user);
    if (order.userId !== user.id)
      throw new NotFoundException('Order not found');

    const latest = await this.requests.findOne({
      where: { orderId },
      order: { createdAt: 'DESC' },
    });
    const blockedBy = await this.blockedBy(order, user, latest);
    if (blockedBy === 'window_over') {
      throw new ConflictException(
        `Refunds can be asked for within ${this.windowDays} days of the purchase`,
      );
    }
    if (blockedBy) throw new ConflictException(BLOCK_MESSAGES[blockedBy]);

    let saved: RefundRequest;
    try {
      saved = await this.requests.save(
        this.requests.create({
          orderId,
          userId: user.id,
          reason: dto.reason,
          details: dto.details || null,
        }),
      );
    } catch (error) {
      // Two requests at once: the unique index keeps one pending per order.
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(BLOCK_MESSAGES.already_requested);
      }
      throw error;
    }
    await this.events.emitAsync(Events.REFUND_REQUESTED, {
      refundRequestId: saved.id,
      orderId,
      userId: user.id,
      reason: saved.reason,
    } satisfies RefundRequestEvent);
    return forBuyer(await this.load(saved.id));
  }

  async mine(user: AuthUser, query: ListRefundRequestsQuery) {
    const { skip, take } = toSkipTake(query);
    const qb = this.requests
      .createQueryBuilder('r')
      .leftJoin('r.order', 'o')
      .addSelect(['o.id', 'o.total', 'o.currency', 'o.status', 'o.paidAt'])
      .where('r.userId = :me', { me: user.id })
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .offset(skip)
      .limit(take);
    if (query.status)
      qb.andWhere('r.status = :status', { status: query.status });
    const [data, total] = await qb.getManyAndCount();
    return paginate(data.map(forBuyer), total, query);
  }

  /** The buyer changed their mind (only while it waits). */
  async cancel(id: string, user: AuthUser) {
    const result = await this.requests.update(
      { id, userId: user.id, status: RefundRequestStatus.PENDING },
      { status: RefundRequestStatus.CANCELLED },
    );
    if (!result.affected) {
      const request = await this.requests.findOne({
        where: { id, userId: user.id },
      });
      if (!request) throw new NotFoundException('Refund request not found');
      throw new ConflictException(
        'Only a refund request waiting for review can be cancelled',
      );
    }
    return forBuyer(await this.load(id));
  }

  // ---------------------------------------------------------------------------
  // Admins
  // ---------------------------------------------------------------------------

  /** The queue: waiting ones oldest first; with the buyer, the order and their progress. */
  async list(query: ListRefundRequestsQuery) {
    const { skip, take } = toSkipTake(query);
    const qb = this.withDetails()
      .orderBy(
        'r.createdAt',
        query.status === RefundRequestStatus.PENDING ? 'ASC' : 'DESC',
      )
      .addOrderBy('r.id', 'ASC')
      .skip(skip)
      .take(take);
    if (query.status)
      qb.andWhere('r.status = :status', { status: query.status });
    if (query.userId)
      qb.andWhere('r.userId = :userId', { userId: query.userId });
    const [data, total] = await qb.getManyAndCount();
    return paginate(await this.withProgress(data), total, query);
  }

  async findOne(id: string) {
    const request = await this.withDetails()
      .where('r.id = :id', { id })
      .getOne();
    if (!request) throw new NotFoundException('Refund request not found');
    return (await this.withProgress([request]))[0];
  }

  /**
   * Approving refunds the order the usual way (provider, access, earnings).
   * The request is claimed first, so a decline or a cancel can't cross it.
   */
  async approve(id: string, admin: AuthUser, dto: ApproveRefundRequestDto) {
    const request = await this.pending(id);
    const [gift] = await this.db.query<{ status: string }[]>(
      'SELECT status FROM gifts WHERE "orderId" = $1',
      [request.orderId],
    );
    if (gift?.status === 'redeemed') {
      throw new ConflictException(
        'This gift was already redeemed: refund the order itself if you still want to',
      );
    }
    const note = dto.note || null;
    const claimed = await this.requests.update(
      { id, status: RefundRequestStatus.PENDING },
      {
        status: RefundRequestStatus.APPROVED,
        decidedById: admin.id,
        decidedAt: new Date(),
        adminNote: note,
      },
    );
    if (!claimed.affected) {
      throw new ConflictException('This refund request was already decided');
    }
    let refunded: unknown;
    try {
      refunded = await this.orders.refund(request.orderId, admin, {
        reason: note ?? 'Requested by the buyer',
        manual: dto.manual,
      });
    } catch (error) {
      // Nothing was refunded: the request waits again.
      await this.requests.update(
        { id, decidedById: admin.id },
        {
          status: RefundRequestStatus.PENDING,
          decidedById: null,
          decidedAt: null,
          adminNote: null,
        },
      );
      throw error;
    }
    await this.events.emitAsync(Events.REFUND_REQUEST_DECIDED, {
      refundRequestId: id,
      orderId: request.orderId,
      userId: request.userId,
      reason: request.reason,
      approved: true,
      note,
    } satisfies RefundRequestDecidedEvent);
    return {
      ...(await this.findOne(id)),
      refundPending:
        (refunded as { refundPending?: boolean }).refundPending ?? false,
    };
  }

  async reject(id: string, admin: AuthUser, dto: RejectRefundRequestDto) {
    const request = await this.pending(id);
    const result = await this.requests.update(
      { id, status: RefundRequestStatus.PENDING },
      {
        status: RefundRequestStatus.REJECTED,
        decidedById: admin.id,
        decidedAt: new Date(),
        adminNote: dto.note,
      },
    );
    if (!result.affected) {
      throw new ConflictException('This refund request was already decided');
    }
    await this.events.emitAsync(Events.REFUND_REQUEST_DECIDED, {
      refundRequestId: id,
      orderId: request.orderId,
      userId: request.userId,
      reason: request.reason,
      approved: false,
      note: dto.note,
    } satisfies RefundRequestDecidedEvent);
    return this.findOne(id);
  }

  /** Refunded some other way (admin, provider dashboard): the request is settled. */
  @OnEvent(Events.ORDER_REFUNDED)
  async orderRefunded(e: OrderEvent) {
    try {
      await this.requests.update(
        { orderId: e.orderId, status: RefundRequestStatus.PENDING },
        { status: RefundRequestStatus.APPROVED, decidedAt: new Date() },
      );
    } catch (error) {
      this.logger.warn(
        `Could not close refund requests of order ${e.orderId}: ${(error as Error).message}`,
      );
    }
  }

  // ---------------------------------------------------------------------------

  private deadline(order: Order) {
    return order.paidAt && this.windowDays > 0
      ? new Date(new Date(order.paidAt).getTime() + this.windowDays * DAY_MS)
      : null;
  }

  private async blockedBy(
    order: Order,
    user: AuthUser,
    latest: RefundRequest | null,
  ): Promise<RefundBlock | null> {
    if (
      this.windowDays <= 0 ||
      !(await this.flags.isEnabled('refund_requests', user))
    ) {
      return 'unavailable';
    }
    if (latest?.status === RefundRequestStatus.PENDING) {
      return 'already_requested';
    }
    if (order.status !== OrderStatus.PAID) return 'not_paid';
    if (order.total <= 0) return 'free';
    if (order.providerRefundId) return 'refund_in_progress';
    const deadline = this.deadline(order);
    if (!deadline || deadline.getTime() < Date.now()) return 'window_over';
    if (latest?.status === RefundRequestStatus.REJECTED) return 'declined';
    if (order.isGift) {
      // The courses are someone else's once redeemed: support handles those.
      const [gift] = await this.db.query<{ status: string }[]>(
        'SELECT status FROM gifts WHERE "orderId" = $1',
        [order.id],
      );
      return gift?.status === 'redeemed' ? 'gift_redeemed' : null;
    }
    const courseIds = order.items
      .filter((i) => i.kind === OrderItemKind.COURSE && i.courseId)
      .map((i) => i.courseId as string);
    if (courseIds.length) {
      const [{ count }] = await this.db.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM certificates
          WHERE "userId" = $1 AND "courseId" = ANY($2::uuid[])`,
        [user.id, courseIds],
      );
      if (count > 0) return 'course_completed';
    }
    return null;
  }

  private async pending(id: string) {
    const request = await this.requests.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Refund request not found');
    if (request.status !== RefundRequestStatus.PENDING) {
      throw new ConflictException('This refund request was already decided');
    }
    return request;
  }

  private load(id: string) {
    return this.requests
      .createQueryBuilder('r')
      .leftJoin('r.order', 'o')
      .addSelect(['o.id', 'o.total', 'o.currency', 'o.status', 'o.paidAt'])
      .where('r.id = :id', { id })
      .getOneOrFail();
  }

  private withDetails() {
    return this.requests
      .createQueryBuilder('r')
      .withDeleted() // buyers of deleted (restorable) accounts
      .leftJoin('r.user', 'user')
      .addSelect(['user.id', 'user.userName', 'user.email', 'user.avatar'])
      .leftJoin('r.decidedBy', 'decider')
      .addSelect(['decider.id', 'decider.userName'])
      .leftJoinAndSelect('r.order', 'o')
      .leftJoinAndSelect('o.items', 'items');
  }

  /**
   * How far the buyer got in each course of the order, and whether they
   * earned its certificate: what the admin weighs up.
   */
  private async withProgress(requests: RefundRequest[]) {
    const pairs = requests.flatMap((r) =>
      r.userId
        ? r.order.items
            .filter((i) => i.courseId)
            .map((i) => [r.userId as string, i.courseId as string])
        : [],
    );
    const progress = new Map<string, number>();
    const certified = new Set<string>();
    if (pairs.length) {
      const users = [...new Set(pairs.map(([u]) => u))];
      const courses = [...new Set(pairs.map(([, c]) => c))];
      const [enrollments, certificates] = await Promise.all([
        this.db.query<
          { studentId: string; courseId: string; progressPercent: number }[]
        >(
          `SELECT "studentId", "courseId", "progressPercent" FROM enrollments
            WHERE "studentId" = ANY($1::uuid[]) AND "courseId" = ANY($2::uuid[])`,
          [users, courses],
        ),
        this.db.query<{ userId: string; courseId: string }[]>(
          `SELECT "userId", "courseId" FROM certificates
            WHERE "userId" = ANY($1::uuid[]) AND "courseId" = ANY($2::uuid[])`,
          [users, courses],
        ),
      ]);
      for (const e of enrollments) {
        progress.set(`${e.studentId}:${e.courseId}`, e.progressPercent);
      }
      for (const c of certificates) certified.add(`${c.userId}:${c.courseId}`);
    }
    return requests.map((r) => ({
      ...r,
      progress: r.order.items
        .filter((i) => i.courseId)
        .map((i) => {
          const key = `${r.userId}:${i.courseId}`;
          return {
            courseId: i.courseId,
            courseTitle: i.courseTitle,
            progressPercent: progress.get(key) ?? null,
            certificateIssued: certified.has(key),
          };
        }),
    }));
  }
}
