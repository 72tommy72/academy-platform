export enum EarningType {
  /** Instructor's share of a sold course */
  SALE = 'sale',
  /** Reversal of a sale after a refund (negative amounts) */
  REFUND = 'refund',
  /** Instructor's share of a finished subscription period (by the subscriber's activity) */
  SUBSCRIPTION = 'subscription',
  /** Reversal of a subscription share after the period was refunded */
  SUBSCRIPTION_REFUND = 'subscription_refund',
  /** Affiliate's commission on a referred sale */
  AFFILIATE = 'affiliate',
  /** Reversal of a commission after the sale was refunded */
  AFFILIATE_REFUND = 'affiliate_refund',
}

export enum PayoutStatus {
  REQUESTED = 'requested',
  /** An admin is sending the money: the amount is final, the instructor can't cancel */
  PROCESSING = 'processing',
  PAID = 'paid',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
}

/** How an instructor in Egypt gets paid */
export enum PayoutMethod {
  BANK_TRANSFER = 'bank_transfer',
  INSTAPAY = 'instapay',
  MOBILE_WALLET = 'mobile_wallet',
}
