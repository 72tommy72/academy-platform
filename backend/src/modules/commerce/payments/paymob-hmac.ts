import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Fields of the "transaction processed" callback object, in the exact order
 * Paymob concatenates them to compute the HMAC (SHA-512, HMAC secret key).
 */
export const PAYMOB_HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const;

const read = (obj: Record<string, unknown>, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[key]
          : undefined,
      obj,
    );

/** String Paymob signs: raw values (booleans as "true"/"false") joined without separator. */
export const paymobHmacPayload = (obj: Record<string, unknown>) =>
  PAYMOB_HMAC_FIELDS.map((field) => {
    const value = read(obj, field);
    if (value === undefined || value === null) return '';
    // Signed fields are scalars; never stringify an object as "[object Object]".
    return typeof value === 'object'
      ? JSON.stringify(value)
      : String(value as string);
  }).join('');

export const computePaymobHmac = (
  obj: Record<string, unknown>,
  secret: string,
) => createHmac('sha512', secret).update(paymobHmacPayload(obj)).digest('hex');

/** Constant-time comparison of the received `hmac` query param. */
export const isValidPaymobHmac = (
  obj: Record<string, unknown>,
  received: string | undefined,
  secret: string,
) => {
  if (!received || !secret) return false;
  const expected = Buffer.from(computePaymobHmac(obj, secret));
  const actual = Buffer.from(received.toLowerCase());
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
