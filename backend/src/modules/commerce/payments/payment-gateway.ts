import { PaymentProvider } from '../commerce.enums';
import { Order } from '../entities/order.entity';

export interface Customer {
  email: string;
  name: string;
  phone: string | null;
}

export interface CheckoutSession {
  /** Where to send the buyer to pay */
  checkoutUrl: string;
  providerIntentionId?: string | null;
  providerOrderId?: string | null;
}

export interface RefundResult {
  /** Provider id of the refund transaction */
  transactionId: string;
  /** Accepted but not settled yet (the provider confirms by webhook) */
  pending: boolean;
}

/** What the provider says about a payment after the fact (authoritative). */
export interface TransactionState {
  amountMinor: number;
  refundedMinor: number;
  voided: boolean;
}

/** A payment provider able to start a hosted checkout for an order. */
export interface PaymentGateway {
  readonly provider: PaymentProvider;
  /** Customer phone number is mandatory for this provider */
  readonly requiresPhone: boolean;
  /** False for currencies this provider can't charge (checked before the order exists). */
  supportsCurrency?(currency: string): boolean;
  createCheckout(order: Order, customer: Customer): Promise<CheckoutSession>;
  /** Returns the whole amount of a paid order to the buyer. Throws when the provider refuses. */
  refund(order: Order): Promise<RefundResult>;
  /**
   * Looks a transaction up at the provider, or null when this deployment
   * can't (missing credentials). Used to confirm refunds reported by webhooks.
   */
  fetchTransaction?(transactionId: string): Promise<TransactionState | null>;
}

/**
 * The payment providers enabled in this deployment (PAYMENT_PROVIDER, a
 * comma separated list: the first one is the default). Empty when payments
 * are disabled.
 */
export class PaymentGateways {
  private readonly byProvider: Map<PaymentProvider, PaymentGateway>;

  constructor(gateways: PaymentGateway[]) {
    this.byProvider = new Map(gateways.map((g) => [g.provider, g]));
  }

  get enabled(): PaymentProvider[] {
    return [...this.byProvider.keys()];
  }

  get default(): PaymentGateway | null {
    return this.byProvider.values().next().value ?? null;
  }

  get(provider: PaymentProvider | string | null | undefined) {
    return provider
      ? (this.byProvider.get(provider as PaymentProvider) ?? null)
      : null;
  }
}

/** Injection token of the PaymentGateways registry. */
export const PAYMENT_GATEWAYS = Symbol('PAYMENT_GATEWAYS');
