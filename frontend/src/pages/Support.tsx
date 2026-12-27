import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Download,
  FileText,
  Mail,
  MessageCircle,
  Phone,
  Smartphone,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { auth, support, tokens } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, ErrorState, Field, Input, Skeleton, useToast } from '../components/ui';

const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '0.0.0';

function useConfig() {
  return useQuery({ queryKey: ['app-config'], queryFn: () => support.config(), staleTime: 300_000 });
}

function contactHref(kind: 'whatsapp' | 'email' | 'phone', value: string) {
  if (kind === 'email') return `mailto:${value}`;
  if (kind === 'whatsapp') return `https://wa.me/${value.replace(/[^\d]/g, '')}`;
  return `tel:${value.replace(/[^\s-]/g, '')}`;
}

export function HelpPrivacyPage() {
  const { t } = useI18n();
  const toast = useToast();
  const config = useConfig();

  const download = useMutation({
    mutationFn: () => support.exportMe(),
    onSuccess: () => toast(t('help.dataDone'), 'success'),
    onError: () => toast(t('help.dataFailed'), 'danger'),
  });

  const contacts = config.data
    ? ([
        { kind: 'whatsapp' as const, label: t('help.whatsapp'), value: config.data.support.whatsapp, icon: MessageCircle },
        { kind: 'email' as const, label: t('help.email'), value: config.data.support.email, icon: Mail },
        { kind: 'phone' as const, label: t('help.phone'), value: config.data.support.phone, icon: Phone },
      ].filter((row) => row.value))
    : [];

  const legal = [
    { to: '/legal/terms', label: t('help.terms') },
    { to: '/legal/privacy', label: t('help.privacy') },
    { to: '/legal/refund', label: t('help.refundPolicy') },
  ];

  return (
    <div className="mx-auto max-w-[640px] animate-fade-up space-y-4 py-2">
      <div>
        <h1 className="text-[20px] font-bold text-ink">{t('help.title')}</h1>
        <p className="mt-1 text-[12.5px] leading-6 text-ink-soft">{t('help.subtitle')}</p>
      </div>

      <section className="card p-4">
        <h2 className="text-[14px] font-semibold text-ink">{t('help.contactTitle')}</h2>
        {config.isLoading ? (
          <Skeleton className="mt-3 h-14 w-full" />
        ) : contacts.length ? (
          <ul className="mt-2 space-y-1">
            {contacts.map((row) => {
              const Icon = row.icon;
              return (
                <li key={row.kind}>
                  <a
                    href={contactHref(row.kind, row.value as string)}
                    target={row.kind === 'whatsapp' ? '_blank' : undefined}
                    rel="noreferrer"
                    className="flex items-center gap-3 rounded-xl px-1 py-2.5 hover:bg-surface-soft"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
                      <Icon size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-ink">{row.label}</span>
                      <span dir="ltr" className="block truncate text-end text-[11.5px] text-ink-mute">{row.value}</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-[12px] text-ink-mute">{t('help.contactNone')}</p>
        )}
      </section>

      <section className="card p-4">
        <h2 className="text-[14px] font-semibold text-ink">{t('help.dataTitle')}</h2>
        <p className="mt-1 text-[12px] leading-6 text-ink-soft">{t('help.dataBody')}</p>
        <Button variant="secondary" size="sm" className="mt-3" loading={download.isPending} onClick={() => download.mutate()}>
          <Download size={14} /> {t('help.dataButton')}
        </Button>
        <p className="mt-2 text-[11px] text-ink-faint">{t('help.dataLimit')}</p>
      </section>

      <section className="card overflow-hidden">
        <ul className="divide-y divide-surface-line">
          {legal.map((row) => (
            <li key={row.to}>
              <Link to={row.to} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-soft">
                <FileText size={15} className="text-ink-faint" />
                <span className="flex-1 text-[13px] text-ink">{row.label}</span>
                <ArrowLeft size={15} className="text-ink-faint" />
              </Link>
            </li>
          ))}
          <li className="px-4 py-3 text-center text-[11px] text-ink-faint">
            {t('help.version', { version: APP_VERSION })}
          </li>
        </ul>
      </section>
      <div className="h-16" />
    </div>
  );
}

export function LegalPage() {
  const { t } = useI18n();
  const { doc } = useParams();
  const config = useConfig();
  const known = doc === 'terms' || doc === 'privacy' || doc === 'refund';
  const days = config.data?.refunds.requestDays ?? 14;

  if (!known) return <ErrorState message={t('legal.missing')} />;

  const title = t(`legal.${doc}.title` as 'legal.terms.title');
  const paragraphs = [1, 2, 3, 4]
    .map((n) => t(`legal.${doc}.p${n}` as 'legal.terms.p1', { days }))
    .filter((body) => !body.startsWith('legal.'));

  return (
    <div className="mx-auto max-w-[680px] animate-fade-up py-2">
      <Link to="/help" className="inline-flex items-center gap-1 text-[12.5px] text-brand">
        <ArrowLeft size={14} className="rtl:rotate-180" /> {t('legal.back')}
      </Link>
      <h1 dir="auto" className="mt-3 text-[20px] font-bold text-ink">{title}</h1>
      <div className="card mt-3 space-y-3 p-4 text-[12.5px] leading-7 text-ink-soft">
        {paragraphs.map((body) => (
          <p dir="auto" key={body.slice(0, 24)}>{body}</p>
        ))}
      </div>
    </div>
  );
}

export function UpdateRequiredPage() {
  const { t } = useI18n();
  const config = useConfig();
  const store = config.data?.mobile.storeUrl;
  const target = store?.ios ?? store?.android ?? null;
  const version = config.data?.mobile.minVersion.ios ?? config.data?.mobile.minVersion.android ?? null;

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-[460px] flex-col items-center justify-center px-5 py-8 text-center">
      <div className="grid h-24 w-24 place-items-center rounded-3xl bg-brand/10 text-brand">
        <Smartphone size={40} />
      </div>
      <h1 className="mt-5 text-[21px] font-bold text-ink">{t('update.title')}</h1>
      <p className="mt-2 text-[13px] leading-7 text-ink-soft">{t('update.body')}</p>
      {version ? <p className="mt-2 text-[11.5px] text-ink-faint">{t('update.minVersion', { version })}</p> : null}
      <div className="mt-6 w-full space-y-2">
        {target ? (
          <a href={target} target="_blank" rel="noreferrer">
            <Button fullWidth>{t('update.now')}</Button>
          </a>
        ) : (
          <Button fullWidth disabled>
            {t('update.now')}
          </Button>
        )}
        <Link to="/help">
          <Button variant="ghost" fullWidth>
            {t('update.support')}
          </Button>
        </Link>
      </div>
    </div>
  );
}

function useCountdown(expiresAt: string | null) {
  const [left, setLeft] = useState<number>(() =>
    expiresAt ? Math.max(0, new Date(expiresAt).getTime() - Date.now()) : 0,
  );
  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => setLeft(Math.max(0, new Date(expiresAt).getTime() - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  return left;
}

function clock(ms: number) {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ChangeEmailPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const me = useQuery({ queryKey: ['me'], queryFn: () => auth.me() });
  const status = useQuery({ queryKey: ['email-change'], queryFn: () => auth.emailChange() });

  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactor, setTwoFactor] = useState('');
  const [code, setCode] = useState('');

  const pendingEmail = status.data?.pendingEmail ?? null;
  const step = pendingEmail ? 2 : 1;
  const left = useCountdown(status.data?.expiresAt ?? null);
  const masked = useMemo(() => {
    if (!pendingEmail) return '';
    const [name, domain] = pendingEmail.split('@');
    return `${name.slice(0, 1)}***@${domain ?? ''}`;
  }, [pendingEmail]);

  const needsTwoFactor = Boolean(me.data?.twoFactorEnabledAt);

  const request = useMutation({
    mutationFn: () =>
      auth.requestEmailChange({
        newEmail: newEmail.trim(),
        password,
        ...(needsTwoFactor && twoFactor ? { code: twoFactor } : {}),
      }),
    onSuccess: () => {
      setPassword('');
      setTwoFactor('');
      toast(t('email.codeSent'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['email-change'] });
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const confirm = useMutation({
    mutationFn: () => auth.confirmEmailChange(code.trim()),
    onSuccess: (result) => {
      if (result?.accessToken) tokens.set(result.accessToken, result.refreshToken);
      toast(t('email.success'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['email-change'] });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      navigate('/profile');
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const cancel = useMutation({
    mutationFn: () => auth.cancelEmailChange(),
    onSuccess: () => {
      setCode('');
      toast(t('email.cancelled'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['email-change'] });
    },
  });

  return (
    <div className="mx-auto max-w-[560px] animate-fade-up space-y-4 py-2">
      <div>
        <h1 className="text-[20px] font-bold text-ink">{t('email.title')}</h1>
        <p className="mt-1 text-[12px] leading-6 text-ink-soft">{t('email.subtitle')}</p>
      </div>

      <section className="card p-4">
        <div className="flex items-center gap-2">
          <h2 className="text-[14px] font-semibold text-ink">{t('email.current')}</h2>
          {me.data?.isConfirmed ? (
            <Badge tone="success">
              <BadgeCheck size={12} /> {t('email.verified')}
            </Badge>
          ) : null}
        </div>
        <p dir="ltr" className="mt-2 truncate text-end text-[13px] font-medium text-ink">{me.data?.email ?? '—'}</p>
      </section>

      <section className={`card p-4 ${step === 2 ? 'opacity-60' : ''}`}>
        <div className="flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-brand/10 text-[11px] font-bold text-brand">1</span>
          <h2 className="text-[14px] font-semibold text-ink">{t('email.step1')}</h2>
        </div>
        <div className="mt-3 space-y-3">
          <Field label={t('email.newEmailField')}>
            <Input
              type="email"
              dir="ltr"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              placeholder="you@example.com"
              disabled={step === 2}
            />
          </Field>
          <Field label={t('email.password')}>
            <Input
              type="password"
              dir="ltr"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={step === 2}
            />
          </Field>
          {needsTwoFactor ? (
            <Field label={t('email.twoFactor')} hint={t('email.twoFactorHint')}>
              <Input
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                value={twoFactor}
                onChange={(event) => setTwoFactor(event.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                disabled={step === 2}
              />
            </Field>
          ) : null}
          <Button
            fullWidth
            loading={request.isPending}
            disabled={step === 2 || !newEmail.trim() || !password}
            onClick={() => request.mutate()}
          >
            {t('email.send')}
          </Button>
          <p className="text-[11px] text-ink-faint">{t('email.hint')}</p>
        </div>
      </section>

      <section className="card p-4">
        <div className="flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-brand/10 text-[11px] font-bold text-brand">2</span>
          <h2 className="text-[14px] font-semibold text-ink">
            {pendingEmail ? t('email.step2', { email: masked }) : t('email.step2Idle')}
          </h2>
        </div>
        {status.isLoading ? (
          <Skeleton className="mt-3 h-16 w-full" />
        ) : pendingEmail ? (
          <div className="mt-3 space-y-3">
            <Input
              dir="ltr"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="num text-center text-[20px] tracking-[0.5em]"
            />
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-ink-mute">{t('email.expiresIn', { time: clock(left) })}</span>
              <button
                type="button"
                className="text-brand hover:underline"
                onClick={() => cancel.mutate()}
                disabled={cancel.isPending}
              >
                {t('email.cancelChange')}
              </button>
            </div>
            <Button fullWidth loading={confirm.isPending} disabled={code.length !== 6} onClick={() => confirm.mutate()}>
              {t('email.confirm')}
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-[12px] text-ink-mute">{t('email.step2Hint')}</p>
        )}
      </section>
    </div>
  );
}
