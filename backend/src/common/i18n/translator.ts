import { AR_MESSAGES, AR_PATTERNS, AR_TERMS } from './catalog.ar';
import { Locale } from './locale';

type Render = (params: string[], depth: number) => string;

interface Template {
  /** The English text around the placeholders: `Order {0} not found` -> ['Order ', ' not found'] */
  literals: string[];
  render: Render;
  /** Literal characters in the English pattern (more = more specific) */
  weight: number;
}

/** Messages longer than this are left in English (nothing we write is that long). */
const MAX_LENGTH = 2000;

const own = (map: object, key: string) =>
  Object.prototype.hasOwnProperty.call(map, key);

/**
 * Matches a message against a template without regular expressions (so no
 * catastrophic backtracking on hostile input): each placeholder takes at
 * least one character, up to the first occurrence of the text that follows
 * it — like a lazy `(.+?)`, in linear time. Returns the captured values.
 */
function match(literals: string[], message: string): string[] | null {
  const first = literals[0];
  const last = literals[literals.length - 1];
  if (
    message.length < first.length + last.length + literals.length - 1 ||
    !message.startsWith(first) ||
    !message.endsWith(last)
  ) {
    return null;
  }
  const end = message.length - last.length;
  const params: string[] = [];
  let pos = first.length;
  for (let i = 1; i < literals.length - 1; i++) {
    const at = message.indexOf(literals[i], pos + 1);
    if (at < 0 || at + literals[i].length > end) return null;
    params.push(message.slice(pos, at));
    pos = at + literals[i].length;
  }
  if (end - pos < 1) return null;
  params.push(message.slice(pos, end));
  return params;
}

/** `Order {0} not found` -> its literals and renderer. */
function compile(
  english: string,
  arabic: string | ((...params: string[]) => string),
): Template {
  const literals = english.split(/\{\d+\}/);
  const indexes = [...english.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
  // Params arrive in match order; the English may number them differently.
  const position = new Map(indexes.map((n, i) => [n, i]));
  const render: Render =
    typeof arabic === 'function'
      ? (params) => arabic(...indexes.map((n) => params[position.get(n)!]))
      : (params, depth) =>
          arabic.replace(/\{(\d+)\}/g, (_, n: string) => {
            const i = position.get(Number(n));
            return i === undefined
              ? `{${n}}`
              : translateValue(params[i], depth);
          });
  return { literals, render, weight: literals.join('').length };
}

const exact = new Map<string, string>();
const templates: Template[] = [];
for (const [english, arabic] of Object.entries(AR_MESSAGES)) {
  if (/\{\d+\}/.test(english)) templates.push(compile(english, arabic));
  else if (typeof arabic === 'string') exact.set(english, arabic);
}
templates.sort((a, b) => b.weight - a.weight);

/** A value captured from an English message: a known word, a known message, or kept as is. */
function translateValue(value: string, depth: number): string {
  if (own(AR_TERMS, value)) return AR_TERMS[value];
  const lower = value.toLowerCase();
  if (own(AR_TERMS, lower)) return AR_TERMS[lower];
  return depth < 2 ? toArabic(value, depth + 1) : value;
}

function toArabic(message: string, depth = 0): string {
  const known = exact.get(message);
  if (known !== undefined) return known;
  if (message.length > MAX_LENGTH) return message;
  for (const template of templates) {
    const params = match(template.literals, message);
    if (params) return template.render(params, depth);
  }
  for (const [regex, replace] of AR_PATTERNS) {
    const found = regex.exec(message);
    if (found) return replace(...found.slice(1));
  }
  return message;
}

/** The message in `locale`; untranslated messages stay in English. */
export function translate(message: string, locale: Locale): string {
  if (locale === 'en' || typeof message !== 'string' || !message) {
    return message;
  }
  return toArabic(message);
}

export function translateAll<T extends string | string[]>(
  message: T,
  locale: Locale,
): T {
  return (
    Array.isArray(message)
      ? message.map((m) => translate(m, locale))
      : translate(message, locale)
  ) as T;
}
