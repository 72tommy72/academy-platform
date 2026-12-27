import { allocate, proRata } from './money';

describe('money', () => {
  it('allocates proportionally and always sums exactly', () => {
    expect(allocate(24000, [19999, 10001])).toEqual([15999, 8001]);
    expect(allocate(100, [1, 1, 1])).toEqual([33, 33, 34]);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
    expect(allocate(500, [0, 0])).toEqual([0, 0]);
    for (const total of [1, 99, 12345, 999999]) {
      const parts = allocate(total, [3, 7, 11, 13]);
      expect(parts.reduce((s, v) => s + v, 0)).toBe(total);
    }
  });

  it('prices part of a set in proportion to list prices', () => {
    expect(proRata(24000, [10001], [19999, 10001])).toBe(8001);
    expect(proRata(24000, [19999, 10001], [19999, 10001])).toBe(24000);
    expect(proRata(24000, [], [19999])).toBe(0);
  });
});
