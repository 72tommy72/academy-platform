/**
 * Same normalisation as the lms_normalize() SQL function used by the
 * full-text index, so queries and documents match:
 * lowercase, strip Arabic diacritics, unify alef/hamza forms, ة -> ه, ى -> ي.
 */
export const normalizeForSearch = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');

/**
 * Turns free text into a safe prefix tsquery: "node ج" -> "node:* & ج:*".
 * Only letters/digits survive, so user input can never break the query syntax.
 * Returns null when nothing searchable is left.
 */
export const toPrefixTsQuery = (text: string, maxTerms = 8) => {
  const terms = normalizeForSearch(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, maxTerms);
  return terms.length ? terms.map((t) => `${t}:*`).join(' & ') : null;
};
