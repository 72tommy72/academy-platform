
import { useI18n } from '../lib/i18n';
import { formatDateTime } from '../lib/format';

const MACHINE_DATE = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*(UTC|Z)?/g;

export function useReadableNotificationText() {
  const { locale } = useI18n();
  return (text: string) => {
    return text.replace(MACHINE_DATE, (match, year, month, day, hour, minute, second) => {
      const iso = `${year}-${month}-${day}T${hour}:${minute}:${second ?? '00'}Z`;
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return match;
      return formatDateTime(date.toISOString(), locale);
    });
  };
}

export function NotificationText({ text }: { text: string }) {
  const { locale } = useI18n();
  const readable = useReadableNotificationText();
  // A quote inside a quoted run becomes a double quote, so «outer» never swallows «inner».
  const value = readable(text).replace(/«([^«»]*)«([^»]*)»([^»]*)»/g, '«$1"$2"$3»');
  const parts = value.split(/(«[^»]*»|"[^"]*")/g).filter(Boolean);
  return (
    <span
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        columnGap: '0.15em',
        direction: locale === 'ar' ? 'rtl' : 'ltr',
      }}
    >
      {parts.map((part, index) => {
        const guillemets = part.startsWith('«') && part.endsWith('»');
        const straight = part.startsWith('"') && part.endsWith('"') && part.length > 2;
        if (guillemets || straight) {
          const open = guillemets ? '«' : '"';
          const close = guillemets ? '»' : '"';
          return (
            <span key={index} style={{ display: 'inline-flex', alignItems: 'baseline' }}>
              <span>{open}</span>
              <span dir="rtl">{part.slice(1, -1)}</span>
              <span>{close}</span>
            </span>
          );
        }
        return <span key={index}>{part.trim()}</span>;
      })}
    </span>
  );
}
