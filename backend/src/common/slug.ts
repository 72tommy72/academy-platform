/**
 * URL slug that keeps any script's letters (Arabic titles stay Arabic),
 * drops accents/diacritics (é -> e, Arabic harakat) and punctuation.
 *
 *   toSlug('NestJS in Depth!') -> 'nestjs-in-depth'
 *   toSlug('كورس عربي')         -> 'كورس-عربي'
 */
export const toSlug = (text: string, maxLength = 200) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
