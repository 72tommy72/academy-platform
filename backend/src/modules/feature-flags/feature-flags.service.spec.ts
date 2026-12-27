import { Role } from 'src/common/enums/role.enum';
import { evaluate, rolloutBucket } from './feature-flags.service';

const flag = (over: Partial<Parameters<typeof evaluate>[0]> = {}) => ({
  key: 'bundles',
  enabled: true,
  rolloutPercent: 100,
  roles: [] as string[],
  userIds: [] as string[],
  ...over,
});
const student = {
  id: '0b6f1a52-1f0e-4bde-9d3d-2c6c7b0f8a11',
  role: Role.STUDENT,
};
const admin = { id: '5d1c2a7e-8c3b-4f2a-9e1d-7a6b5c4d3e2f', role: Role.ADMIN };

describe('feature flag evaluation', () => {
  it('follows enabled for everyone, anonymous included', () => {
    expect(evaluate(flag(), null)).toBe(true);
    expect(evaluate(flag(), student)).toBe(true);
    expect(evaluate(flag({ enabled: false }), student)).toBe(false);
  });

  it('limits to roles', () => {
    const adminsOnly = flag({ roles: [Role.ADMIN] });
    expect(evaluate(adminsOnly, admin)).toBe(true);
    expect(evaluate(adminsOnly, student)).toBe(false);
    expect(evaluate(adminsOnly, null)).toBe(false);
  });

  it('always lets allow-listed testers in, even when disabled', () => {
    expect(
      evaluate(flag({ enabled: false, userIds: [student.id] }), student),
    ).toBe(true);
    expect(
      evaluate(flag({ enabled: false, userIds: [student.id] }), admin),
    ).toBe(false);
  });

  it('rolls out to a stable share of users', () => {
    const ids = Array.from(
      { length: 2000 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    const on = (percent: number) =>
      ids.filter((id) =>
        evaluate(flag({ rolloutPercent: percent }), { id, role: Role.STUDENT }),
      );
    const ten = on(10);
    const fifty = on(50);
    expect(ten.length).toBeGreaterThan(140);
    expect(ten.length).toBeLessThan(260);
    expect(fifty.length).toBeGreaterThan(900);
    expect(fifty.length).toBeLessThan(1100);
    // Raising the percentage only adds users
    expect(ten.every((id) => fifty.includes(id))).toBe(true);
    // Anonymous visitors only get fully rolled-out features
    expect(evaluate(flag({ rolloutPercent: 99 }), null)).toBe(false);
    expect(evaluate(flag({ rolloutPercent: 0 }), student)).toBe(false);
  });

  it('buckets independently per flag', () => {
    expect(rolloutBucket('bundles', student.id)).toBe(
      rolloutBucket('bundles', student.id),
    );
    const differs = Array.from({ length: 50 }, (_, i) =>
      String(i).padStart(12, '0'),
    ).some(
      (suffix) =>
        rolloutBucket('bundles', suffix) !==
        rolloutBucket('affiliates', suffix),
    );
    expect(differs).toBe(true);
  });
});
