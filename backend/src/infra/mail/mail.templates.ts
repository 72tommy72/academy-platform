import { Locale } from '../../common/i18n/locale';
import { translate } from '../../common/i18n/translator';

/** What every template returns: the subject and the HTML body, in one language. */
export interface MailContent {
  subject: string;
  html: string;
}

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const e = escapeHtml;

// -----------------------------------------------------------------------------
// Layout
// -----------------------------------------------------------------------------

const FOOTERS = {
  en: {
    ignore: "If you didn't request this, you can safely ignore this email.",
    account:
      'You are receiving this email because of activity on your account.',
  },
  ar: {
    ignore: 'إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.',
    account: 'تصلك هذه الرسالة بسبب نشاط على حسابك.',
  },
} as const;

/** Minimal, inline-styled layout (email clients ignore <style> blocks and flexbox). */
const layout = (
  locale: Locale,
  appName: string,
  title: string,
  body: string,
  footer: keyof (typeof FOOTERS)['en'] = 'ignore',
) => {
  const rtl = locale === 'ar';
  return `<!DOCTYPE html>
<html lang="${locale}" dir="${rtl ? 'rtl' : 'ltr'}">
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:${rtl ? 'Tahoma,Segoe UI,Arial' : 'Segoe UI,Tahoma,Arial'},sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="${rtl ? 'rtl' : 'ltr'}">
      <tr><td align="center">
        <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;padding:32px;text-align:${rtl ? 'right' : 'left'};">
          <tr><td style="font-size:14px;color:#6b7280;padding-bottom:8px;">${e(appName)}</td></tr>
          <tr><td style="font-size:22px;font-weight:600;padding-bottom:16px;">${e(title)}</td></tr>
          <tr><td style="font-size:15px;line-height:1.7;">${body}</td></tr>
          <tr><td style="font-size:12px;color:#9ca3af;padding-top:24px;">${e(FOOTERS[locale][footer])}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
};

const button = (href: string, label: string) =>
  `<p style="padding:16px 0;">
     <a href="${e(href)}" style="background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block;">${e(label)}</a>
   </p>`;

const greeting = (locale: Locale, userName: string) =>
  locale === 'ar'
    ? `<p>مرحبًا ${e(userName)}،</p>`
    : `<p>Hi ${e(userName)},</p>`;

const note = (html: string) =>
  `<p style="font-size:13px;color:#6b7280;">${html}</p>`;

const quote = (text: string, locale: Locale, color = '#f59e0b') =>
  `<blockquote style="margin:12px 0;padding:12px 16px;background:#f9fafb;border-${locale === 'ar' ? 'right' : 'left'}:4px solid ${color};">${e(text)}</blockquote>`;

/** Western digits in both languages: amounts and dates stay unambiguous. */
export const formatMoney = (amount: number, currency: string) =>
  `${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;

/**
 * Date and time in the reader's language (Western digits), with the time zone
 * named in that language.
 *
 * The zone used to be the raw IANA id appended as text ("Africa/Cairo"), which
 * put an English value in the middle of an Arabic receipt.
 */
export const formatDate = (date: Date, locale: Locale, timeZone = 'UTC') =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    // dateStyle/timeStyle cannot be combined with timeZoneName, so the fields
    // are spelled out: same shape, plus the zone in the reader's language.
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(date);

// -----------------------------------------------------------------------------
// Account
// -----------------------------------------------------------------------------

export const verifyEmailTemplate = (
  appName: string,
  userName: string,
  link: string,
  locale: Locale = 'en',
): MailContent => {
  const t =
    locale === 'ar'
      ? {
          title: 'تأكيد بريدك الإلكتروني',
          body: 'شكرًا لتسجيلك. يرجى تأكيد بريدك الإلكتروني لتفعيل حسابك.',
          button: 'تأكيد البريد',
          expires: 'ينتهي هذا الرابط خلال 24 ساعة.',
        }
      : {
          title: 'Confirm your email',
          body: 'Thanks for signing up. Please confirm your email address to activate your account.',
          button: 'Verify email',
          expires: 'This link expires in 24 hours.',
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${button(link, t.button)}
     ${note(t.expires)}`,
    ),
  };
};

export const resetPasswordTemplate = (
  appName: string,
  userName: string,
  code: string,
  locale: Locale = 'en',
): MailContent => {
  const t =
    locale === 'ar'
      ? {
          subject: 'رمز إعادة تعيين كلمة المرور',
          title: 'إعادة تعيين كلمة المرور',
          body: 'استخدم هذا الرمز لإعادة تعيين كلمة المرور:',
          expires: 'ينتهي الرمز خلال 10 دقائق.',
        }
      : {
          subject: 'Your password reset code',
          title: 'Reset your password',
          body: 'Use this code to reset your password:',
          expires: 'The code expires in 10 minutes.',
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     <p dir="ltr" style="font-size:28px;letter-spacing:6px;font-weight:700;padding:12px 0;">${e(code)}</p>
     ${note(t.expires)}`,
    ),
  };
};

export const twoFactorChangedTemplate = (
  appName: string,
  userName: string,
  enabled: boolean,
  locale: Locale = 'en',
): MailContent => {
  const t =
    locale === 'ar'
      ? enabled
        ? {
            title: 'تم تفعيل التحقق بخطوتين',
            body: 'أصبح تسجيل الدخول إلى حسابك يتطلب رمزًا من تطبيق المصادقة. احتفظ برموز الاسترداد في مكان آمن.',
          }
        : {
            title: 'تم إيقاف التحقق بخطوتين',
            body: 'لم يعد تسجيل الدخول إلى حسابك يتطلب رمزًا من تطبيق المصادقة.',
          }
      : enabled
        ? {
            title: 'Two-factor authentication is on',
            body: 'Signing in to your account now requires a code from your authenticator app. Keep your recovery codes somewhere safe.',
          }
        : {
            title: 'Two-factor authentication is off',
            body: 'Signing in to your account no longer requires a code from your authenticator app.',
          };
  const warning =
    locale === 'ar'
      ? '<strong>لست أنت؟</strong> غيّر كلمة المرور فورًا وتواصل مع الدعم.'
      : "<strong>Wasn't you?</strong> Change your password right away and contact support.";
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     <p>${warning}</p>`,
      'account',
    ),
  };
};

/** A code sent to the new address before the account's email changes. */
export const emailChangeCodeTemplate = (
  appName: string,
  userName: string,
  code: string,
  locale: Locale = 'en',
): MailContent => {
  const t =
    locale === 'ar'
      ? {
          subject: 'رمز تأكيد بريدك الإلكتروني الجديد',
          title: 'تأكيد البريد الإلكتروني الجديد',
          body: 'طلبت استخدام هذا البريد لحسابك. أدخل هذا الرمز في التطبيق لتأكيد التغيير:',
          expires: 'ينتهي الرمز خلال 15 دقيقة.',
        }
      : {
          subject: 'Confirm your new email address',
          title: 'Confirm your new email',
          body: 'You asked to use this address for your account. Enter this code in the app to confirm the change:',
          expires: 'The code expires in 15 minutes.',
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     <p dir="ltr" style="font-size:28px;letter-spacing:6px;font-weight:700;padding:12px 0;">${e(code)}</p>
     ${note(t.expires)}`,
    ),
  };
};

/** Hides most of an address: "mona@example.com" -> "m***@example.com". */
export const maskEmail = (email: string) => {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 1)}***@${domain ?? ''}`;
};

/**
 * The account's email changed. Sent to the old address (a warning), and when
 * an admin made the change, to the new one too.
 */
export const emailChangedTemplate = (
  appName: string,
  userName: string,
  change: { newEmail: string; byAdmin: boolean; toNewAddress: boolean },
  locale: Locale = 'en',
): MailContent => {
  const address = `<strong dir="ltr">${e(change.toNewAddress ? change.newEmail : maskEmail(change.newEmail))}</strong>`;
  const t =
    locale === 'ar'
      ? {
          title: 'تم تغيير البريد الإلكتروني لحسابك',
          body: change.byAdmin
            ? `غيّر أحد مسؤولي المنصة البريد الإلكتروني لحسابك إلى ${address} بناءً على طلبك.`
            : `أصبح البريد الإلكتروني لحسابك ${address}. من الآن ستصلك رسائلنا عليه وتستخدمه لتسجيل الدخول.`,
          next: change.toNewAddress
            ? 'سجّل الدخول بهذا البريد. إذا لم تعد تعرف كلمة المرور، استخدم «نسيت كلمة المرور».'
            : '<strong>لست أنت؟</strong> تواصل مع الدعم فورًا، فقد يكون شخص آخر يستخدم حسابك.',
        }
      : {
          title: "Your account's email was changed",
          body: change.byAdmin
            ? `An administrator changed your account's email to ${address} at your request.`
            : `Your account's email is now ${address}. Our emails go there from now on, and you log in with it.`,
          next: change.toNewAddress
            ? 'Log in with this address. If you no longer know your password, use "Forgot password".'
            : "<strong>Wasn't you?</strong> Contact support right away: someone may have access to your account.",
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     <p>${t.next}</p>`,
      'account',
    ),
  };
};

// -----------------------------------------------------------------------------
// Purchases
// -----------------------------------------------------------------------------

export interface ReceiptOrder {
  /** Short, human friendly order reference */
  reference: string;
  date: Date;
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  couponCode: string | null;
  /** Payment provider key (paymob, stripe...) */
  provider?: string;
  /** English label of the payment method */
  paymentMethod: string;
  /** Bought as a gift (the buyer gets no access) */
  gift?: boolean;
  items: { title: string; price: number; finalPrice: number }[];
}

const PAYMENT_METHODS: Record<Locale, Record<string, string>> = {
  en: {
    paymob: 'Card / wallet (Paymob)',
    stripe: 'Card (Stripe)',
    fake: 'Test payment',
    free: 'Coupon (no payment)',
  },
  ar: {
    paymob: 'بطاقة / محفظة (Paymob)',
    stripe: 'بطاقة (Stripe)',
    fake: 'دفع تجريبي',
    free: 'كوبون (بدون دفع)',
  },
};

/** How an order was paid, for people (emails, PDF receipts). */
export const paymentMethodLabel = (provider: string, locale: Locale) =>
  PAYMENT_METHODS[locale][provider] ?? provider;

const paymentMethod = (order: ReceiptOrder, locale: Locale) =>
  locale === 'ar' && order.provider
    ? paymentMethodLabel(order.provider, locale)
    : order.paymentMethod;

const row = (label: string, value: string, strong = false, locale: Locale) =>
  `<tr>
     <td style="padding:6px 0;${strong ? 'font-weight:700;' : ''}">${label}</td>
     <td align="${locale === 'ar' ? 'left' : 'right'}" dir="ltr" style="padding:6px 0;${strong ? 'font-weight:700;' : ''}">${value}</td>
   </tr>`;

const orderTable = (order: ReceiptOrder, locale: Locale) => {
  const t =
    locale === 'ar'
      ? { subtotal: 'المجموع الفرعي', discount: 'الخصم', total: 'الإجمالي' }
      : { subtotal: 'Subtotal', discount: 'Discount', total: 'Total' };
  const items = order.items
    .map((item) =>
      row(
        e(item.title),
        item.finalPrice < item.price
          ? `<span style="color:#9ca3af;text-decoration:line-through;">${formatMoney(item.price, order.currency)}</span> ${formatMoney(item.finalPrice, order.currency)}`
          : formatMoney(item.finalPrice, order.currency),
        false,
        locale,
      ),
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;margin:12px 0;font-size:14px;">
      ${items}
      ${row(t.subtotal, formatMoney(order.subtotal, order.currency), false, locale)}
      ${
        order.discount > 0
          ? row(
              `${t.discount}${order.couponCode ? ` (${e(order.couponCode)})` : ''}`,
              `-${formatMoney(order.discount, order.currency)}`,
              false,
              locale,
            )
          : ''
      }
      ${row(t.total, formatMoney(order.total, order.currency), true, locale)}
    </table>`;
};

export const orderReceiptTemplate = (
  appName: string,
  userName: string,
  order: ReceiptOrder,
  locale: Locale = 'en',
): MailContent => {
  const ref = e(order.reference);
  const meta = `${ref} · ${e(formatDate(order.date, locale))} · ${e(paymentMethod(order, locale))}`;
  const t =
    locale === 'ar'
      ? {
          subject: `إيصالك — الطلب ${order.reference}`,
          title: 'شكرًا لشرائك',
          body: order.gift
            ? 'تم استلام الدفع وأُرسلت هديتك إلى صاحبها بالبريد الإلكتروني.'
            : 'تم استلام الدفع ودوراتك جاهزة في مكتبتك.',
          meta: `الطلب ${meta}`,
        }
      : {
          subject: `Your receipt — order ${order.reference}`,
          title: 'Thanks for your purchase',
          body: order.gift
            ? 'Your payment was received and your gift was emailed to its recipient.'
            : 'Your payment was received and your courses are ready in your library.',
          meta: `Order ${meta}`,
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${orderTable(order, locale)}
     ${note(t.meta)}`,
      'account',
    ),
  };
};

export const orderRefundedTemplate = (
  appName: string,
  userName: string,
  order: ReceiptOrder,
  locale: Locale = 'en',
): MailContent => {
  const ref = e(order.reference);
  const amount = `<strong dir="ltr">${formatMoney(order.total, order.currency)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          subject: `استرداد الطلب ${order.reference}`,
          title: 'تم استرداد طلبك',
          body: `تم استرداد الطلب ${ref}: ${amount}. تمت إزالة الوصول إلى دوراته.`,
          delay: 'قد يستغرق ظهور المبلغ بضعة أيام عمل حسب البنك أو المحفظة.',
        }
      : {
          subject: `Refund for order ${order.reference}`,
          title: 'Your order was refunded',
          body: `Order ${ref} was refunded: ${amount}. Access to its courses has been removed.`,
          delay:
            'Depending on your bank or wallet, the money can take a few business days to appear.',
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${note(t.delay)}`,
      'account',
    ),
  };
};

// -----------------------------------------------------------------------------
// Learning & teaching
// -----------------------------------------------------------------------------

export interface GiftMail {
  recipientName: string | null;
  buyerName: string | null;
  courseTitles: string[];
  message: string | null;
  code: string;
  link: string;
}

export const giftTemplate = (
  appName: string,
  gift: GiftMail,
  locale: Locale = 'en',
): MailContent => {
  const from = gift.buyerName ? e(gift.buyerName) : null;
  const courses = gift.courseTitles
    .map((title) => `<li><strong>${e(title)}</strong></li>`)
    .join('');
  const t =
    locale === 'ar'
      ? {
          subject: from
            ? `${gift.buyerName} أهداك دورة على ${appName}`
            : `لديك هدية على ${appName}`,
          title: 'لديك هدية 🎁',
          hi: gift.recipientName
            ? `<p>مرحبًا ${e(gift.recipientName)}،</p>`
            : '<p>مرحبًا،</p>',
          body: from ? `أهداك <strong>${from}</strong>:` : 'وصلتك هدية:',
          button: 'استلم هديتك',
          code: 'أو أدخل هذا الرمز في التطبيق:',
          note: 'سجّل الدخول أو أنشئ حسابًا بأي بريد إلكتروني لاستلامها.',
        }
      : {
          subject: from
            ? `${gift.buyerName} sent you a course on ${appName}`
            : `You have a gift on ${appName}`,
          title: 'You have a gift 🎁',
          hi: gift.recipientName
            ? `<p>Hi ${e(gift.recipientName)},</p>`
            : '<p>Hi,</p>',
          body: from ? `<strong>${from}</strong> gave you:` : 'You received:',
          button: 'Get your gift',
          code: 'Or enter this code in the app:',
          note: 'Log in, or sign up with any email address, to redeem it.',
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${t.hi}
     <p>${t.body}</p>
     <ul>${courses}</ul>
     ${gift.message ? quote(gift.message, locale, '#4f46e5') : ''}
     ${button(gift.link, t.button)}
     <p>${t.code}</p>
     <p dir="ltr" style="font-size:22px;letter-spacing:3px;font-weight:700;">${e(gift.code)}</p>
     ${note(t.note)}`,
    ),
  };
};

export const refundRequestDeclinedTemplate = (
  appName: string,
  userName: string,
  reference: string,
  note: string,
  locale: Locale = 'en',
): MailContent => {
  const order = `<strong dir="ltr">#${e(reference)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          title: 'تم رفض طلب الاسترداد',
          body: `راجعنا طلبك لاسترداد مبلغ الطلب ${order} ولم نتمكن من قبوله للسبب التالي:`,
          next: 'ما زال بإمكانك الوصول إلى دوراتك. إذا كانت لديك أسئلة، رد على هذه الرسالة.',
        }
      : {
          title: 'Your refund request was declined',
          body: `We reviewed your request for a refund of order ${order} and could not accept it, for this reason:`,
          next: 'You keep access to your courses. If you have questions, reply to this email.',
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${quote(note, locale, '#ef4444')}
     <p>${t.next}</p>`,
      'account',
    ),
  };
};

export const certificateReadyTemplate = (
  appName: string,
  userName: string,
  courseTitle: string,
  code: string,
  links: { pdf: string },
  locale: Locale = 'en',
): MailContent => {
  const title = `<strong>${e(courseTitle)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          subject: `شهادتك لدورة «${courseTitle}»`,
          title: 'شهادتك جاهزة 🎉',
          body: `تهانينا على إكمال ${title}!`,
          button: 'تحميل الشهادة',
          id: `رقم الشهادة: <span dir="ltr">${e(code)}</span> — يمكن لأي شخص التحقق منها بهذا الرقم.`,
        }
      : {
          subject: `Your certificate for "${courseTitle}"`,
          title: 'Your certificate is ready 🎉',
          body: `Congratulations on completing ${title}!`,
          button: 'Download certificate',
          id: `Certificate ID: ${e(code)} — anyone can verify it with this ID.`,
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${button(links.pdf, t.button)}
     ${note(t.id)}`,
      'account',
    ),
  };
};

export const courseApprovedTemplate = (
  appName: string,
  userName: string,
  courseTitle: string,
  locale: Locale = 'en',
): MailContent => {
  const title = `<strong>${e(courseTitle)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          subject: `«${courseTitle}» منشورة الآن`,
          title: 'دورتك منشورة الآن',
          body: `تم اعتماد ${title} وأصبحت منشورة في الكتالوج.`,
        }
      : {
          subject: `"${courseTitle}" is live`,
          title: 'Your course is live',
          body: `${title} was approved and is now published in the catalog.`,
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>`,
      'account',
    ),
  };
};

export const courseRejectedTemplate = (
  appName: string,
  userName: string,
  courseTitle: string,
  reason: string,
  locale: Locale = 'en',
): MailContent => {
  const title = `<strong>${e(courseTitle)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          subject: `«${courseTitle}» تحتاج إلى تعديلات`,
          title: 'دورتك تحتاج إلى تعديلات',
          body: `لم يتم اعتماد ${title} بعد. ملاحظات فريق المراجعة:`,
          next: 'عدّل الدورة وأرسلها للمراجعة مرة أخرى.',
        }
      : {
          subject: `"${courseTitle}" needs changes`,
          title: 'Your course needs changes',
          body: `${title} was not approved yet. Feedback from the review team:`,
          next: 'Update the course and submit it for review again.',
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${quote(reason, locale)}
     <p>${t.next}</p>`,
      'account',
    ),
  };
};

// -----------------------------------------------------------------------------
// Payouts & account
// -----------------------------------------------------------------------------

export const payoutPaidTemplate = (
  appName: string,
  userName: string,
  amount: string,
  reference: string,
  locale: Locale = 'en',
): MailContent => {
  const strong = `<strong dir="ltr">${e(amount)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          subject: `تم تحويل ${amount}`,
          title: 'تم تحويل أرباحك',
          body: `أرسلنا إليك ${strong}.`,
          ref: `مرجع التحويل: <span dir="ltr">${e(reference)}</span>. قد يستغرق وصوله بضعة أيام عمل حسب البنك أو المحفظة.`,
        }
      : {
          subject: `Payout sent: ${amount}`,
          title: 'Your payout is on its way',
          body: `We sent you ${strong}.`,
          ref: `Transfer reference: ${e(reference)}. Depending on your bank or wallet it can take a few business days to arrive.`,
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${note(t.ref)}`,
      'account',
    ),
  };
};

export const payoutRejectedTemplate = (
  appName: string,
  userName: string,
  amount: string,
  reason: string,
  locale: Locale = 'en',
): MailContent => {
  const strong = `<strong dir="ltr">${e(amount)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          title: 'لم يتم تنفيذ طلب السحب',
          body: `لم يتم تنفيذ طلب سحب ${strong}:`,
          next: 'عاد المبلغ إلى رصيدك المتاح. عالج المشكلة واطلبه مرة أخرى.',
        }
      : {
          title: 'Your payout request was not processed',
          body: `Your payout request of ${strong} was not processed:`,
          next: 'The amount is back in your available balance. Fix the issue and request it again.',
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${quote(translate(reason, locale), locale)}
     <p>${t.next}</p>`,
      'account',
    ),
  };
};

const PAYOUT_METHODS: Record<Locale, Record<string, string>> = {
  en: {
    bank_transfer: 'bank transfer',
    instapay: 'InstaPay',
    mobile_wallet: 'mobile wallet',
  },
  ar: {
    bank_transfer: 'تحويل بنكي',
    instapay: 'إنستاباي',
    mobile_wallet: 'محفظة إلكترونية',
  },
};

export const payoutAccountChangedTemplate = (
  appName: string,
  userName: string,
  method: string,
  maskedAccount: string,
  locale: Locale = 'en',
): MailContent => {
  const how = `<strong>${e(PAYOUT_METHODS[locale][method] ?? method)}</strong>`;
  const where = `<strong dir="ltr">${e(maskedAccount)}</strong>`;
  const t =
    locale === 'ar'
      ? {
          title: 'تم تغيير بيانات تحويل أرباحك',
          body: `ستُرسل أرباحك من الآن عبر ${how} إلى ${where}.`,
          warning:
            '<strong>لست أنت؟</strong> غيّر كلمة المرور فورًا وتواصل مع الدعم، فقد يكون شخص آخر يستخدم حسابك.',
        }
      : {
          title: 'Your payout details were changed',
          body: `Your payouts will now be sent by ${how} to ${where}.`,
          warning:
            "<strong>Wasn't you?</strong> Change your password right away and contact support: someone may have access to your account.",
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     <p>${t.warning}</p>`,
      'account',
    ),
  };
};

export const accountSuspendedTemplate = (
  appName: string,
  userName: string,
  reason: string,
  locale: Locale = 'en',
): MailContent => {
  const t =
    locale === 'ar'
      ? {
          title: 'تم إيقاف حسابك',
          body: 'تم إيقاف حسابك للسبب التالي:',
          next: 'إذا كنت ترى أن هذا خطأ، رد على هذه الرسالة.',
        }
      : {
          title: 'Your account was suspended',
          body: 'Your account was suspended for the following reason:',
          next: 'If you think this is a mistake, reply to this email.',
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${quote(translate(reason, locale), locale, '#ef4444')}
     <p>${t.next}</p>`,
      'account',
    ),
  };
};

// -----------------------------------------------------------------------------
// Subscriptions
// -----------------------------------------------------------------------------

export const subscriptionEndingTemplate = (
  appName: string,
  userName: string,
  endsAt: Date,
  renewLink: string,
  locale: Locale = 'en',
): MailContent => {
  const date = `<strong dir="ltr">${e(formatDate(endsAt, locale))}</strong>`;
  const t =
    locale === 'ar'
      ? {
          title: 'اشتراكك ينتهي قريبًا',
          body: `ينتهي اشتراكك في ${date}. جدّده لتحتفظ بالوصول إلى دورات الاشتراك وتقدّمك فيها.`,
          button: 'تجديد الاشتراك',
        }
      : {
          title: 'Your subscription ends soon',
          body: `Your subscription ends on ${date}. Renew it to keep access to your subscription courses and your progress in them.`,
          button: 'Renew my subscription',
        };
  return {
    subject: t.title,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${button(renewLink, t.button)}`,
      'account',
    ),
  };
};

// -----------------------------------------------------------------------------
// Live sessions
// -----------------------------------------------------------------------------

export interface LiveSessionMail {
  title: string;
  courseTitle: string;
  startsAt: Date;
  durationMinutes: number;
  link: string;
}

export const liveSessionStartingTemplate = (
  appName: string,
  userName: string,
  session: LiveSessionMail,
  locale: Locale = 'en',
): MailContent => {
  const title = `<strong>${e(session.title)}</strong>`;
  const course = `<strong>${e(session.courseTitle)}</strong>`;
  const time = `<strong dir="ltr">${e(formatDate(session.startsAt, locale))}</strong>`;
  const t =
    locale === 'ar'
      ? {
          subject: `الجلسة المباشرة «${session.title}» تبدأ قريبًا`,
          title: 'جلستك المباشرة تبدأ قريبًا',
          body: `تبدأ الجلسة المباشرة ${title} في دورة ${course} في ${time} وتستمر ${session.durationMinutes} دقيقة.`,
          hint: 'يمكنك الانضمام من صفحة الدورة قبل البداية بـ 15 دقيقة.',
          button: 'فتح الجلسة',
        }
      : {
          subject: `Live session "${session.title}" starts soon`,
          title: 'Your live session starts soon',
          body: `The live session ${title} of ${course} starts at ${time} and lasts ${session.durationMinutes} minutes.`,
          hint: 'You can join from the course page up to 15 minutes before the start.',
          button: 'Open the session',
        };
  return {
    subject: t.subject,
    html: layout(
      locale,
      appName,
      t.title,
      `${greeting(locale, userName)}
     <p>${t.body}</p>
     ${button(session.link, t.button)}
     ${note(t.hint)}`,
      'account',
    ),
  };
};
