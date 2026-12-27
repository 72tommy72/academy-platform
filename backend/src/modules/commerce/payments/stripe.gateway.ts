import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { PaymentProvider } from '../commerce.enums';
import { Order } from '../entities/order.entity';
import {
  CheckoutSession,
  Customer,
  PaymentGateway,
  RefundResult,
} from './payment-gateway';
import { stripeSupports, toStripeAmount } from './stripe-amounts';

/**
 * Stripe Checkout (hosted page: cards, Apple Pay, Google Pay, Link).
 *  1. `checkout.sessions.create` with the order's lines -> `url`
 *  2. Stripe calls POST /payments/stripe/webhook, signed with the endpoint
 *     secret (the whole payload is signed, unlike Paymob's HMAC).
 *  3. Refunds: `refunds.create` on the PaymentIntent; Stripe then sends
 *     `charge.refunded`.
 */
@Injectable()
export class StripeGateway implements PaymentGateway {
  readonly provider = PaymentProvider.STRIPE;
  readonly requiresPhone = false;
  private readonly logger = new Logger(StripeGateway.name);
  /** Exposed for tests (spy on its methods); never hit in CI */
  readonly stripe: Stripe;

  constructor(private readonly config: ConfigService) {
    this.stripe = new Stripe(config.getOrThrow<string>('STRIPE_SECRET_KEY'), {
      maxNetworkRetries: 2,
      timeout: 20_000,
    });
  }

  supportsCurrency(currency: string) {
    return stripeSupports(currency);
  }

  async createCheckout(
    order: Order,
    customer: Customer,
  ): Promise<CheckoutSession> {
    const frontend = this.config.get<string>('FRONTEND_URL');
    try {
      const session = await this.stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: order.items
          .filter((i) => i.finalPrice > 0)
          .map((i) => ({
            quantity: 1,
            price_data: {
              currency: order.currency.toLowerCase(),
              unit_amount: toStripeAmount(i.finalPrice, order.currency),
              product_data: { name: i.courseTitle.slice(0, 250) },
            },
          })),
        customer_email: customer.email,
        client_reference_id: order.id,
        metadata: { orderId: order.id },
        payment_intent_data: { metadata: { orderId: order.id } },
        success_url: `${frontend}/checkout/result?orderId=${order.id}`,
        cancel_url: `${frontend}/checkout/result?orderId=${order.id}&cancelled=1`,
        // 30 minutes is Stripe's minimum: stay clear of it (latency, retries)
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
      });
      if (!session.url) throw new Error('Stripe returned no checkout URL');
      return {
        checkoutUrl: session.url,
        providerOrderId: session.id,
        providerIntentionId: null,
      };
    } catch (error) {
      this.logger.error(
        { orderId: order.id, error: (error as Error).message },
        'Stripe checkout failed',
      );
      throw new BadGatewayException(
        'The payment provider is unavailable, please try again',
      );
    }
  }

  /** Full refund of the PaymentIntent (Stripe computes the amount itself). */
  async refund(order: Order): Promise<RefundResult> {
    if (!order.providerTransactionId) {
      throw new BadGatewayException('The order has no payment transaction');
    }
    try {
      const refund = await this.stripe.refunds.create({
        payment_intent: order.providerTransactionId,
        metadata: { orderId: order.id },
      });
      if (refund.status === 'failed' || refund.status === 'canceled') {
        throw new Error(refund.failure_reason ?? `Refund ${refund.status}`);
      }
      return {
        transactionId: refund.id,
        pending: refund.status !== 'succeeded',
      };
    } catch (error) {
      const reason = (error as Error).message;
      this.logger.error({ orderId: order.id, reason }, 'Stripe refund failed');
      throw new BadGatewayException(`The refund was refused: ${reason}`);
    }
  }

  /** Verifies the signature and parses a webhook call. Throws if invalid. */
  parseWebhook(rawBody: Buffer | string, signature: string): Stripe.Event {
    return this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      this.config.getOrThrow<string>('STRIPE_WEBHOOK_SECRET'),
    );
  }
}
