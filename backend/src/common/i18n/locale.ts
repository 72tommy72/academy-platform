/** Languages the API answers in. English is the source language of every message. */
export const LOCALES = ['en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (LOCALES as readonly string[]).includes(value);

/** Best supported language of an `Accept-Language` header, or null. */
export function fromAcceptLanguage(header: string | undefined | null) {
  if (!header) return null;
  const ranked = header
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag: tag.toLowerCase(), q: q ? Number(q.slice(2)) : 1 };
    })
    .filter((l) => l.tag && !Number.isNaN(l.q) && l.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    const base = tag.split('-')[0];
    if (isLocale(base)) return base;
  }
  return null;
}

interface LocaleSource {
  query?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
  user?: { locale?: string | null };
}

/**
 * Language of a request: `?lang=ar`, then `Accept-Language`, then the
 * language saved on the account, then English.
 */
export function requestLocale(req: LocaleSource | undefined): Locale {
  const query = req?.query?.lang;
  if (isLocale(query)) return query;
  const header = req?.headers?.['accept-language'];
  const accepted = fromAcceptLanguage(
    Array.isArray(header) ? header.join(',') : header,
  );
  if (accepted) return accepted;
  if (isLocale(req?.user?.locale)) return req.user.locale;
  return DEFAULT_LOCALE;
}
