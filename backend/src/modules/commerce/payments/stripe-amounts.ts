/**
 * Stripe amounts are integers in the currency's minor unit, and that unit
 * depends on the currency: 10.99 USD = 1099, but 500 JPY = 500.
 * https://docs.stripe.com/currencies#minor-units
 */

/** Charged in whole units (no multiplication). */
const ZERO_DECIMAL = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

/** Whole units only, but still sent x100 (5 ISK = 500): no fractions allowed. */
const WHOLE_UNITS_X100 = new Set(['ISK', 'UGX']);

/**
 * Decimal places Stripe expects for a currency, or null when this
 * integration doesn't charge it: three-decimal currencies (KWD, BHD, JOD,
 * OMR, TND...) have their own rounding rules at Stripe, so rather than risk a
 * wrong amount they are refused at checkout. ISK and UGX are zero-decimal in
 * practice but Stripe still expects them x100, like every other currency.
 */
export function stripeDecimals(currency: string): 0 | 2 | null {
  const code = currency.toUpperCase();
  if (ZERO_DECIMAL.has(code)) return 0;
  let digits: number;
  try {
    digits = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: code,
    }).resolvedOptions().maximumFractionDigits!;
  } catch {
    return null; // not a currency
  }
  return digits > 2 ? null : 2;
}

export const stripeSupports = (currency: string) =>
  stripeDecimals(currency) !== null;

/**
 * 12.5 EGP -> 1250; 849.15 JPY -> 849 (Stripe can't charge fractions of a
 * yen); 899.1 ISK -> 89900.
 */
export function toStripeAmount(amount: number, currency: string): number {
  const decimals = stripeDecimals(currency);
  if (decimals === null) {
    throw new Error(`Stripe payments in ${currency} are not supported`);
  }
  if (WHOLE_UNITS_X100.has(currency.toUpperCase())) {
    return Math.round(amount) * 100;
  }
  return Math.round(amount * 10 ** decimals);
}

export function fromStripeAmount(minor: number, currency: string): number {
  return minor / 10 ** (stripeDecimals(currency) ?? 2);
}

/**
 * What Stripe charges for an order: the sum of its paid lines, each converted
 * like the checkout line items (so the webhook check matches exactly, even
 * when zero-decimal rounding applies per line).
 */
export function stripeOrderAmount(order: {
  currency: string;
  items: { finalPrice: number }[];
}): number {
  return order.items
    .filter((i) => i.finalPrice > 0)
    .reduce((sum, i) => sum + toStripeAmount(i.finalPrice, order.currency), 0);
}
