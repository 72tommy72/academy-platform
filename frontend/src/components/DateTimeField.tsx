import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { cx } from './ui';
import { formatDate, formatDateTime } from '../lib/format';

/**
 * A date and time field that reads in the page's language and script.
 * The browser's own date input formats itself in the browser's language,
 * which left English text inside an Arabic form, so the picker is ours.
 */
export function DateTimeField({
  value,
  onChange,
  invalid,
  minuteStep = 15,
  dateOnly = false,
  placeholder,
}: {
  /** ISO string, or '' when nothing is chosen */
  value: string;
  onChange: (iso: string) => void;
  invalid?: boolean;
  minuteStep?: number;
  /** Hide the time row and emit a plain yyyy-mm-dd value. */
  dateOnly?: boolean;
  placeholder?: string;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const base = value ? new Date(value) : new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const box = useRef<HTMLDivElement>(null);
  const [dropUp, setDropUp] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const selected = value ? new Date(value) : null;
  const days = useMemo(() => {
    // Saturday starts the week here.
    const first = new Date(view);
    const offset = (first.getDay() + 1) % 7;
    const start = new Date(first);
    start.setDate(1 - offset);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }, [view]);

  const dayNames = useMemo(() => {
    const base = new Date(2024, 0, 6); // a Saturday
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(base);
      date.setDate(base.getDate() + index);
      return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short' }).format(date);
    });
  }, [locale]);

  const monthLabel = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    month: 'long',
    year: 'numeric',
  }).format(view);

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  const commit = (date: Date, hours?: number, minutes?: number) => {
    const next = new Date(date);
    next.setHours(hours ?? selected?.getHours() ?? 9, minutes ?? selected?.getMinutes() ?? 0, 0, 0);
    if (dateOnly) {
      const month = String(next.getMonth() + 1).padStart(2, '0');
      const day = String(next.getDate()).padStart(2, '0');
      onChange(`${next.getFullYear()}-${month}-${day}`);
      setOpen(false);
      return;
    }
    onChange(next.toISOString());
  };

  const hour = selected?.getHours() ?? 9;
  const minute = selected?.getMinutes() ?? 0;
  const meridiem: 'am' | 'pm' = hour < 12 ? 'am' : 'pm';
  const hour12 = ((hour + 11) % 12) + 1;
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, index) => index * minuteStep);

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => {
          if (!open && box.current) {
            const space = window.innerHeight - box.current.getBoundingClientRect().bottom;
            setDropUp(space < 360);
          }
          setOpen((current) => !current);
        }}
        className={cx(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 text-start text-[13px] transition',
          invalid ? 'border-danger/60' : 'border-surface-line hover:border-brand/40',
        )}
      >
        <span className={value ? 'text-ink' : 'text-ink-faint'}>
          {value ? (dateOnly ? formatDate(value, locale) : formatDateTime(value, locale)) : placeholder ?? t('instructor.live.pickDateTime')}
        </span>
        <CalendarDays size={15} className="shrink-0 text-ink-faint" />
      </button>

      {open ? (
        <div
          className={cx(
            'absolute z-30 w-[288px] rounded-xl border border-surface-line bg-white p-3 shadow-lg',
            dropUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
          )}
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              className="rounded-lg p-1 text-ink-faint hover:bg-surface hover:text-ink"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
              aria-label={t('instructor.live.prevMonth')}
            >
              <ChevronRight size={15} />
            </button>
            <p className="text-[12.5px] font-semibold text-ink">{monthLabel}</p>
            <button
              type="button"
              className="rounded-lg p-1 text-ink-faint hover:bg-surface hover:text-ink"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
              aria-label={t('instructor.live.nextMonth')}
            >
              <ChevronLeft size={15} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {dayNames.map((name, index) => (
              <span
                key={index}
                className="flex h-6 items-center justify-center text-[9.5px] font-medium leading-[1.7] text-ink-faint"
              >
                {name}
              </span>
            ))}
            {days.map((day) => {
              const outside = day.getMonth() !== view.getMonth();
              const isSelected = selected ? sameDay(day, selected) : false;
              const isToday = sameDay(day, new Date());
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => commit(day)}
                  className={cx(
                    'num h-7 rounded-lg text-[11.5px] transition',
                    isSelected
                      ? 'bg-brand font-semibold text-white'
                      : outside
                        ? 'text-ink-faint hover:bg-surface'
                        : isToday
                          ? 'font-semibold text-brand hover:bg-brand/10'
                          : 'text-ink hover:bg-surface',
                  )}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>

          {dateOnly ? (
            <div className="mt-2.5 flex items-center justify-end border-t border-surface-line pt-2.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg bg-brand px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-brand-dark"
              >
                {t('instructor.live.done')}
              </button>
            </div>
          ) : (
          <div className="mt-2.5 flex items-center gap-2 border-t border-surface-line pt-2.5">
            <Clock size={13} className="shrink-0 text-ink-faint" />
            <select
              className="num h-8 rounded-lg border border-surface-line bg-white px-1.5 text-[12px]"
              value={hour12}
              onChange={(event) => {
                const next = Number(event.target.value) % 12;
                commit(selected ?? new Date(), meridiem === 'am' ? next : next + 12, minute);
              }}
              aria-label={t('instructor.live.hour')}
            >
              {Array.from({ length: 12 }, (_, index) => index + 1).map((value_) => (
                <option key={value_} value={value_}>
                  {String(value_).padStart(2, '0')}
                </option>
              ))}
            </select>
            <span className="text-ink-faint">:</span>
            <select
              className="num h-8 rounded-lg border border-surface-line bg-white px-1.5 text-[12px]"
              value={minute}
              onChange={(event) => commit(selected ?? new Date(), hour, Number(event.target.value))}
              aria-label={t('instructor.live.minute')}
            >
              {minutes.map((value_) => (
                <option key={value_} value={value_}>
                  {String(value_).padStart(2, '0')}
                </option>
              ))}
            </select>
            <div className="flex overflow-hidden rounded-lg border border-surface-line">
              {(['am', 'pm'] as const).map((part) => (
                <button
                  key={part}
                  type="button"
                  onClick={() => commit(selected ?? new Date(), part === 'am' ? hour % 12 : (hour % 12) + 12, minute)}
                  className={cx(
                    'px-1.5 py-1 text-[11px] font-medium transition',
                    meridiem === part ? 'bg-brand text-white' : 'bg-white text-ink-soft hover:bg-surface',
                  )}
                >
                  {part === 'am' ? t('instructor.live.am') : t('instructor.live.pm')}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="ms-auto rounded-lg bg-brand px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-brand-dark"
            >
              {t('instructor.live.done')}
            </button>
          </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
