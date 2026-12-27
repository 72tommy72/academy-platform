import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, ChevronDown, Star, X } from 'lucide-react';
import { hueFrom, initials, num } from '../lib/format';
import { useI18n } from '../lib/i18n';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft' | 'dark';
type ButtonSize = 'sm' | 'md' | 'lg';

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-dark shadow-sm disabled:bg-brand/40 disabled:shadow-none',
  secondary: 'bg-white text-ink border border-surface-line hover:bg-surface disabled:text-ink-faint',
  ghost: 'text-ink-soft hover:bg-surface hover:text-ink disabled:text-ink-faint',
  danger: 'bg-danger text-white hover:bg-danger/90',
  soft: 'bg-brand-soft text-brand hover:bg-brand/15',
  dark: 'bg-ink text-white hover:bg-ink-soft',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-11 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-[15px] gap-2 rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  fullWidth,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
}) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex select-none items-center justify-center font-medium transition active:scale-[.99] disabled:cursor-not-allowed disabled:opacity-70',
        buttonVariants[variant],
        buttonSizes[size],
        fullWidth && 'w-full',
        className,
      )}
    >
      {loading ? <Spinner size={16} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex h-10 w-10 items-center justify-center rounded-full text-ink-soft transition hover:bg-surface hover:text-ink',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <span
      className="inline-block animate-spin rounded-full border-2 border-current/25 border-t-current"
      style={{ width: size, height: size }}
    />
  );
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  optional,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  htmlFor?: string;
  optional?: string;
}) {
  return (
    <div>
      {label ? (
        <label className="label" htmlFor={htmlFor}>
          {label}
          {optional ? <span className="ms-1 font-normal text-ink-faint">({optional})</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="mt-1.5 flex items-center gap-1 text-[12.5px] text-danger">
          <AlertCircle size={13} /> {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[12.5px] text-ink-mute">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return (
    <input
      spellCheck={false}
      autoCorrect="off"
      autoCapitalize="off"
      {...rest}
      className={cx('field', invalid && 'border-danger focus:border-danger focus:ring-danger/10', className)}
    />
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx('field bidi-plain min-h-24 resize-y', className)} />;
}

type SelectOption = { value: string; label: ReactNode; disabled?: boolean };

function readOptions(children: ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  const walk = (nodes: ReactNode) => {
    for (const node of Children.toArray(nodes)) {
      if (!isValidElement(node)) continue;
      const props = node.props as { value?: string | number; children?: ReactNode; disabled?: boolean };
      if (node.type === 'option') {
        out.push({ value: String(props.value ?? ''), label: props.children, disabled: props.disabled });
      } else if (props.children) {
        walk(props.children);
      }
    }
  };
  walk(children);
  return out;
}

/**
 * A listbox in the app's own type and colours. The browser's native dropdown
 * paints its own font, spacing and bidi base, which reads wrong inside an
 * Arabic interface, so the panel is ours.
 */
export function Select({ className, children, value, onChange, disabled, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; dropUp: boolean } | null>(null);
  const rtl = locale === 'ar';
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const options = useMemo(() => readOptions(children), [children]);
  const current = options.find((option) => option.value === String(value ?? '')) ?? options[0];

  const place = useCallback(() => {
    const el = button.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const height = Math.min(288, options.length * 34 + 10);
    const dropUp = window.innerHeight - box.bottom < height + 8;
    const width = Math.max(box.width, 180);
    setRect({
      top: dropUp ? Math.max(8, box.top - height - 4) : box.bottom + 4,
      left: rtl ? Math.max(8, box.right - width) : box.left,
      width,
      dropUp,
    });
  }, [options.length, rtl]);

  useEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (button.current?.contains(target) || panel.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  const pick = (option: SelectOption) => {
    if (option.disabled) return;
    setOpen(false);
    onChange?.({ target: { value: option.value } } as unknown as React.ChangeEvent<HTMLSelectElement>);
  };

  const label = (node: ReactNode) =>
    typeof node === 'string' ? (
      <span dir={locale === 'ar' ? 'rtl' : 'ltr'} className="bidi-value block truncate">
        {locale === 'ar' ? `\u200F${node}` : node}
      </span>
    ) : (
      node
    );

  return (
    <>
      <button
        {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}
        ref={button}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => {
          setOpen((was) => !was);
          setHighlight(Math.max(0, options.findIndex((option) => option.value === String(value ?? ''))));
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
              setOpen(true);
              return;
            }
            setHighlight((index) => {
              const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
              return Math.min(options.length - 1, Math.max(0, next));
            });
          }
          if (open && event.key === 'Enter') {
            event.preventDefault();
            const option = options[highlight];
            if (option) pick(option);
          }
        }}
        className={cx('field flex items-center justify-between gap-2 text-start', className)}
      >
        <span className="min-w-0 flex-1">{current ? label(current.label) : ''}</span>
        <ChevronDown size={16} className={cx('shrink-0 text-ink-faint transition', open && 'rotate-180')} />
      </button>

      {open && rect
        ? createPortal(
            <div
              ref={panel}
              role="listbox"
              style={{ position: 'fixed', top: rect.top, left: rect.left, width: rect.width }}
              className="z-[80] max-h-72 overflow-auto rounded-xl border border-surface-line bg-white p-1 shadow-pop"
            >
              {options.map((option, index) => {
                const selected = option.value === String(value ?? '');
                return (
                  <div
                    key={`${option.value}-${index}`}
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => pick(option)}
                    className={cx(
                      'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px]',
                      index === highlight ? 'bg-surface' : '',
                      option.disabled ? 'cursor-not-allowed opacity-50' : '',
                      selected ? 'font-medium text-ink' : 'text-ink-soft',
                    )}
                  >
                    <span className="min-w-0 flex-1">{label(option.label)}</span>
                    {selected ? <Check size={13} className="shrink-0 text-brand" /> : null}
                  </div>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-brand' : 'bg-surface-line')}
    >
      <span
        className={cx(
          'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all',
          checked ? 'start-[22px]' : 'start-0.5',
        )}
      />
    </button>
  );
}

export function Radio({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onChange}
      className={cx(
        'flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-start text-sm transition',
        checked ? 'border-brand bg-brand-soft/60 text-ink' : 'border-surface-line bg-white text-ink-soft hover:border-brand/40',
      )}
    >
      <span
        className={cx(
          'flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border-2',
          checked ? 'border-brand' : 'border-surface-line',
        )}
        style={{ width: 18, height: 18 }}
      >
        {checked ? <span className="h-2 w-2 rounded-full bg-brand" /> : null}
      </span>
      <span className="flex-1">{children}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Bits
// ---------------------------------------------------------------------------

type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral' | 'accent';

const tones: Record<Tone, string> = {
  brand: 'bg-brand-soft text-brand',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-surface text-ink-soft',
  accent: 'bg-accent-soft text-warning',
};

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[11.5px] font-semibold', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Chip({ children, onRemove, className }: { children: ReactNode; onRemove?: () => void; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-pill border border-surface-line bg-white px-3 py-1.5 text-[12.5px] text-ink-soft', className)}>
      {children}
      {onRemove ? (
        <button type="button" onClick={onRemove} className="text-ink-faint transition hover:text-danger" aria-label="remove">
          <X size={13} />
        </button>
      ) : null}
    </span>
  );
}

export function Avatar({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  const hue = hueFrom(name);
  if (src) {
    return <img src={src} alt={name} className="rounded-full object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(11, size * 0.36),
        background: `linear-gradient(135deg, hsl(${hue} 62% 52%), hsl(${(hue + 38) % 360} 64% 42%))`,
      }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function Stars({ value, count, size = 14 }: { value: number; count?: number; size?: number }) {
  const rounded = Math.round(value * 2) / 2;
  return (
    <span className="inline-flex items-center gap-1 text-[12.5px] text-ink-soft">
      <span className="inline-flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            size={size}
            className={i <= rounded ? 'fill-accent text-accent' : 'text-surface-line'}
            strokeWidth={1.5}
          />
        ))}
      </span>
      <span className="num font-semibold text-ink">{value.toFixed(1)}</span>
      {count !== undefined ? <span className="num text-ink-mute">({num(count)})</span> : null}
    </span>
  );
}

export function Progress({ value, className, tone = 'brand' }: { value: number; className?: string; tone?: 'brand' | 'success' }) {
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-pill bg-surface-line', className)}>
      <div
        className={cx('h-full rounded-pill transition-all', tone === 'brand' ? 'bg-brand' : 'bg-success')}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton animate-pulse', className)} />;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-card border border-dashed border-surface-line bg-white/60 px-6 py-12 text-center">
      {icon ? <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-ink-faint">{icon}</div> : null}
      <div>
        <p dir="auto" className="font-semibold text-ink">{title}</p>
        {body ? <p dir="auto" className="mt-1 max-w-sm text-sm text-ink-mute">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry, retryLabel }: { message?: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-danger/20 bg-danger-soft/40 px-6 py-10 text-center">
      <AlertCircle className="text-danger" />
      <p className="text-sm text-ink-soft">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cx('scroll-x', className)} role="tablist">
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cx(
              'shrink-0 whitespace-nowrap rounded-pill px-3.5 py-2 text-[13px] font-medium transition',
              active ? 'bg-ink text-white' : 'bg-white text-ink-soft ring-1 ring-inset ring-surface-line hover:text-ink',
            )}
          >
            {item.label}
            {item.count !== undefined ? <span className="num ms-1.5 opacity-70">{num(item.count)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div className="absolute inset-0" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          'relative w-full animate-fade-up rounded-t-panel bg-white p-5 shadow-pop sm:rounded-panel',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 dir="auto" className="text-lg">{title}</h2>
          <IconButton label="close" onClick={onClose} className="-me-2 -mt-1">
            <X size={18} />
          </IconButton>
        </div>
        {children}
        {footer ? <div className="mt-5 flex items-center justify-end gap-2">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/** Filters on phones are a bottom sheet; from `lg` they live in the page. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end bg-ink/40 backdrop-blur-[2px] lg:hidden">
      <div className="absolute inset-0" onClick={onClose} aria-hidden />
      <div className="relative flex max-h-[86vh] w-full animate-fade-up flex-col rounded-t-panel bg-white shadow-pop">
        <div className="flex items-center justify-between border-b border-surface-line px-5 py-4">
          <h2 dir="auto" className="text-base">{title}</h2>
          <IconButton label="close" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="border-t border-surface-line px-5 py-3">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Table + pagination
// ---------------------------------------------------------------------------

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx('w-full border-collapse text-start text-sm', className)}>{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th className={cx('whitespace-nowrap border-b border-surface-line px-4 py-3 text-start text-[12px] font-semibold uppercase tracking-wide text-ink-faint', className)}>
      {children}
    </th>
  );
}

export function Td({ children, className, dir }: { children?: ReactNode; className?: string; dir?: 'ltr' | 'rtl' | 'auto' }) {
  return (
    <td dir={dir} className={cx('border-b border-surface-line/70 px-4 py-3 align-middle text-ink-soft', className)}>
      {children}
    </td>
  );
}

export function Pagination({
  page,
  totalPages,
  onChange,
  labels,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  labels: { page: (page: number, pages: number) => string; previous: string; next: string };
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-4">
      <span className="num text-[12.5px] text-ink-mute">{labels.page(page, totalPages)}</span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          {labels.previous}
        </Button>
        <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
          {labels.next}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'danger' | 'neutral';
}

const ToastContext = createContext<{ toast: (message: string, tone?: ToastItem['tone']) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, tone: ToastItem['tone'] = 'neutral') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => setItems((prev) => prev.filter((item) => item.id !== id)), 3200);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        {items.map((item) => (
          <div
            key={item.id}
            className={cx(
              'pointer-events-auto flex items-center gap-2 rounded-pill px-4 py-2.5 text-[13px] font-medium shadow-pop animate-fade-up',
              item.tone === 'success' && 'bg-success text-white',
              item.tone === 'danger' && 'bg-danger text-white',
              item.tone === 'neutral' && 'bg-ink text-white',
            )}
          >
            {item.tone === 'success' ? <Check size={14} /> : null}
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx.toast;
}

/**
 * A value that can mix Arabic and Latin (course titles, names, emails): an RTL
 * base with a right-to-left mark in front, so the first word sits at the right
 * edge and a Latin run keeps its own order instead of flipping the paragraph.
 */
export function MixedValue({ text, className, title }: { text: string; className?: string; title?: string }) {
  const { locale } = useI18n();
  return (
    <span dir={locale === 'ar' ? 'rtl' : 'ltr'} className={cx('bidi-value', className)} title={title ?? text}>
      {locale === 'ar' ? `\u200F${text}` : text}
    </span>
  );
}

/**
 * User or CMS text that can mix Arabic and Latin. Each sentence is its own
 * direction run (`dir="auto"`), so a full stop stays with the sentence it
 * ends. When a paragraph switches script, the sentences go on separate lines:
 * side by side, the Arabic sentence's full stop lands right next to the Latin
 * one and reads as a stray ellipsis.
 */
export function BidiText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(?<=[.!?؟])\s+/).filter((part) => part.length > 0);
  const directionOf = (part: string) => {
    const match = part.match(/[\u0590-\u08FF]|[A-Za-z]/);
    if (!match) return null;
    return /[\u0590-\u08FF]/.test(match[0]) ? 'rtl' : 'ltr';
  };
  const directions = new Set(parts.map(directionOf).filter(Boolean));
  const mixed = directions.size > 1;
  // A mixed paragraph puts each script on its own line; both lines then align
  // to the block's own start edge (right in the Arabic UI), while each keeps
  // its own internal direction.
  const rtlPage = typeof document !== 'undefined' && document.documentElement.getAttribute('dir') === 'rtl';
  const blockClass = `block ${rtlPage ? 'text-right' : 'text-left'}`;
  return (
    <span className={className}>
      {parts.map((part, index) => (
        <span key={index} dir="auto" className={mixed ? blockClass : undefined}>
          {!mixed && index > 0 ? ' ' : ''}
          {part}
        </span>
      ))}
    </span>
  );
}
