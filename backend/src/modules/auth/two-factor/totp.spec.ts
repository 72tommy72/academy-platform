import { SecretBox } from 'src/common/crypto/secret-box';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  matchTotp,
  otpauthUrl,
  totp,
} from './totp';

// RFC 4226 / RFC 6238 test secret
const SECRET = Buffer.from('12345678901234567890');
const SECRET_B32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('TOTP', () => {
  it('encodes base32 both ways', () => {
    expect(base32Encode(SECRET)).toBe(SECRET_B32);
    expect(base32Decode(SECRET_B32).equals(SECRET)).toBe(true);
    expect(
      base32Decode('gezd gnbv-gy3t=').equals(base32Decode('GEZDGNBVGY3T')),
    ).toBe(true);
    const random = generateTotpSecret();
    expect(random).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(random))).toBe(random);
  });

  it('matches the RFC 4226 HOTP test values', () => {
    expect(Array.from({ length: 10 }, (_, i) => hotp(SECRET, i))).toEqual([
      '755224',
      '287082',
      '359152',
      '969429',
      '338314',
      '254676',
      '287922',
      '162583',
      '399871',
      '520489',
    ]);
  });

  it('matches the RFC 6238 TOTP test values (SHA-1, 8 digits)', () => {
    const cases: [number, string][] = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
      [20000000000, '65353130'],
    ];
    for (const [seconds, code] of cases) {
      expect(totp(SECRET_B32, seconds * 1000, 8)).toBe(code);
    }
  });

  it('accepts one step of clock drift, not more', () => {
    const now = 1_790_000_000_000;
    const code = totp(SECRET_B32, now);
    const step = Math.floor(now / 30_000);
    expect(matchTotp(SECRET_B32, code, now)).toBe(step);
    expect(matchTotp(SECRET_B32, code, now + 30_000)).toBe(step);
    expect(matchTotp(SECRET_B32, code, now - 30_000)).toBe(step);
    expect(matchTotp(SECRET_B32, code, now + 90_000)).toBeNull();
    expect(matchTotp(SECRET_B32, '12345', now)).toBeNull();
    expect(matchTotp(SECRET_B32, 'abcdef', now)).toBeNull();
  });

  it('builds the otpauth URL authenticator apps scan', () => {
    expect(otpauthUrl(SECRET_B32, 'sara@test.com', 'My LMS')).toBe(
      `otpauth://totp/My%20LMS%3Asara%40test.com?secret=${SECRET_B32}&issuer=My+LMS&algorithm=SHA1&digits=6&period=30`,
    );
  });
});

describe('SecretBox', () => {
  it('round-trips, and refuses tampering or another key', () => {
    const box = new SecretBox('key-one');
    const sealed = box.seal(SECRET_B32);
    expect(sealed).toMatch(/^v1\./);
    expect(sealed).not.toContain(SECRET_B32);
    expect(box.seal(SECRET_B32)).not.toBe(sealed); // random IV
    expect(box.open(sealed)).toBe(SECRET_B32);

    const [v, iv, tag, data] = sealed.split('.');
    const flipped = `${v}.${iv}.${tag}.${data.slice(0, -2)}${data.endsWith('A') ? 'B' : 'A'}${data.slice(-1)}`;
    expect(() => box.open(flipped)).toThrow();
    expect(() => new SecretBox('key-two').open(sealed)).toThrow();
    expect(() => box.open('plain-text')).toThrow('Unknown secret format');
  });
});
