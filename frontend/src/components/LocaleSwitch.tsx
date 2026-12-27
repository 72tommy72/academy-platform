import { useI18n } from '../lib/i18n';
import { cx } from './ui';

export function LocaleSwitch({ compact }: { compact?: boolean }) {
  const { locale, setLocale } = useI18n();
  return (
    <div className={cx('inline-flex items-center rounded-pill bg-surface p-0.5 text-[12px] font-semibold', compact && 'scale-95')}>
      {(['ar', 'en'] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLocale(code)}
          className={cx(
            'rounded-pill px-2.5 py-1 transition',
            locale === code ? 'bg-white text-ink shadow-sm' : 'text-ink-mute hover:text-ink',
          )}
          aria-pressed={locale === code}
        >
          {code === 'ar' ? 'العربية' : 'English'}
        </button>
      ))}
    </div>
  );
}
