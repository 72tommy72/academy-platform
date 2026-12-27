import { join } from 'path';
import { AR_MESSAGES } from './catalog.ar';
import { extractMessages } from './extract-messages';
import { fromAcceptLanguage, requestLocale } from './locale';
import { translate, translateAll } from './translator';

describe('i18n', () => {
  it('has an Arabic translation for every message in the code', () => {
    const missing = extractMessages(join(__dirname, '..', '..'))
      .filter((m) => !Object.prototype.hasOwnProperty.call(AR_MESSAGES, m.text))
      .map((m) => `${m.file.split('/src/')[1]}:${m.line}  ${m.text}`);
    expect(missing).toEqual([]);
  });

  it('resolves the language of a request', () => {
    expect(fromAcceptLanguage('ar-EG,ar;q=0.9,en;q=0.8')).toBe('ar');
    expect(fromAcceptLanguage('fr-FR,en;q=0.5,ar;q=0.9')).toBe('ar');
    expect(fromAcceptLanguage('fr, de')).toBeNull();
    expect(fromAcceptLanguage('*')).toBeNull();
    expect(requestLocale({ query: { lang: 'ar' }, headers: {} })).toBe('ar');
    expect(
      requestLocale({
        query: { lang: 'xx' },
        headers: { 'accept-language': 'ar' },
      }),
    ).toBe('ar');
    expect(requestLocale({ headers: {}, user: { locale: 'ar' } })).toBe('ar');
    expect(
      requestLocale({
        headers: { 'accept-language': 'en-US' },
        user: { locale: 'ar' },
      }),
    ).toBe('en');
    expect(requestLocale(undefined)).toBe('en');
  });

  it('translates fixed and templated messages', () => {
    expect(translate('Course not found', 'ar')).toBe('الدورة غير موجودة');
    expect(translate('Course not found', 'en')).toBe('Course not found');
    expect(translate('You own "NestJS in depth"', 'ar')).toBe(
      'أنت تملك «NestJS in depth» بالفعل',
    );
    expect(
      translate(
        'Your available balance (50 EGP) is below the minimum payout of 100 EGP',
        'ar',
      ),
    ).toBe('رصيدك المتاح (50 EGP) أقل من الحد الأدنى للسحب 100 EGP');
  });

  it('translates enum words inside messages', () => {
    expect(translate('A draft course cannot be approved', 'ar')).toBe(
      'لا يمكن اعتماد دورة حالتها «مسودة»',
    );
    expect(translate('A paid order cannot be cancelled', 'ar')).toBe(
      'لا يمكن إلغاء طلب حالته «مدفوع»',
    );
    expect(translate('A course was reported (spam).', 'ar')).toBe(
      'تم الإبلاغ عن دورة (محتوى مزعج).',
    );
  });

  it('translates messages nested in other messages', () => {
    expect(
      translate(
        'Order 1a2b: paid for 1 course(s) deleted in the meantime — recover the course or refund the order',
        'ar',
      ),
    ).toBe(
      'الطلب 1a2b: تم الدفع مقابل 1 دورة حُذفت في الأثناء — استعد الدورة أو استرد الطلب',
    );
  });

  it('translates class-validator messages, keeping field names', () => {
    expect(
      translateAll(
        [
          'email must be an email',
          'password must be longer than or equal to 8 characters',
          'property studentId should not exist',
          'each value in courseIds must be a UUID',
          'questions.0.prompt must be a string',
          'level must be one of the following values: beginner, advanced',
          "All courseIds's elements must be unique",
        ],
        'ar',
      ),
    ).toEqual([
      'email: يجب أن يكون بريدًا إلكترونيًا صحيحًا',
      'password: يجب ألا يقل عن 8 حرف',
      'الحقل studentId غير مسموح به',
      'كل قيمة في courseIds: يجب أن يكون معرّفًا صالحًا (UUID)',
      'questions.0.prompt: يجب أن يكون نصًا',
      'level: يجب أن يكون إحدى القيم: beginner, advanced',
      'يجب ألا تتكرر عناصر courseIds',
    ]);
  });

  it('stays fast on hostile input (no regex backtracking)', () => {
    // Shaped like templates that start with placeholders ("{0} {1} was ...")
    const hostile = `property ${'a was sent to you (reference '.repeat(3000)} should not exist`;
    const started = Date.now();
    translate(hostile, 'ar');
    translate('a was sent to you (reference '.repeat(60), 'ar');
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('matches placeholders like a lazy group, whatever the titles contain', () => {
    expect(
      translate(
        '"Intro of JS" of "JS of the web" moved to 2026-10-01 18:00 UTC.',
        'ar',
      ),
    ).toBe(
      'تم نقل موعد الجلسة «Intro of JS» في دورة «JS of the web» إلى 2026-10-01 18:00 UTC.',
    );
  });

  it('never looks words up on the object prototype', () => {
    expect(
      translate('"constructor" of "__proto__" moved to toString.', 'ar'),
    ).toBe(
      'تم نقل موعد الجلسة «constructor» في دورة «__proto__» إلى toString.',
    );
    expect(translate('A constructor order cannot be cancelled', 'ar')).toBe(
      'لا يمكن إلغاء طلب حالته «constructor»',
    );
  });

  it('leaves unknown messages in English', () => {
    expect(translate('Something new happened', 'ar')).toBe(
      'Something new happened',
    );
  });
});
