import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, GraduationCap, Github, MailCheck, ShieldCheck } from 'lucide-react';
import { ApiError, type Locale, type Role, type User } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Field, Input, Select, cx } from '../components/ui';
import { LocaleSwitch } from '../components/LocaleSwitch';

function AuthShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="min-h-dvh bg-surface">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 py-6">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 text-brand">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
              <GraduationCap size={19} />
            </span>
            <span className="text-[16px] font-bold text-ink">{t('app.name')}</span>
          </Link>
          <LocaleSwitch />
        </div>
        <div className="flex flex-1 flex-col justify-center py-8">{children}</div>
      </div>
    </div>
  );
}

function OAuthRow() {
  const { t } = useI18n();
  const [note, setNote] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 text-[12px] text-ink-faint">
        <span className="h-px flex-1 bg-surface-line" />
        {t('auth.or')}
        <span className="h-px flex-1 bg-surface-line" />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[
          { label: t('auth.google'), icon: <GoogleMark /> },
          { label: t('auth.github'), icon: <Github size={16} /> },
        ].map((item) => (
          <Button key={item.label} variant="secondary" size="md" onClick={() => setNote(true)} className="justify-center">
            {item.icon}
            <span className="text-[13px]">{item.label}</span>
          </Button>
        ))}
      </div>
      {note ? (
        <p className="text-center text-[11.5px] text-ink-mute">
          Social sign-in needs Google and GitHub client credentials on the API. Email and password work now.
        </p>
      ) : null}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.4 5.4 2.5 13.2l7.8 6.1C12.2 13.2 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-2.8-.4-4.1H24v8.4h12.5c-.3 2.1-1.7 5.2-4.9 7.3l7.6 5.9c4.5-4.2 6.9-10.3 6.9-17.5z" />
      <path fill="#FBBC05" d="M10.3 28.7A14.6 14.6 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.5 10.8l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2 1.4-4.8 2.4-8.3 2.4-6.4 0-11.8-3.7-13.7-9.1l-7.8 6.1C6.4 42.6 14.6 48 24 48z" />
    </svg>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  const { signIn, completeTwoFactor } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set when the account has two-factor on: the session waits for a code */
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const land = (me: User) => {
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from ?? (me.role === 'admin' ? '/admin' : me.role === 'instructor' ? '/instructor' : '/'), { replace: true });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await signIn(email.trim(), password);
      if ('challengeToken' in result) {
        setChallenge(result.challengeToken);
        return;
      }
      land(result);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('auth.login.error') : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challenge) return;
    setError(null);
    setBusy(true);
    try {
      land(await completeTwoFactor(challenge, code));
    } catch (err) {
      setError(err instanceof ApiError && (err.status === 401 || err.status === 400) ? t('auth.twoFactor.error') : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return (
      <AuthShell>
        <div className="card p-6">
          <h1 className="text-[22px]">{t('auth.twoFactor.title')}</h1>
          <p className="mt-1 text-[13.5px] text-ink-mute">{t('auth.twoFactor.subtitle')}</p>

          {error ? (
            <div className="mt-4 flex items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-3 text-[13px] text-danger" role="alert">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              {error}
            </div>
          ) : null}

          <form className="mt-5 space-y-4" onSubmit={submitCode}>
            <Field label={t('auth.twoFactor.code')} htmlFor="twofactor-code" hint={t('auth.twoFactor.hint')}>
              <Input
                id="twofactor-code"
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="123456"
                required
              />
            </Field>
            <Button type="submit" size="lg" fullWidth loading={busy}>
              {t('auth.twoFactor.cta')}
            </Button>
          </form>

          <button
            type="button"
            onClick={() => {
              setChallenge(null);
              setCode('');
              setError(null);
            }}
            className="mt-4 w-full text-center text-[12.5px] font-medium text-brand hover:underline"
          >
            {t('auth.twoFactor.back')}
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="card p-6">
        <h1 className="text-[22px]">{t('auth.login.title')}</h1>
        <p className="mt-1 text-[13.5px] text-ink-mute">{t('auth.login.subtitle')}</p>

        {error ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-3 text-[13px] text-danger" role="alert">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            {error}
          </div>
        ) : null}

        <form className="mt-5 space-y-4" onSubmit={submit}>
          <Field label={t('auth.email')} htmlFor="email">
            <Input id="email" type="email" autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
          </Field>
          <Field label={t('auth.password')} htmlFor="password">
            <div className="relative">
              <Input
                id="password"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="pe-11"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-ink-faint transition hover:text-ink"
                aria-label={show ? 'hide password' : 'show password'}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>

          <div className="flex justify-end">
            <Link to="/forgot-password" className="text-[12.5px] font-medium text-brand hover:underline">
              {t('auth.forgot')}
            </Link>
          </div>

          <Button type="submit" size="lg" fullWidth loading={busy}>
            {t('auth.login.cta')}
          </Button>
        </form>

        <div className="mt-5">
          <OAuthRow />
        </div>

        <p className="mt-6 text-center text-[13px] text-ink-mute">
          {t('auth.noAccount')}{' '}
          <Link to="/signup" className="font-semibold text-brand hover:underline">
            {t('nav.signUp')}
          </Link>
        </p>
      </div>
      <QuickDemo
        busy={busy}
        onPick={async (demoEmail) => {
          setError(null);
          setBusy(true);
          try {
            const result = await signIn(demoEmail, DEMO_PASSWORD);
            if ('challengeToken' in result) {
              setChallenge(result.challengeToken);
              return;
            }
            land(result);
          } catch {
            setError(t('error.generic'));
          } finally {
            setBusy(false);
          }
        }}
      />
    </AuthShell>
  );
}

/* Seeded demo accounts (see the seeder). Demo only: this platform is a portfolio piece. */
const DEMO_PASSWORD = 'Academy1234!';

const DEMO_ACCOUNTS: { email: string; key: 'student' | 'instructor' | 'admin' }[] = [
  { email: 'admin@academy.dev', key: 'admin' },
  { email: 'sara@demo.lms.local', key: 'instructor' },
  { email: 'mona@demo.lms.local', key: 'student' },
];

/**
 * One click signs the visitor into a seeded demo account, so the student,
 * instructor and admin surfaces are all reachable without typing credentials.
 * The note underneath says plainly that the data is sample data.
 */
function QuickDemo({ busy, onPick }: { busy: boolean; onPick: (email: string) => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="mt-4 rounded-xl bg-white/70 p-3 ring-1 ring-surface-line">
      <p className="text-center text-[11.5px] font-semibold uppercase tracking-wider text-ink-faint">{t('auth.demo.show')}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {DEMO_ACCOUNTS.map((account) => (
          <Button
            key={account.email}
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => onPick(account.email)}
            className="justify-center text-[12px]"
          >
            {t(`admin.users.role.${account.key}` as 'admin.users.role.student')}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] text-ink-faint">{t('auth.demo.password', { password: DEMO_PASSWORD })}</p>
      <p className="mt-1 text-center text-[11px] text-ink-faint">
        {locale === 'ar'
          ? 'منصة تجريبية ببيانات وهمية. لا توجد مدفوعات حقيقية.'
          : 'A demo platform with sample data. There are no real payments.'}
      </p>
    </div>
  );
}

export function SignupPage() {
  const { t, locale } = useI18n();
  const { register } = useAuth();
  const [form, setForm] = useState({ userName: '', email: '', password: '', role: 'student' as Role, locale: locale as Locale });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (form.userName.trim().length < 2) next.userName = t('auth.nameShort');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(form.email.trim())) next.email = t('auth.emailInvalid');
    if (form.password.length < 8) next.password = t('auth.passwordShort');
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await register({ ...form, email: form.email.trim(), userName: form.userName.trim() });
      setSent(form.email.trim());
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('error.generic');
      setErrors({ email: message });
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthShell>
        <div className="card p-7 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success">
            <MailCheck size={26} />
          </div>
          <h1 className="mt-4 text-[20px]">{t('auth.checkEmail.title')}</h1>
          <p className="mt-2 text-[13.5px] text-ink-mute">{t('auth.checkEmail.body', { email: sent })}</p>
          <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-[11.5px] text-ink-mute">{t('auth.checkEmail.note')}</p>
          <Link to="/login" className="mt-5 block">
            <Button fullWidth size="lg">
              {t('auth.checkEmail.cta')}
            </Button>
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="card p-6">
        <h1 className="text-[22px]">{t('auth.signup.title')}</h1>
        <p className="mt-1 text-[13.5px] text-ink-mute">{t('auth.signup.subtitle')}</p>

        <form className="mt-5 space-y-4" onSubmit={submit}>
          <Field label={t('auth.name')} htmlFor="name" error={errors.userName}>
            <Input id="name" value={form.userName} onChange={set('userName')} autoComplete="name" placeholder="محمد حاتم" invalid={!!errors.userName} />
          </Field>
          <Field label={t('auth.email')} htmlFor="email" error={errors.email}>
            <Input id="email" type="email" dir="ltr" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" invalid={!!errors.email} />
          </Field>
          <Field label={t('auth.password')} htmlFor="password" error={errors.password} hint={t('auth.passwordHint')}>
            <div className="relative">
              <Input
                id="password"
                type={show ? 'text' : 'password'}
                dir="ltr"
                value={form.password}
                onChange={set('password')}
                autoComplete="new-password"
                className="pe-11"
                invalid={!!errors.password}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-ink-faint hover:text-ink"
                aria-label={show ? 'hide password' : 'show password'}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>

          <fieldset>
            <legend className="label">{t('auth.role.legend')}</legend>
            <div className="grid grid-cols-2 gap-2.5">
              {(['student', 'instructor'] as const).map((role) => {
                const active = form.role === role;
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, role }))}
                    className={cx(
                      'rounded-xl border p-3 text-start transition',
                      active ? 'border-brand bg-brand-soft/70 ring-1 ring-brand/30' : 'border-surface-line bg-white hover:border-brand/40',
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
                      {active ? <ShieldCheck size={14} className="text-brand" /> : null}
                      {t(role === 'student' ? 'auth.role.student' : 'auth.role.instructor')}
                    </span>
                    <span className="mt-1 block text-[11.5px] leading-snug text-ink-mute">
                      {t(role === 'student' ? 'auth.role.student.desc' : 'auth.role.instructor.desc')}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <Field label={t('auth.preferredLanguage')} htmlFor="locale">
            <Select id="locale" value={form.locale} onChange={set('locale')}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </Select>
          </Field>

          <Button type="submit" size="lg" fullWidth loading={busy}>
            {t('auth.signup.cta')}
          </Button>
        </form>

        <div className="mt-5">
          <OAuthRow />
        </div>

        <p className="mt-6 text-center text-[13px] text-ink-mute">
          {t('auth.haveAccount')}{' '}
          <Link to="/login" className="font-semibold text-brand hover:underline">
            {t('nav.signIn')}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
