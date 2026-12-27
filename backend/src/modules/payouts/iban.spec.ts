import { isValidIban } from './iban';

describe('isValidIban', () => {
  it('accepts valid IBANs, with or without spaces', () => {
    expect(isValidIban('EG380019000500000000263180002')).toBe(true);
    expect(isValidIban('eg38 0019 0005 0000 0000 2631 80002')).toBe(true);
    expect(isValidIban('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(isValidIban('DE89370400440532013000')).toBe(true);
    expect(isValidIban('SA0380000000608010167519')).toBe(true);
  });

  it('rejects wrong check digits, wrong lengths and junk', () => {
    expect(isValidIban('EG380019000500000000263180003')).toBe(false);
    expect(isValidIban('EG38001900050000000026318000')).toBe(false); // 28 chars
    expect(isValidIban('ZZ00ABCDEFGHIJKL')).toBe(false);
    expect(isValidIban('123456789')).toBe(false);
    expect(isValidIban('')).toBe(false);
  });
});
