import {
  fromStripeAmount,
  stripeDecimals,
  stripeOrderAmount,
  stripeSupports,
  toStripeAmount,
} from './stripe-amounts';

describe('Stripe amounts', () => {
  it('uses cents for two-decimal currencies', () => {
    expect(toStripeAmount(250, 'EGP')).toBe(25000);
    expect(toStripeAmount(10.99, 'usd')).toBe(1099);
    expect(toStripeAmount(0.1 + 0.2, 'EUR')).toBe(30);
    expect(fromStripeAmount(25000, 'EGP')).toBe(250);
  });

  it('uses whole units for zero-decimal currencies', () => {
    expect(stripeDecimals('JPY')).toBe(0);
    expect(toStripeAmount(1000, 'JPY')).toBe(1000);
    expect(toStripeAmount(849.15, 'jpy')).toBe(849);
    expect(toStripeAmount(25000, 'XOF')).toBe(25000);
    expect(fromStripeAmount(1000, 'KRW')).toBe(1000);
  });

  it('sends ISK and UGX x100 but in whole units, as Stripe requires', () => {
    expect(toStripeAmount(5, 'ISK')).toBe(500);
    expect(toStripeAmount(5, 'UGX')).toBe(500);
    // 999 ISK with a 10% coupon: Stripe refuses fractions of a krona
    expect(toStripeAmount(899.1, 'isk')).toBe(89900);
    expect(toStripeAmount(999.5, 'UGX')).toBe(100000);
    expect(
      stripeOrderAmount({ currency: 'ISK', items: [{ finalPrice: 899.1 }] }),
    ).toBe(89900);
  });

  it('refuses three-decimal currencies instead of guessing', () => {
    for (const code of ['KWD', 'BHD', 'JOD', 'OMR', 'TND']) {
      expect(stripeSupports(code)).toBe(false);
      expect(() => toStripeAmount(10, code)).toThrow(/not supported/);
    }
    expect(stripeSupports('EGP')).toBe(true);
  });

  it('computes the order amount line by line, like the checkout lines', () => {
    const order = {
      currency: 'JPY',
      items: [{ finalPrice: 849.15 }, { finalPrice: 100.4 }, { finalPrice: 0 }],
    };
    // Rounding the total instead (949.55 -> 950) would not match Stripe's 949
    expect(stripeOrderAmount(order)).toBe(949);
    expect(
      stripeOrderAmount({
        currency: 'EGP',
        items: [{ finalPrice: 199.99 }, { finalPrice: 50.01 }],
      }),
    ).toBe(25000);
  });
});
