import { randomBytes } from 'crypto';
import { parse } from 'dotenv';
import { readFileSync } from 'fs';
import { join } from 'path';
import { envValidationSchema } from './env.validation';

/** .env.example as a new developer gets it after `npm run env:init`. */
const example = () => ({
  ...parse(readFileSync(join(__dirname, '../../.env.example'))),
  JWT_ACCESS_SECRET: randomBytes(48).toString('hex'),
  JWT_REFRESH_SECRET: randomBytes(48).toString('hex'),
});

describe('Environment validation', () => {
  it('accepts .env.example once the secrets are filled (empty settings mean "default")', () => {
    const { error } = envValidationSchema.validate(example(), {
      abortEarly: false,
      allowUnknown: true,
    });
    expect(error?.details.map((d) => d.message) ?? []).toEqual([]);
  });

  it('refuses missing or identical JWT secrets', () => {
    const env = example();
    const missing = envValidationSchema.validate(
      { ...env, JWT_ACCESS_SECRET: '' },
      { allowUnknown: true },
    );
    expect(missing.error).toBeDefined();
    const same = envValidationSchema.validate(
      { ...env, JWT_REFRESH_SECRET: env.JWT_ACCESS_SECRET },
      { allowUnknown: true },
    );
    expect(same.error).toBeDefined();
  });

  it('keeps the refund window within the earnings hold', () => {
    const { error } = envValidationSchema.validate(
      { ...example(), REFUND_REQUEST_DAYS: '30', EARNINGS_HOLD_DAYS: '14' },
      { allowUnknown: true },
    );
    expect(error).toBeDefined();
  });
});
