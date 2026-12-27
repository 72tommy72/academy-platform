import { num } from './format';

/**
 * Arabic count agreement: 1 takes the singular, 2 the dual, 3-10 the plural, 11+ the accusative singular.
 * Used after a numeral, so the numeral itself stays in front of the returned noun.
 */
const NOUNS = {
  course: ['دورة', 'دورتان', 'دورات', 'دورة'],
  lesson: ['درس', 'درسان', 'دروس', 'درسًا'],
  student: ['طالب', 'طالبان', 'طلاب', 'طالبًا'],
  question: ['سؤال', 'سؤالان', 'أسئلة', 'سؤالًا'],
  review: ['تقييم', 'تقييمان', 'تقييمات', 'تقييمًا'],
  result: ['نتيجة', 'نتيجتان', 'نتائج', 'نتيجة'],
  day: ['يوم', 'يومان', 'أيام', 'يومًا'],
  hour: ['ساعة', 'ساعتان', 'ساعات', 'ساعة'],
  section: ['قسم', 'قسمان', 'أقسام', 'قسمًا'],
  file: ['ملف مرفق', 'ملفان مرفقان', 'ملفات مرفقة', 'ملفًا مرفقًا'],
  char: ['حرف', 'حرفان', 'أحرف', 'حرفًا'],
  submission: ['تسليم', 'تسليمان', 'تسليمات', 'تسليمًا'],
  task: ['بند', 'بندان', 'بنود', 'بندًا'],
} as const;

export type CountNoun = keyof typeof NOUNS;

/** Nouns that take the feminine "واحدة" in the one-count phrase. */
const FEMININE: ReadonlySet<CountNoun> = new Set(['course', 'result', 'hour']);

/**
 * The noun with Arabic agreement, including the numeral where Arabic wants one:
 * 1 → "درس واحد", 2 → "درسان" (the dual carries the count, so no numeral),
 * 3-10 → "4 دروس", 11+ → "12 درسًا".
 */
export function arNoun(count: number, noun: CountNoun) {
  const forms = NOUNS[noun];
  if (count === 1) return `${forms[0]} ${FEMININE.has(noun) ? 'واحدة' : 'واحد'}`;
  if (count === 2) return forms[1];
  if (count >= 3 && count <= 10) return forms[2];
  return forms[3];
}

/** The whole phrase, numeral included where Arabic wants one: "5 طلاب", "درسان", "درس واحد". */
export function arCount(count: number, noun: CountNoun) {
  if (count === 1 || count === 2) return arNoun(count, noun);
  return `${num(count)} ${arNoun(count, noun)}`;
}

/** Genitive forms for "X من Y" phrases: "1 من 2 درسين", "3 من 5 دروس". */
const GENITIVE: Readonly<Record<CountNoun, [string, string]>> = {
  course: ['دورة', 'دورتين'],
  lesson: ['درس', 'درسين'],
  student: ['طالب', 'طالبين'],
  question: ['سؤال', 'سؤالين'],
  review: ['تقييم', 'تقييمين'],
  result: ['نتيجة', 'نتيجتين'],
  day: ['يوم', 'يومين'],
  hour: ['ساعة', 'ساعتين'],
  section: ['قسم', 'قسمين'],
  file: ['ملف مرفق', 'ملفين مرفقين'],
  char: ['حرف', 'حرفين'],
  submission: ['تسليم', 'تسليمين'],
  task: ['بند', 'بندين'],
};

export function arNounGenitive(count: number, noun: CountNoun) {
  const [one, two] = GENITIVE[noun];
  if (count === 1) return one;
  if (count === 2) return two;
  return arNoun(count, noun);
}
