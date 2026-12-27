import * as fontkit from 'fontkit';
import type { Font } from 'fontkit';
import { join } from 'path';
import * as pdfText from 'src/common/pdf/pdf-text';
import { hasRtl, shapeLine } from 'src/common/pdf/rtl-text';
import { ReceiptContent, renderReceiptPdf } from './receipt-pdf';

const content = (overrides: Partial<ReceiptContent> = {}): ReceiptContent => ({
  locale: 'en',
  timeZone: 'Africa/Cairo',
  appName: 'Learn',
  issuer: ['Learn LLC', 'Tax reg. no. 123-456-789'],
  website: 'https://learn.example.com',
  reference: '3F2A9C1B',
  orderId: '3f2a9c1b-1234-4a5b-9c8d-0123456789ab',
  paidAt: new Date('2026-09-24T12:05:00Z'),
  refundedAt: null,
  provider: 'paymob',
  transactionId: '987654321',
  buyer: { name: 'محمد حاتم', email: 'mohamed@example.com' },
  currency: 'EGP',
  subtotal: 1200,
  discount: 120,
  total: 1080,
  couponCode: 'WELCOME10',
  items: [
    {
      title: 'NestJS من الصفر',
      subscription: false,
      bundle: false,
      price: 600,
      discount: 60,
      finalPrice: 540,
    },
    {
      title: 'Advanced PostgreSQL',
      subscription: false,
      bundle: true,
      price: 300,
      discount: 30,
      finalPrice: 270,
    },
    {
      title: 'Pro monthly',
      subscription: true,
      bundle: false,
      price: 300,
      discount: 30,
      finalPrice: 270,
    },
  ],
  generatedAt: new Date('2026-09-25T10:00:00Z'),
  ...overrides,
});

/** Renders and returns the PDF plus every line of text drawn on it. */
async function render(overrides: Partial<ReceiptContent> = {}) {
  const drawn: { text: string; opts: pdfText.TextOptions }[] = [];
  const spy = jest
    .spyOn(pdfText, 'drawText')
    .mockImplementation((doc, text, opts) => {
      drawn.push({ text, opts });
      return 0;
    });
  try {
    const pdf = await renderReceiptPdf(content(overrides));
    return { pdf, drawn, lines: drawn.map((d) => d.text) };
  } finally {
    spy.mockRestore();
  }
}

describe('renderReceiptPdf', () => {
  it('renders an English receipt with items, discount and total', async () => {
    const { pdf, lines } = await render();
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('/Lang (en)');
    expect(pdf.toString('latin1')).toContain('(Receipt 3F2A9C1B)'); // Title
    expect(lines).toEqual(
      expect.arrayContaining([
        'Learn',
        'Learn LLC',
        'Receipt',
        'Receipt no.: 3F2A9C1B',
        'محمد حاتم',
        'mohamed@example.com',
        'Method: Card / wallet (Paymob)',
        'Transaction: 987654321',
        'Order ID: 3f2a9c1b-1234-4a5b-9c8d-0123456789ab',
        'NestJS من الصفر',
        'Advanced PostgreSQL (bundle)',
        'Subscription: Pro monthly',
        '-60.00 EGP',
        '1,200.00 EGP',
        'Discount (WELCOME10)',
        '-120.00 EGP',
        'Total paid',
        '1,080.00 EGP',
        'Thank you for learning with Learn.',
      ]),
    );
    // Dates in the requested time zone (Cairo: UTC+3 in September)
    expect(lines).toContain('Paid on: 24 Sept 2026, 15:05 Africa/Cairo');
    expect(lines.join('\n')).not.toContain('REFUNDED');
    expect(lines.join('\n')).not.toContain('Page 1');
  });

  it('lays an Arabic receipt out right-to-left', async () => {
    const { pdf, drawn, lines } = await render({
      locale: 'ar',
      refundedAt: new Date('2026-09-25T08:30:00Z'),
    });
    expect(pdf.toString('latin1')).toContain('/Lang (ar)');
    expect(lines).toEqual(
      expect.arrayContaining([
        'إيصال',
        'رقم الإيصال: 3F2A9C1B',
        'الطريقة: بطاقة / محفظة (Paymob)',
        'اشتراك: Pro monthly',
        'Advanced PostgreSQL (ضمن باقة)',
        'الخصم (WELCOME10)',
        'الإجمالي المدفوع',
        'مسترد',
      ]),
    );
    expect(lines.find((l) => l.startsWith('تم الاسترداد في'))).toContain(
      '1,080.00 EGP',
    );
    // The title starts on the right edge; mixed text reads right-to-left
    const title = drawn.find((d) => d.text === 'إيصال')!;
    expect(title.opts).toMatchObject({ align: 'left', direction: 'rtl' });
    const item = drawn.find((d) => d.text === 'NestJS من الصفر')!;
    expect(item.opts).toMatchObject({ align: 'right', direction: 'rtl' });
    expect(item.opts.x).toBeGreaterThan(500);
  });

  it('continues long orders on more pages, and names deleted buyers', async () => {
    const many = Array.from({ length: 45 }, (_, i) => ({
      title: `Course ${i + 1}`,
      subscription: false,
      bundle: false,
      price: 10,
      discount: 0,
      finalPrice: 10,
    }));
    const { lines } = await render({ items: many, buyer: null });
    expect(lines).toEqual(
      expect.arrayContaining([
        'Course 45',
        'Deleted account',
        'Page 1 of 2',
        'Page 2 of 2',
      ]),
    );
    // Items without a discount show a dash; the header row is repeated
    expect(lines.filter((l) => l === 'Item')).toHaveLength(2);
    expect(lines).toContain('—');
  });

  it('draws real text end to end (no mocks), Arabic diacritics included', async () => {
    const pdf = await renderReceiptPdf(
      content({
        locale: 'ar',
        buyer: { name: 'مُحمّد', email: 'm@example.com' },
      }),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('Arabic shaping', () => {
  const font = fontkit.openSync(
    join(__dirname, '../../common/pdf/assets/Amiri-Regular.ttf'),
  ) as Font;

  it('survives diacritics fontkit cannot position (drawn without them)', () => {
    for (const text of ['شكرًا', 'مُحمّد', 'تعلّمك مع NestJS']) {
      const line = shapeLine(font, text);
      expect(line.advance).toBeGreaterThan(0);
      expect(line.runs.length).toBeGreaterThan(0);
    }
    expect(shapeLine(font, 'مُحمّد').advance).toBe(
      shapeLine(font, 'محمد').advance,
    );
  });

  it('follows the requested paragraph direction', () => {
    const ltr = shapeLine(font, 'NestJS من الصفر', 'ltr');
    const rtl = shapeLine(font, 'NestJS من الصفر', 'rtl');
    expect(ltr.advance).toBeCloseTo(rtl.advance);
    // Visual order: Latin run first (left) in LTR, last in RTL
    expect(ltr.runs[0].glyphs[0].codePoints).toEqual(['N'.charCodeAt(0)]);
    const last = rtl.runs[rtl.runs.length - 1];
    expect(last.glyphs[last.glyphs.length - 1].codePoints).toEqual([
      'S'.charCodeAt(0),
    ]);
    expect(hasRtl('NestJS')).toBe(false);
  });
});
