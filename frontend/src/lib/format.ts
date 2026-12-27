import type { Locale } from './api';

/** Prices: Western digits, thousands separator, then the currency code (e.g. 1,200 EGP). */
export function money(amount: number, currency = 'EGP') {
  const safe = Object.is(amount, -0) ? 0 : amount;
  const value = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
  // Number, sign and currency read as one left-to-right unit, so a minus never
  // drifts to the far end of an Arabic line.
  return `\u2066${value} ${currency}\u2069`;
}

/** Counts and percentages always use Western digits, in both languages. */
export function num(value: number) {
  return new Intl.NumberFormat('en-US').format(value);
}

export function percent(value: number) {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value)}%`;
}

function dateLocale(locale: Locale) {
  return locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
}

export function formatDate(iso: string | null | undefined, locale: Locale) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(dateLocale(locale), { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

export function formatDateTime(iso: string | null | undefined, locale: Locale) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Clock time only, local to the reader, Western digits. */
export function formatTime(iso: string | Date, locale: Locale) {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(dateLocale(locale), { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

/** Weekday name only. */
export function formatWeekday(iso: string | Date, locale: Locale) {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(dateLocale(locale), { weekday: 'short' }).format(date);
}

/** Short month name only. */
export function formatMonthShort(iso: string | Date, locale: Locale) {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(dateLocale(locale), { month: 'short' }).format(date);
}

export function formatMonth(month: string, locale: Locale) {
  const [year, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(dateLocale(locale), { month: 'short' }).format(new Date(year, (m || 1) - 1, 1));
}

/** "40 min" / "2 h 15 min" — for lesson and course lengths. */
type DurationKey =
  | 'common.min'
  | 'common.minOne'
  | 'common.minTwo'
  | 'common.minPlural'
  | 'common.hour'
  | 'common.hourOne'
  | 'common.hourTwo'
  | 'common.hourPlural'
  | 'common.durationJoin';

const unit = (n: number, t: (k: DurationKey) => string, one: DurationKey, two: DurationKey, many: DurationKey, plain: DurationKey) => {
  if (n === 1) return t(one);
  if (n === 2) return t(two);
  if (n >= 3 && n <= 10) return `${n} ${t(many)}`;
  return `${n} ${t(plain)}`;
};

export function duration(seconds: number | null | undefined, t: (k: DurationKey) => string) {
  if (!seconds || seconds <= 0) return '\u2014';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return unit(totalMinutes, t, 'common.minOne', 'common.minTwo', 'common.minPlural', 'common.min');
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hourText = unit(hours, t, 'common.hourOne', 'common.hourTwo', 'common.hourPlural', 'common.hour');
  if (!minutes) return hourText;
  const minuteText = unit(minutes, t, 'common.minOne', 'common.minTwo', 'common.minPlural', 'common.min');
  return `${hourText}${t('common.durationJoin')}${minuteText}`;
}

export function minutesLabel(minutes: number, t: (k: DurationKey) => string) {
  return duration(minutes * 60, t);
}

/** "in 40 min" / "3 days ago" — relative, in the reader's language. */
export function relative(iso: string, locale: Locale) {
  const diffMs = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat(dateLocale(locale), { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536e6],
    ['month', 2592e6],
    ['day', 864e5],
    ['hour', 36e5],
    ['minute', 6e4],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms || unit === 'minute') return rtf.format(Math.round(diffMs / ms), unit);
  }
  return rtf.format(0, 'minute');
}

/**
 * A category label in the reader's language. Categories are entered in English
 * with an optional Arabic name, so Arabic falls back to the English one when an
 * admin has not filled it in yet.
 */
export function categoryLabel(
  category: { name: string; nameAr?: string | null } | null | undefined,
  locale: Locale,
) {
  if (!category) return '';
  if (locale !== 'ar') return category.name;
  const arabic = category.nameAr?.trim();
  return arabic || category.name;
}

const LATIN = /[A-Za-z]/;
const ARABIC = /[\u0600-\u06FF]/;

/** Two initials from a title, never mixing scripts: a Latin title gives Latin
 *  initials, an Arabic title Arabic ones. A camel-cased word contributes its
 *  word-part capitals, so "TypeScript" gives TS rather than a T next to a lam. */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const first = words[0][0] ?? '';
  const keep = LATIN.test(first) ? LATIN : ARABIC.test(first) ? ARABIC : null;
  const picked = words
    .map((word) => word[0] ?? '')
    .filter((char) => (keep ? keep.test(char) : true) || /[0-9]/.test(char));
  if (picked.length >= 2) return picked.slice(0, 2).join('').toUpperCase();
  if (keep === LATIN) {
    const parts = words[0].match(/[A-Z][a-z]/g) ?? [];
    if (parts.length >= 2) return parts.slice(0, 2).map((part) => part[0]).join('');
  }
  return picked.join('').toUpperCase();
}

/** Stable colour for an avatar or course placeholder, from any string. */
export function hueFrom(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  return hash;
}

export function discountPercent(price: number, compareAt: number | null | undefined) {
  if (!compareAt || compareAt <= price) return null;
  return Math.round(((compareAt - price) / compareAt) * 100);
}
