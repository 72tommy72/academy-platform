/** IBAN length per country (ISO 13616), for the countries banks here deal with. */
const IBAN_LENGTHS: Record<string, number> = {
  EG: 29,
  SA: 24,
  AE: 23,
  KW: 30,
  QA: 29,
  BH: 22,
  JO: 30,
  LB: 28,
  DE: 22,
  FR: 27,
  GB: 22,
  IT: 27,
  ES: 24,
  NL: 18,
  TR: 26,
};

/**
 * Structural IBAN check: country code, known length (when the country is
 * known), and the ISO 7064 mod-97 checksum. Typos almost always fail it.
 */
export function isValidIban(input: string): boolean {
  const iban = input.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const expected = IBAN_LENGTHS[iban.slice(0, 2)];
  if (expected && iban.length !== expected) return false;

  // Move the first four characters to the end, letters -> 10..35, then mod 97 == 1.
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of value) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}
