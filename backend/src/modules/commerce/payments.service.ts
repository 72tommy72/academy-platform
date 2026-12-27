import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Events, OrderNeedsAttentionEvent } from 'src/common/events';
import { AuditService } from '../audit/audit.service';
import { OrderStatus, PaymentProvider } from './commerce.enums';
import { Order } from './entities/order.entity';
import { OrdersService } from './orders.service';
import { PAYMENT_GATEWAYS, PaymentGateways } from './payments/payment-gateway';
import { isValidPaymobHmac } from './payments/paymob-hmac';
import { StripeGateway } from './payments/stripe.gateway';
import Stripe from 'stripe';
import { fromStripeAmount, stripeOrderAmount } from './payments/stripe-amounts';
import { toMinor } from './pricing.service';

interface PaymobTransaction {
  id: number | string;
  success: boolean;
  pending: boolean;
  is_voided?: boolean;
  is_refunded?: boolean;
  has_parent_transaction?: boolean;
  amount_cents: number;
  currency: string;
  order?: { id?: number | string; merchant_order_id?: string | null };
  data?: { message?: string };
  [key: string]: unknown;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly orders: OrdersService,
    @InjectRepository(Order) private readonly orderRepo: Repository<Order>,
    @Inject(PAYMENT_GATEWAYS)
    private readonly gateways: PaymentGateways,
    private readonly events: EventEmitter2,
    private readonly audit: AuditService,
  ) {}

  /**
   * Paymob "transaction processed" webhook. The HMAC is the only thing that
   * makes this request trustworthy, so nothing is touched before it's checked.
   */
  async handlePaymobCallback(body: unknown, hmac: string | undefined) {
    const payload = body as { type?: string; obj?: PaymobTransaction };
    const tx = payload?.obj;
    const secret = this.config.get<string>('PAYMOB_HMAC_SECRET', '');

    if (!tx || !isValidPaymobHmac(tx, hmac, secret)) {
      this.logger.warn('Rejected Paymob callback with an invalid HMAC');
      throw new UnauthorizedException('Invalid signature');
    }
    if (payload.type && payload.type !== 'TRANSACTION') {
      return { received: true, ignored: payload.type };
    }

    const order = await this.findOrder(tx);
    if (!order) {
      this.logger.warn({ tx: tx.id }, 'Paymob callback for an unknown order');
      return { received: true, ignored: 'unknown order' };
    }
    if (tx.pending) return { received: true, pending: true };

    // Refund / void transactions themselves: the original transaction's
    // update (below) is what changes the order.
    if (tx.has_parent_transaction === true) {
      return { received: true, ignored: 'child transaction' };
    }
    if (tx.is_refunded === true || tx.is_voided === true) {
      return this.handleReversal(order, tx);
    }

    const paid = tx.success === true && !tx.is_voided && !tx.is_refunded;
    if (!paid) {
      if (order.status === OrderStatus.PENDING) {
        await this.orders.markFailed(
          order.id,
          tx.data?.message || 'Payment declined',
        );
      }
      return { received: true, status: OrderStatus.FAILED };
    }

    // Never trust amounts coming back blindly.
    if (
      Number(tx.amount_cents) !== toMinor(order.total) ||
      tx.currency !== order.currency
    ) {
      this.logger.error(
        { orderId: order.id, amount: tx.amount_cents, currency: tx.currency },
        'Paymob amount/currency mismatch',
      );
      await this.orders.markFailed(order.id, 'Amount mismatch');
      await this.needsAttention(
        order.id,
        `Paymob charged ${tx.amount_cents} ${tx.currency} (minor units) for this order: check the transaction and refund it if the buyer paid`,
      );
      return { received: true, status: OrderStatus.FAILED };
    }

    // One transaction can only ever pay one order.
    const transactionId = String(tx.id);
    const reused = await this.orderRepo.findOne({
      where: { providerTransactionId: transactionId },
      select: { id: true },
    });
    if (reused && reused.id !== order.id) {
      this.logger.error(
        { orderId: order.id, transactionId, paidOrder: reused.id },
        'Paymob transaction replayed against another order',
      );
      return { received: true, ignored: 'transaction already used' };
    }

    const status = await this.orders.markPaid(order.id, transactionId);
    return { received: true, status };
  }

  /**
   * The paying transaction was refunded or voided at Paymob (after our refund
   * API call, or from the Paymob dashboard).
   *  - `is_voided` is signed and always cancels the whole payment.
   *  - `is_refunded` is signed but the refunded *amount* isn't, so it is
   *    confirmed with Paymob before anything changes; without the API key
   *    needed for that, an admin is asked to confirm.
   */
  private async handleReversal(order: Order, tx: PaymobTransaction) {
    if (String(tx.id) !== order.providerTransactionId) {
      return { received: true, ignored: 'not the paying transaction' };
    }
    if (order.status !== OrderStatus.PAID) {
      return { received: true, status: order.status };
    }
    if (tx.is_voided === true) {
      return this.applyReversal(order, tx, 'Voided at the payment provider');
    }

    const paymob = this.gateways.get(PaymentProvider.PAYMOB);
    const state = paymob?.fetchTransaction
      ? await paymob.fetchTransaction(String(tx.id))
      : null;
    if (!state) {
      await this.needsAttention(
        order.id,
        'Paymob reports a refund on this order. Check the amount in the Paymob dashboard; if it is a full refund, record it with "manual": true',
      );
      return { received: true, status: order.status, needsReview: true };
    }

    if (state.voided || state.refundedMinor >= toMinor(order.total)) {
      return this.applyReversal(
        order,
        tx,
        state.voided
          ? 'Voided at the payment provider'
          : 'Refunded at the payment provider',
      );
    }
    if (state.refundedMinor > 0) {
      await this.needsAttention(
        order.id,
        `partial refund at Paymob (${state.refundedMinor / 100} ${order.currency}); the order was left as is`,
      );
      return { received: true, status: order.status, partialRefund: true };
    }
    return { received: true, status: order.status };
  }

  private async applyReversal(
    order: Order,
    tx: PaymobTransaction,
    reason: string,
  ) {
    const refunded = await this.orders.applyProviderRefund(order.id, reason);
    if (refunded) {
      await this.audit.record({
        actor: null,
        action: 'order.refunded_by_provider',
        targetType: 'order',
        targetId: order.id,
        metadata: {
          provider: order.provider,
          transactionId: String(tx.id),
          voided: tx.is_voided === true,
        },
      });
    }
    return { received: true, status: OrderStatus.REFUNDED };
  }

  private needsAttention(orderId: string, reason: string) {
    this.logger.warn({ orderId }, reason);
    return this.events.emitAsync(Events.ORDER_NEEDS_ATTENTION, {
      orderId,
      reason,
    } satisfies OrderNeedsAttentionEvent);
  }

  // ---------------------------------------------------------------------------
  // Stripe
  // ---------------------------------------------------------------------------

  /**
   * Stripe webhook. The signature covers the whole raw body, so once it is
   * verified every field can be trusted.
   */
  async handleStripeWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    const stripe = this.gateways.get(
      PaymentProvider.STRIPE,
    ) as StripeGateway | null;
    if (!stripe) throw new NotFoundException();

    let event: Stripe.Event;
    try {
      if (!rawBody || !signature) throw new Error('missing signature');
      event = stripe.parseWebhook(rawBody, signature);
    } catch {
      this.logger.warn('Rejected Stripe webhook with an invalid signature');
      throw new UnauthorizedException('Invalid signature');
    }

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        return this.stripeSessionPaid(event.data.object);
      case 'checkout.session.async_payment_failed':
      case 'checkout.session.expired':
        return this.stripeSessionFailed(event.data.object, event.type);
      case 'charge.refunded':
        return this.stripeChargeRefunded(event.data.object);
      default:
        return { received: true, ignored: event.type };
    }
  }

  private async stripeOrder(session: Stripe.Checkout.Session) {
    const order = await this.orderRepo.findOne({
      where: { providerOrderId: session.id, provider: PaymentProvider.STRIPE },
      relations: { items: true },
    });
    if (order && session.client_reference_id !== order.id) return null;
    return order;
  }

  private async stripeSessionPaid(session: Stripe.Checkout.Session) {
    const order = await this.stripeOrder(session);
    if (!order) return { received: true, ignored: 'unknown order' };
    if (session.payment_status !== 'paid') {
      return { received: true, pending: true }; // async methods: wait
    }
    if (
      session.amount_total !== stripeOrderAmount(order) ||
      session.currency?.toUpperCase() !== order.currency
    ) {
      this.logger.error(
        { orderId: order.id, amount: session.amount_total },
        'Stripe amount/currency mismatch',
      );
      await this.orders.markFailed(order.id, 'Amount mismatch');
      await this.needsAttention(
        order.id,
        `Stripe charged ${session.amount_total} ${session.currency} (minor units) for this order: check the payment and refund it if the buyer paid`,
      );
      return { received: true, status: OrderStatus.FAILED };
    }
    const paymentIntent =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : (session.payment_intent?.id ?? session.id);
    const status = await this.orders.markPaid(order.id, paymentIntent);
    return { received: true, status };
  }

  private async stripeSessionFailed(
    session: Stripe.Checkout.Session,
    type: string,
  ) {
    const order = await this.stripeOrder(session);
    if (!order) return { received: true, ignored: 'unknown order' };
    await this.orders.markFailed(
      order.id,
      type === 'checkout.session.expired'
        ? 'Payment page expired'
        : 'Payment failed',
    );
    return { received: true, status: OrderStatus.FAILED };
  }

  private async stripeChargeRefunded(charge: Stripe.Charge) {
    const paymentIntent =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;
    if (!paymentIntent) return { received: true, ignored: 'no payment' };
    const order = await this.orderRepo.findOne({
      where: {
        providerTransactionId: paymentIntent,
        provider: PaymentProvider.STRIPE,
      },
    });
    if (!order) return { received: true, ignored: 'unknown order' };
    if (charge.amount_refunded < charge.amount) {
      await this.needsAttention(
        order.id,
        `partial refund at Stripe (${fromStripeAmount(charge.amount_refunded, order.currency)} ${order.currency}); the order was left as is`,
      );
      return { received: true, status: order.status, partialRefund: true };
    }
    const refunded = await this.orders.applyProviderRefund(
      order.id,
      'Refunded at the payment provider',
    );
    if (refunded) {
      await this.audit.record({
        actor: null,
        action: 'order.refunded_by_provider',
        targetType: 'order',
        targetId: order.id,
        metadata: { provider: 'stripe', chargeId: charge.id },
      });
    }
    return { received: true, status: OrderStatus.REFUNDED };
  }

  /** Enabled payment methods, for the checkout page. */
  providers() {
    return {
      providers: this.gateways.enabled,
      default: this.gateways.default?.provider ?? null,
    };
  }

  /** Development gateway: completes (or fails) a pending order. */
  async completeFakePayment(orderId: string, result: 'success' | 'failure') {
    if (!this.gateways.get(PaymentProvider.FAKE)) {
      throw new NotFoundException();
    }
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (!order || order.provider !== PaymentProvider.FAKE) {
      throw new NotFoundException('Order not found');
    }
    if (result === 'success') {
      await this.orders.markPaid(order.id, `fake-tx-${Date.now()}`);
    } else {
      await this.orders.markFailed(order.id, 'Payment declined (simulated)');
    }
    const updated = await this.orderRepo.findOneByOrFail({ id: orderId });
    return { orderId, status: updated.status };
  }

  /**
   * Only `order.id` is covered by the HMAC — `merchant_order_id` is not, so it
   * can't be trusted on its own. The order is found by the *signed* Paymob
   * order id (stored at checkout) and the reference must agree with it.
   */
  private async findOrder(tx: PaymobTransaction) {
    if (tx.order?.id === undefined || tx.order.id === null) return null;
    const order = await this.orderRepo.findOne({
      where: {
        providerOrderId: String(tx.order.id),
        provider: PaymentProvider.PAYMOB,
      },
    });
    const reference = tx.order.merchant_order_id;
    if (order && reference && reference !== order.id) {
      this.logger.error(
        { orderId: order.id, reference },
        'Paymob callback reference does not match the signed order id',
      );
      return null;
    }
    return order;
  }
}
