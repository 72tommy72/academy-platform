import { PlanInterval } from './entities/subscription-plan.entity';
import { addInterval } from './subscriptions.service';

describe('addInterval', () => {
  const at = (iso: string) => new Date(iso);
  it('adds a month, clamping to the end of shorter months', () => {
    expect(
      addInterval(at('2026-01-15T10:00:00Z'), PlanInterval.MONTH).toISOString(),
    ).toBe('2026-02-15T10:00:00.000Z');
    expect(
      addInterval(at('2026-01-31T10:00:00Z'), PlanInterval.MONTH).toISOString(),
    ).toBe('2026-02-28T10:00:00.000Z');
    expect(
      addInterval(at('2028-01-31T10:00:00Z'), PlanInterval.MONTH).toISOString(),
    ).toBe('2028-02-29T10:00:00.000Z');
    expect(
      addInterval(at('2026-12-31T23:00:00Z'), PlanInterval.MONTH).toISOString(),
    ).toBe('2027-01-31T23:00:00.000Z');
  });

  it('adds a year, Feb 29 becoming Feb 28', () => {
    expect(
      addInterval(at('2026-09-24T00:00:00Z'), PlanInterval.YEAR).toISOString(),
    ).toBe('2027-09-24T00:00:00.000Z');
    expect(
      addInterval(at('2028-02-29T12:00:00Z'), PlanInterval.YEAR).toISOString(),
    ).toBe('2029-02-28T12:00:00.000Z');
  });
});
