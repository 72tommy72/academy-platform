export enum OrderStatus {
  PENDING = 'pending',
  PAID = 'paid',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  REFUNDED = 'refunded',
}

export enum PaymentProvider {
  /** Paymob Unified Checkout (Egypt, cards + wallets) */
  PAYMOB = 'paymob',
  /** Stripe Checkout (international cards, Apple/Google Pay) */
  STRIPE = 'stripe',
  /** Development only: a local "pay" link that simulates a successful payment */
  FAKE = 'fake',
  /** Total was 0 after a coupon — nothing to charge */
  FREE = 'free',
}

export enum CouponType {
  PERCENTAGE = 'percentage',
  FIXED = 'fixed',
}
