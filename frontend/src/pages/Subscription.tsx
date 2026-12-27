import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CalendarClock, CheckCircle2, CreditCard, Sparkles } from 'lucide-react';
import { ApiError, subscriptions, type SubscriptionPlan } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton, useToast } from '../components/ui';
import { formatDate, money } from '../lib/format';

export function SubscriptionPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [buying, setBuying] = useState<string | null>(null);

  const status = useQuery({ queryKey: ['subscription'], queryFn: () => subscriptions.mine() });
  const plans = useQuery({ queryKey: ['subscription-plans'], queryFn: () => subscriptions.plans() });

  const cheapestYear = useMemo(() => {
    const years = (plans.data ?? []).filter((plan) => plan.interval === 'year');
    if (!years.length) return null;
    return years.reduce((min, plan) => (plan.price < min.price ? plan : min), years[0]).id;
  }, [plans.data]);

  const subscribe = async (plan: SubscriptionPlan) => {
    setBuying(plan.id);
    try {
      const { order, checkoutUrl } = await subscriptions.checkout({ planId: plan.id, provider: 'fake' });
      void queryClient.invalidateQueries({ queryKey: ['subscription'] });
      void queryClient.invalidateQueries({ queryKey: ['subscription-plans'] });
      if (checkoutUrl) await fetch(checkoutUrl).catch(() => undefined);
      navigate(`/checkout/result?orderId=${order.id}`, { replace: true });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger');
    } finally {
      setBuying(null);
    }
  };

  if (status.isLoading || plans.isLoading) return <Skeleton className="h-72 w-full" />;
  if (status.isError || plans.isError) {
    return (
      <ErrorState
        message={t('common.error')}
        onRetry={() => {
          void status.refetch();
          void plans.refetch();
        }}
        retryLabel={t('common.retry')}
      />
    );
  }

  const mine = status.data!;
  const list = plans.data ?? [];

  return (
    <div className="animate-fade-up">
      <div>
        <h1 className="text-[20px] font-bold text-ink sm:text-[24px]">{t('subscription.title')}</h1>
        <p className="mt-1 text-[12.5px] text-ink-soft">{t('subscription.subtitle')}</p>
      </div>

      <section className={`card mt-4 p-4 ${mine.active ? 'border-success/30' : ''}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${mine.active ? 'bg-success-soft text-success' : 'bg-surface-soft text-ink-mute'}`}>
              {mine.active ? <BadgeCheck size={20} /> : <CalendarClock size={20} />}
            </span>
            <div>
              <p className="text-[13.5px] font-semibold text-ink">
                {mine.active ? t('subscription.activeTitle') : t('subscription.inactiveTitle')}
              </p>
              <p className="mt-0.5 text-[12px] text-ink-mute">
                {mine.active && mine.activeUntil
                  ? t('subscription.activeUntil', { date: formatDate(mine.activeUntil, locale) })
                  : t('subscription.inactiveBody')}
              </p>
              {mine.active && mine.currentPlan ? (
                <p dir="auto" className="mt-1 text-[11.5px] text-ink-faint">{mine.currentPlan.name}</p>
              ) : null}
            </div>
          </div>
          {mine.active ? <Badge tone="success">{t('subscription.badgeActive')}</Badge> : <Badge tone="neutral">{t('subscription.badgeInactive')}</Badge>}
        </div>
      </section>

      {list.length === 0 ? (
        <div className="mt-5">
          <EmptyState icon={<Sparkles />} title={t('subscription.empty.title')} body={t('subscription.empty.body')} />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {list.map((plan) => (
            <article key={plan.id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p dir="auto" className="text-[14px] font-semibold text-ink">{plan.name}</p>
                  <p className="mt-1 text-[11.5px] text-ink-mute">
                    {plan.interval === 'year' ? t('subscription.perYear') : t('subscription.perMonth')}
                  </p>
                </div>
                {plan.id === cheapestYear ? <Badge tone="warning">{t('subscription.bestValue')}</Badge> : null}
              </div>
              <p className="num mt-3 text-[24px] font-bold text-ink">{money(plan.price, plan.currency)}</p>
              {plan.description ? <p dir="auto" className="mt-2 text-[12px] leading-6 text-ink-soft">{plan.description}</p> : null}
              <Button
                className="mt-auto pt-0"
                fullWidth
                onClick={() => void subscribe(plan)}
                loading={buying === plan.id}
              >
                {mine.active ? t('subscription.extend') : t('subscription.subscribe')}
              </Button>
            </article>
          ))}
        </div>
      )}

      <section className="card mt-5 p-4">
        <h2 className="text-[14px] font-semibold text-ink">{t('subscription.whatYouGet')}</h2>
        <ul className="mt-3 space-y-2">
          {[t('subscription.perk1'), t('subscription.perk2'), t('subscription.perk3')].map((perk) => (
            <li key={perk} className="flex items-start gap-2 text-[12.5px] leading-6 text-ink-soft">
              <CheckCircle2 size={15} className="mt-1 shrink-0 text-success" />
              <span>{perk}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11.5px] text-ink-faint">
          <Link to="/search?includedInSubscription=true" className="font-medium text-brand hover:underline">
            {t('subscription.seeCourses')}
          </Link>
          <span className="inline-flex items-center gap-1">
            <CreditCard size={13} /> {t('subscription.paymentNote')}
          </span>
        </div>
      </section>

      {mine.periods.length ? (
        <section className="card mt-5 overflow-hidden">
          <h2 className="border-b border-surface-line px-4 py-3 text-[14px] font-semibold text-ink">{t('subscription.history')}</h2>
          <table className="w-full text-start text-[12.5px]">
            <thead className="bg-surface-soft text-[11.5px] text-ink-mute">
              <tr>
                <th className="px-4 py-2 text-start font-medium">{t('subscription.col.plan')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('subscription.col.from')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('subscription.col.to')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('subscription.col.amount')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('subscription.col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {mine.periods.map((period) => (
                <tr key={period.id} className="border-t border-surface-line">
                  <td className="px-4 py-2.5 text-ink">{period.planName}</td>
                  <td className="px-4 py-2.5 text-ink-soft">{formatDate(period.startsAt, locale)}</td>
                  <td className="px-4 py-2.5 text-ink-soft">{formatDate(period.endsAt, locale)}</td>
                  <td className="num px-4 py-2.5 text-ink">{money(period.amount, period.currency)}</td>
                  <td className="px-4 py-2.5">
                    {period.refunded ? <Badge tone="neutral">{t('subscription.refunded')}</Badge> : <Badge tone="success">{t('subscription.paid')}</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
