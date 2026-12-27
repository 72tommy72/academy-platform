import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Gift as GiftIcon, SearchX, TriangleAlert } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { gifts as giftsApi, type GiftPreview } from '../lib/api';
import { arNoun } from '../lib/plural';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, Button, EmptyState, Field, Input, MixedValue, Skeleton, useToast } from '../components/ui';

const CODE_SHAPE = /^[A-Za-z0-9-]{16,24}$/;

export function GiftRedeemPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<GiftPreview | null>(null);
  const [error, setError] = useState<{ kind: 'notFound' | 'redeemed' | 'owns' | 'invalid' | 'failed' } | null>(null);
  const [done, setDone] = useState(false);

  const look = useMutation({
    mutationFn: () => giftsApi.preview(code.trim()),
    onSuccess: (data) => {
      setPreview(data);
      setError(null);
    },
    onError: () => {
      setPreview(null);
      setError({ kind: 'notFound' });
    },
  });

  const redeem = useMutation({
    mutationFn: () => giftsApi.redeem(code.trim()),
    onSuccess: () => {
      setDone(true);
      setError(null);
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : '';
      if (/already/i.test(message)) setError({ kind: 'redeemed' });
      else if (/have every|own/i.test(message)) setError({ kind: 'owns' });
      else if (/not valid|revoked|expired/i.test(message)) setError({ kind: 'invalid' });
      else setError({ kind: 'failed' });
    },
  });

  const courses = preview?.courses ?? [];

  return (
    <div className="mx-auto max-w-[560px] animate-fade-up space-y-4 py-2">
      <div className="text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
          <GiftIcon size={26} />
        </span>
        <h1 className="mt-3 text-[20px] font-bold text-ink">{t('gift.redeemTitle')}</h1>
        <p className="mt-1 text-[12.5px] leading-6 text-ink-soft">{t('gift.redeemHint')}</p>
      </div>

      {done ? (
        <section className="card p-5 text-center">
          <CheckCircle2 size={30} className="mx-auto text-success" />
          <h2 className="mt-2 text-[16px] font-bold text-ink">{t('gift.ready')}</h2>
          <p className="mt-1 text-[12.5px] text-ink-soft">{t('gift.readyHint')}</p>
          <Button className="mt-3" fullWidth onClick={() => navigate('/learning')}>
            {t('gift.startLearning')}
          </Button>
        </section>
      ) : (
        <>
          <section className="card p-4">
            <Field label={t('gift.code')}>
              <Input
                value={code}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                  setCode(event.target.value.toUpperCase());
                  setError(null);
                }}
                placeholder="ABCD-EFGH-JKMN-PQRS"
                dir="ltr"
                className="num text-center tracking-[0.18em]"
                maxLength={24}
              />
            </Field>
            <Button
              className="mt-3"
              fullWidth
              loading={look.isPending}
              disabled={!CODE_SHAPE.test(code.trim())}
              onClick={() => look.mutate()}
            >
              {t('gift.check')}
            </Button>
            {!user ? <p className="mt-2 text-center text-[11.5px] text-ink-faint">{t('gift.signInFirst')}</p> : null}
          </section>

          {error ? (
            <section
              className={
                error.kind === 'notFound'
                  ? 'card flex items-start gap-3 border-warning/40 bg-warning-soft/40 p-4'
                  : error.kind === 'redeemed' || error.kind === 'owns'
                    ? 'card flex items-start gap-3 border-brand/40 bg-brand-soft/40 p-4'
                    : 'card flex items-start gap-3 border-error/40 bg-error-soft/40 p-4'
              }
            >
              {error.kind === 'notFound' ? (
                <SearchX size={18} className="mt-0.5 shrink-0 text-warning" />
              ) : error.kind === 'redeemed' ? (
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-brand" />
              ) : error.kind === 'owns' ? (
                <GiftIcon size={18} className="mt-0.5 shrink-0 text-brand" />
              ) : error.kind === 'invalid' ? (
                <Clock size={18} className="mt-0.5 shrink-0 text-error" />
              ) : (
                <TriangleAlert size={18} className="mt-0.5 shrink-0 text-error" />
              )}
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">
                  {t(`gift.error.${error.kind}.title` as 'gift.error.notFound.title')}
                </p>
                <p className="mt-0.5 text-[12px] leading-6 text-ink-soft">
                  {t(`gift.error.${error.kind}.body` as 'gift.error.notFound.body')}
                </p>
              </div>
            </section>
          ) : null}

          {look.isPending ? <Skeleton className="h-40 w-full" /> : null}

          {preview && !look.isPending ? (
            <section className="card p-4">
              <div className="flex items-center gap-2.5">
                <Avatar name={preview.from?.userName ?? '—'} size={38} />
                <div className="min-w-0">
                  <p className="text-[11px] text-ink-faint">{t('gift.from')}</p>
                  <p className="truncate text-[13.5px] font-semibold text-ink">
                    <MixedValue text={preview.from?.userName ?? '—'} />
                  </p>
                </div>
                <Badge tone={preview.status === 'sent' ? 'brand' : 'neutral'}>
                  {preview.status === 'sent' ? t('gift.forYou') : t(`gift.state.${preview.status}` as 'gift.state.sent')}
                </Badge>
              </div>

              {preview.message ? (
                <blockquote className="mt-3 rounded-xl bg-surface px-3 py-2.5 text-[12.5px] leading-6 text-ink-soft">
                  <MixedValue text={preview.message} />
                </blockquote>
              ) : null}

              <ul className="mt-3 space-y-2">
                {courses.map((course) => (
                  <li key={course.id} className="flex items-center justify-between gap-2 rounded-xl border border-surface-line px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">
                      <MixedValue text={course.title} />
                    </span>
                    {typeof course.lessonsCount === 'number' ? (
                      <span className="num shrink-0 text-[11px] text-ink-faint">
                        {t('course.lessonsCount', { count: course.lessonsCount, noun: arNoun(course.lessonsCount, 'lesson') })}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>

              <Button
                className="mt-3"
                fullWidth
                loading={redeem.isPending}
                disabled={preview.status !== 'sent'}
                onClick={() => redeem.mutate()}
              >
                {t('gift.redeem')}
              </Button>
              <p className="mt-2 text-center text-[11px] text-ink-faint">{t('gift.noAccessNote')}</p>
            </section>
          ) : null}

          {!preview && !error && !look.isPending ? (
            <EmptyState icon={<GiftIcon />} title={t('gift.emptyTitle')} body={t('gift.emptyHint')} />
          ) : null}

          <p className="text-center text-[11.5px] text-ink-faint">
            <Link to="/gifts" className="text-brand hover:underline">
              {t('gift.sentLink')}
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

export function GiftsSentPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [resending, setResending] = useState<{ id: string; email: string; name: string } | null>(null);

  const list = useQuery({ queryKey: ['gifts', 'sent'], queryFn: () => giftsApi.sent({ limit: 20 }) });

  const resend = useMutation({
    mutationFn: () =>
      giftsApi.resend(resending!.id, {
        recipientEmail: resending!.email.trim(),
        recipientName: resending!.name.trim() || undefined,
      }),
    onSuccess: () => {
      setResending(null);
      void list.refetch();
      toast(t('gift.resent'), 'success');
    },
  });

  const rows = list.data?.data ?? [];

  return (
    <>
    <div className="mx-auto max-w-[720px] animate-fade-up space-y-3">
      <div>
        <h1 className="text-[20px] font-bold text-ink">{t('gift.sentTitle')}</h1>
        <p className="text-[12px] text-ink-soft">{t('gift.sentHint')}</p>
      </div>

      {list.isLoading ? (
        [0, 1].map((i) => <Skeleton key={i} className="h-24 w-full" />)
      ) : rows.length ? (
        rows.map((gift) => (
          <section key={gift.id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">
                  <MixedValue text={gift.recipientName || gift.recipientEmail} />
                </p>
                <p dir="ltr" className="truncate text-[11px] text-ink-faint">
                  {gift.recipientEmail}
                </p>
              </div>
              <Badge tone={gift.status === 'redeemed' ? 'success' : gift.status === 'revoked' ? 'danger' : 'brand'}>
                {gift.status === 'redeemed' && gift.redeemedBy
                  ? t('gift.state.redeemedBy', { name: gift.redeemedBy.userName })
                  : t(`gift.state.${gift.status}` as 'gift.state.sent')}
              </Badge>
            </div>

            <ul className="mt-2 space-y-1">
              {gift.courses.map((course) => (
                <li key={course.id} className="truncate text-[12px] text-ink-soft">
                  <MixedValue text={course.title} />
                </li>
              ))}
            </ul>

            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="num text-[11px] text-ink-faint">{formatWhen(gift.createdAt, locale)}</p>
              {gift.status === 'sent' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setResending({ id: gift.id, email: gift.recipientEmail, name: gift.recipientName ?? '' })}
                >
                  {t('gift.resend')}
                </Button>
              ) : null}
            </div>
          </section>
        ))
      ) : (
        <EmptyState icon={<GiftIcon />} title={t('gift.noneTitle')} body={t('gift.noneHint')} />
      )}

      {resending ? null : null}
    </div>
    {resending ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-6" onClick={() => setResending(null)}>
          <div className="w-full max-w-[440px] rounded-t-2xl border-t border-surface-line bg-white p-4 shadow-[0_-10px_30px_rgba(15,23,42,0.12)] sm:rounded-2xl sm:border sm:shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-surface-line sm:hidden" />
            <h2 className="text-[15px] font-bold text-ink">{t('gift.resend')}</h2>
            <p className="mt-1 text-[11.5px] leading-6 text-ink-soft">{t('gift.resendHint')}</p>
            <div className="mt-3 space-y-2">
              <Field label={t('gift.recipientEmail')}>
                <Input value={resending.email} onChange={(event) => setResending({ ...resending, email: event.target.value })} dir="ltr" />
              </Field>
              <Field label={t('gift.recipientName')}>
                <Input value={resending.name} onChange={(event) => setResending({ ...resending, name: event.target.value })} maxLength={50} />
              </Field>
            </div>
            <p className="mt-2 text-[11px] text-ink-faint">{t('gift.resendLimit')}</p>
            <div className="mt-3 flex gap-2">
              <Button variant="ghost" fullWidth onClick={() => setResending(null)}>
                {t('common.cancel')}
              </Button>
              <Button fullWidth loading={resend.isPending} onClick={() => resend.mutate()}>
                {t('gift.resend')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function formatWhen(iso: string, locale: 'ar' | 'en') {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    numberingSystem: 'latn',
  }).format(date);
}
