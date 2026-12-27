/** Money helpers. Amounts are split in integer minor units so parts always add up. */

/** Splits `totalMinor` across items in proportion to `weights` (sums exactly). */
export function allocate(totalMinor: number, weights: number[]) {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!sum) return weights.map(() => 0);
  let given = 0;
  return weights.map((w, i) => {
    const share =
      i === weights.length - 1
        ? totalMinor - given
        : Math.floor((w * totalMinor) / sum);
    given += share;
    return share;
  });
}

/**
 * The price of part of a set, in proportion to list prices: a bundle whose
 * courses the buyer partly owns costs less, fairly.
 */
export function proRata(
  totalMinor: number,
  partMinor: number[],
  allMinor: number[],
) {
  const all = allMinor.reduce((s, v) => s + v, 0);
  const part = partMinor.reduce((s, v) => s + v, 0);
  return all ? Math.round((totalMinor * part) / all) : 0;
}
