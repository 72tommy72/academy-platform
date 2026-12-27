import { toReceipt } from '../../modules/notifications/email.listener';
import {
  accountSuspendedTemplate,
  courseRejectedTemplate,
  escapeHtml,
  formatMoney,
  orderReceiptTemplate,
} from './mail.templates';

describe('mail templates', () => {
  it('escapes HTML in user-provided text', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
    const { html } = courseRejectedTemplate(
      'LMS',
      '<img src=x onerror=alert(1)>',
      'Course <script>',
      'Needs <b>more</b>',
    );
    expect(html).not.toMatch(/<img|<script|<b>/);
    expect(html).toContain('Needs &lt;b&gt;more&lt;/b&gt;');
  });

  it('formats money with two decimals and thousands separators', () => {
    expect(formatMoney(1500, 'EGP')).toBe('1,500.00 EGP');
    expect(formatMoney(99.5, 'USD')).toBe('99.50 USD');
  });

  it('renders a receipt from an order event', () => {
    const receipt = toReceipt({
      orderId: 'abcdef12-3456-7890-abcd-ef1234567890',
      userId: 'u1',
      gift: false,
      currency: 'EGP',
      subtotal: 800,
      discount: 80,
      total: 720,
      couponCode: 'SAVE10',
      provider: 'paymob',
      paidAt: new Date('2026-09-24T10:30:00Z'),
      items: [
        {
          itemId: 'i1',
          kind: 'course',
          bundleId: null,
          planId: null,
          courseId: 'c1',
          courseTitle: 'Node & Nest',
          teacherId: 't1',
          price: 500,
          finalPrice: 450,
          affiliateId: null,
          affiliateCommission: 0,
        },
        {
          itemId: 'i2',
          kind: 'course',
          bundleId: null,
          planId: null,
          courseId: 'c2',
          courseTitle: 'SQL',
          teacherId: 't1',
          price: 300,
          finalPrice: 270,
          affiliateId: null,
          affiliateCommission: 0,
        },
      ],
    });
    expect(receipt).toMatchObject({
      reference: 'ABCDEF12',
      paymentMethod: 'Card / wallet (Paymob)',
    });

    const { subject, html } = orderReceiptTemplate('LMS', 'Sara', receipt);
    expect(subject).toBe('Your receipt — order ABCDEF12');
    expect(html).toContain('Node &amp; Nest');
    expect(html).toContain('Discount (SAVE10)');
    expect(html).toContain('-80.00 EGP');
    expect(html).toContain('720.00 EGP');
    expect(html).toContain('24 Sept 2026, 10:30 UTC');

    // Arabic: right-to-left, Arabic labels, Western digits for money
    const ar = orderReceiptTemplate('LMS', 'سارة', receipt, 'ar');
    expect(ar.subject).toBe('إيصالك — الطلب ABCDEF12');
    expect(ar.html).toContain('dir="rtl"');
    expect(ar.html).toContain('مرحبًا سارة،');
    expect(ar.html).toContain('الخصم (SAVE10)');
    expect(ar.html).toContain('720.00 EGP');
    expect(ar.html).toContain('بطاقة / محفظة (Paymob)');
    expect(ar.html).not.toContain('Subtotal');
  });

  it('translates known reasons in Arabic emails, and leaves free text alone', () => {
    expect(
      accountSuspendedTemplate('LMS', 'Sara', 'Reported for spam', 'ar').html,
    ).toContain('تم الإبلاغ بسبب: محتوى مزعج');
    expect(
      accountSuspendedTemplate('LMS', 'Sara', 'Repeated abuse', 'ar').html,
    ).toContain('Repeated abuse');
  });
});
