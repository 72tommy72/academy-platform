import { createHmac } from 'crypto';
import {
  computePaymobHmac,
  isValidPaymobHmac,
  PAYMOB_HMAC_FIELDS,
  paymobHmacPayload,
} from './paymob-hmac';

const tx = {
  amount_cents: 10000,
  created_at: '2026-09-24T12:00:00.000000',
  currency: 'EGP',
  error_occured: false,
  has_parent_transaction: false,
  id: 192036465,
  integration_id: 4569876,
  is_3d_secure: true,
  is_auth: false,
  is_capture: false,
  is_refunded: false,
  is_standalone_payment: true,
  is_voided: false,
  order: { id: 217503754 },
  owner: 302852,
  pending: false,
  source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
  success: true,
  extra_field_not_signed: 'ignored',
};

describe('Paymob HMAC', () => {
  it('concatenates the 20 documented fields in order, booleans as text', () => {
    expect(PAYMOB_HMAC_FIELDS).toHaveLength(20);
    expect(paymobHmacPayload(tx)).toBe(
      '100002026-09-24T12:00:00.000000EGPfalsefalse1920364654569876truefalsefalsefalsetruefalse217503754302852false2346MasterCardcardtrue',
    );
  });

  it('signs with HMAC-SHA512 (hex)', () => {
    const expected = createHmac('sha512', 'secret')
      .update(paymobHmacPayload(tx))
      .digest('hex');
    expect(computePaymobHmac(tx, 'secret')).toBe(expected);
  });

  it('accepts only the right signature (case-insensitive hex)', () => {
    const hmac = computePaymobHmac(tx, 'secret');
    expect(isValidPaymobHmac(tx, hmac, 'secret')).toBe(true);
    expect(isValidPaymobHmac(tx, hmac.toUpperCase(), 'secret')).toBe(true);
    expect(isValidPaymobHmac(tx, hmac, 'other-secret')).toBe(false);
    expect(isValidPaymobHmac({ ...tx, amount_cents: 1 }, hmac, 'secret')).toBe(
      false,
    );
    expect(isValidPaymobHmac(tx, undefined, 'secret')).toBe(false);
    expect(isValidPaymobHmac(tx, hmac, '')).toBe(false);
  });
});
