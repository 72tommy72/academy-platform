import { Locale } from 'src/common/i18n/locale';
import { drawText, renderPdf, TextStyle } from 'src/common/pdf/pdf-text';
import {
  formatDate,
  formatMoney,
  paymentMethodLabel,
} from 'src/infra/mail/mail.templates';

export interface ReceiptItem {
  title: string;
  subscription: boolean;
  /** Bought as part of a bundle (its price split across the courses) */
  bundle: boolean;
  price: number;
  discount: number;
  finalPrice: number;
}

export interface ReceiptContent {
  locale: Locale;
  /** IANA time zone of the dates */
  timeZone: string;
  appName: string;
  /** Seller details (company, address, tax number...), one per line */
  issuer: string[];
  website: string | null;
  /** Short reference, as in the receipt email */
  reference: string;
  /** The order's readable number (ORD-1001), never its UUID. */
  orderNumber: string;
  paidAt: Date;
  refundedAt: Date | null;
  provider: string;
  transactionId: string | null;
  /** null: the account was deleted */
  buyer: { name: string; email: string } | null;
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  couponCode: string | null;
  items: ReceiptItem[];
  generatedAt: Date;
}

const LABELS = {
  en: {
    receipt: 'Receipt',
    reference: 'Receipt no.',
    billedTo: 'Billed to',
    deletedAccount: 'Deleted account',
    payment: 'Payment',
    paidOn: 'Paid on',
    method: 'Method',
    transaction: 'Transaction',
    orderNumber: 'Order no.',
    item: 'Item',
    price: 'Price',
    discount: 'Discount',
    amount: 'Amount',
    subscription: 'Subscription',
    bundle: 'bundle',
    subtotal: 'Subtotal',
    total: 'Total paid',
    refunded: 'REFUNDED',
    refundedOn: (date: string, amount: string) =>
      `Refunded on ${date}: ${amount} returned to the original payment method.`,
    thanks: (app: string) => `Thank you for learning with ${app}.`,
    generated: 'Generated on',
    page: (n: number, of: number) => `Page ${n} of ${of}`,
  },
  ar: {
    receipt: 'إيصال',
    reference: 'رقم الإيصال',
    billedTo: 'العميل',
    deletedAccount: 'حساب محذوف',
    payment: 'الدفع',
    paidOn: 'تاريخ الدفع',
    method: 'الطريقة',
    transaction: 'رقم العملية',
    orderNumber: 'رقم الطلب',
    item: 'البند',
    price: 'السعر',
    discount: 'الخصم',
    amount: 'المبلغ',
    subscription: 'اشتراك',
    bundle: 'ضمن باقة',
    subtotal: 'المجموع الفرعي',
    total: 'الإجمالي المدفوع',
    refunded: 'مسترد',
    refundedOn: (date: string, amount: string) =>
      `تم الاسترداد في ${date}: أُعيد ${amount} إلى وسيلة الدفع الأصلية.`,
    // No Latin name at the end of an Arabic sentence: the full stop resolved
    // to the wrong side of it. The brand is on the header line instead.
    thanks: (_app: string) => 'شكرًا لتعلّمك معنا.',
    generated: 'أُنشئ في',
    page: (n: number, of: number) => `صفحة ${n} من ${of}`,
  },
};

const COLORS = {
  ink: '#1f2937',
  muted: '#6b7280',
  accent: '#4f46e5',
  line: '#e5e7eb',
  header: '#f3f4f6',
  refund: '#b91c1c',
};

const MARGIN = 48;
const ROW = 24;
const FOOTER = 70;

/**
 * Renders the receipt of a paid (or refunded) order: A4 portrait, in the
 * reader's language. Arabic receipts are laid out right-to-left (the whole
 * page is mirrored), amounts keep Western digits as in the emails.
 */
export function renderReceiptPdf(content: ReceiptContent): Promise<Buffer> {
  const t = LABELS[content.locale];
  const rtl = content.locale === 'ar';
  const money = (amount: number) => formatMoney(amount, content.currency);
  const date = (value: Date) =>
    formatDate(value, content.locale, content.timeZone);

  return renderPdf(
    {
      size: 'A4',
      margin: 0,
      bufferPages: true,
      lang: content.locale,
      info: {
        Title: `${t.receipt} ${content.reference}`,
        Author: content.appName,
        Subject: `Order ${content.orderNumber}`,
      },
    },
    (doc) => {
      const W = doc.page.width;
      const H = doc.page.height;
      /** Positions are written for left-to-right and mirrored for Arabic. */
      const at = (x: number) => (rtl ? W - x : x);
      const START = rtl ? 'right' : 'left';
      const END = rtl ? 'left' : 'right';
      const text = (
        value: string,
        x: number,
        y: number,
        style: TextStyle & {
          align?: 'start' | 'end';
          maxWidth?: number;
        },
      ) =>
        drawText(doc, value, {
          direction: rtl ? 'rtl' : 'ltr',
          ...style,
          x: at(x),
          y,
          align: style.align === 'end' ? END : START,
          color: style.color ?? COLORS.ink,
        });
      const rule = (y: number, color = COLORS.line) =>
        doc
          .moveTo(MARGIN, y)
          .lineTo(W - MARGIN, y)
          .lineWidth(1)
          .stroke(color);

      // ----------------------------------------------------------- header
      text(content.appName, MARGIN, MARGIN, {
        size: 20,
        bold: true,
        color: COLORS.accent,
        maxWidth: 300,
      });
      let left = MARGIN + 30;
      for (const line of content.issuer.slice(0, 4)) {
        text(line, MARGIN, left, {
          size: 9.5,
          color: COLORS.muted,
          maxWidth: 300,
        });
        left += 13;
      }
      if (content.website) {
        text(content.website, MARGIN, left, {
          size: 9.5,
          color: COLORS.accent,
          maxWidth: 300,
        });
        left += 13;
      }

      text(t.receipt, W - MARGIN, MARGIN - 4, {
        size: 26,
        bold: true,
        align: 'end',
      });
      text(`${t.reference}: ${content.reference}`, W - MARGIN, MARGIN + 32, {
        size: 10.5,
        color: COLORS.muted,
        align: 'end',
      });
      let right = MARGIN + 50;
      if (content.refundedAt) {
        const stampWidth = 96;
        const x = rtl ? MARGIN : W - MARGIN - stampWidth;
        doc
          .roundedRect(x, right, stampWidth, 22, 4)
          .lineWidth(1.5)
          .stroke(COLORS.refund);
        drawText(doc, t.refunded, {
          x: x + stampWidth / 2,
          y: right + 2,
          size: 12,
          bold: true,
          color: COLORS.refund,
          align: 'center',
          direction: rtl ? 'rtl' : 'ltr',
        });
        right += 30;
      }

      let y = Math.max(left, right) + 14;
      rule(y);
      y += 16;

      // ------------------------------------------------ buyer and payment
      const half = W / 2 + 10;
      const columnWidth = W - MARGIN - half;
      text(t.billedTo, MARGIN, y, {
        size: 9,
        bold: true,
        color: COLORS.muted,
      });
      text(t.payment, half, y, { size: 9, bold: true, color: COLORS.muted });
      y += 16;
      const buyerLines = content.buyer
        ? [
            { value: content.buyer.name, bold: true, size: 12 },
            { value: content.buyer.email, bold: false, size: 10 },
          ]
        : [{ value: t.deletedAccount, bold: false, size: 11 }];
      const paymentLines = [
        `${t.paidOn}: ${date(content.paidAt)}`,
        `${t.method}: ${paymentMethodLabel(content.provider, content.locale)}`,
        ...(content.transactionId
          ? [`${t.transaction}: ${content.transactionId}`]
          : []),
        `${t.orderNumber}: ${content.orderNumber}`,
      ];
      buyerLines.forEach((line, i) =>
        text(line.value, MARGIN, y + i * 17, {
          size: line.size,
          bold: line.bold,
          maxWidth: half - MARGIN - 20,
        }),
      );
      paymentLines.forEach((line, i) =>
        text(line, half, y + i * 15, {
          size: 9.5,
          maxWidth: columnWidth,
        }),
      );
      y += Math.max(buyerLines.length * 17, paymentLines.length * 15) + 20;

      // ------------------------------------------------------------ items
      const COLUMNS = { item: MARGIN + 8, price: 390, discount: 470 };
      const itemWidth = COLUMNS.price - 70 - COLUMNS.item;
      const tableHeader = () => {
        doc.rect(MARGIN, y, W - 2 * MARGIN, ROW - 2).fill(COLORS.header);
        const style = { size: 9.5, bold: true, color: COLORS.muted };
        text(t.item, COLUMNS.item, y + 4, style);
        text(t.price, COLUMNS.price, y + 4, { ...style, align: 'end' });
        text(t.discount, COLUMNS.discount, y + 4, { ...style, align: 'end' });
        text(t.amount, W - MARGIN - 8, y + 4, { ...style, align: 'end' });
        y += ROW + 2;
      };
      tableHeader();

      for (const item of content.items) {
        if (y + ROW > H - FOOTER - 10) {
          doc.addPage();
          y = MARGIN;
          tableHeader();
        }
        const title = item.subscription
          ? `${t.subscription}: ${item.title}`
          : item.bundle
            ? `${item.title} (${t.bundle})`
            : item.title;
        text(title, COLUMNS.item, y, { size: 10.5, maxWidth: itemWidth });
        text(money(item.price), COLUMNS.price, y, {
          size: 10,
          align: 'end',
          color: COLORS.muted,
        });
        text(
          item.discount > 0 ? `-${money(item.discount)}` : '—',
          COLUMNS.discount,
          y,
          { size: 10, align: 'end', color: COLORS.muted },
        );
        text(money(item.finalPrice), W - MARGIN - 8, y, {
          size: 10.5,
          align: 'end',
        });
        y += ROW - 6;
        rule(y);
        y += 6;
      }

      // ----------------------------------------------------------- totals
      const totalsHeight = 90 + (content.refundedAt ? 40 : 0);
      if (y + totalsHeight > H - FOOTER) {
        doc.addPage();
        y = MARGIN;
      }
      y += 10;
      const labelX = 330;
      const valueX = W - MARGIN - 8;
      text(t.subtotal, labelX, y, { size: 10.5, color: COLORS.muted });
      text(money(content.subtotal), valueX, y, { size: 10.5, align: 'end' });
      y += 18;
      if (content.discount > 0) {
        const label = content.couponCode
          ? `${t.discount} (${content.couponCode})`
          : t.discount;
        text(label, labelX, y, { size: 10.5, color: COLORS.muted });
        text(`-${money(content.discount)}`, valueX, y, {
          size: 10.5,
          align: 'end',
        });
        y += 18;
      }
      doc
        .moveTo(at(labelX), y + 2)
        .lineTo(at(W - MARGIN), y + 2)
        .lineWidth(1)
        .stroke(COLORS.ink);
      y += 10;
      text(t.total, labelX, y, { size: 13, bold: true });
      text(money(content.total), valueX, y, {
        size: 13,
        bold: true,
        align: 'end',
      });
      y += 30;

      if (content.refundedAt) {
        text(
          t.refundedOn(date(content.refundedAt), money(content.total)),
          MARGIN,
          y,
          {
            size: 10.5,
            bold: true,
            color: COLORS.refund,
            maxWidth: W - 2 * MARGIN,
          },
        );
      }

      // ----------------------------------------- footer (on every page)
      const { start, count } = doc.bufferedPageRange();
      for (let i = start; i < start + count; i++) {
        doc.switchToPage(i);
        const top = H - FOOTER + 16;
        rule(top);
        text(t.thanks(content.appName), MARGIN, top + 10, {
          size: 10,
          color: COLORS.muted,
          maxWidth: W / 2,
        });
        text(
          `${t.generated} ${date(content.generatedAt)}`,
          W - MARGIN,
          top + 10,
          { size: 8.5, color: COLORS.muted, align: 'end' },
        );
        if (count > 1) {
          text(t.page(i - start + 1, count), W - MARGIN, top + 24, {
            size: 8.5,
            color: COLORS.muted,
            align: 'end',
          });
        }
      }
    },
  );
}
