import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Copy, Link2, MousePointerClick, Percent, Share2, ShoppingBag, Users } from 'lucide-react';
import { affiliate as affiliateApi, type Affiliate } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Field, Input, Skeleton, Table, Td, Th, useToast } from '../components/ui';
import { formatDate, money, num } from '../lib/format';
import { arNoun } from '../lib/plural';

export function AffiliatePage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const program = useQuery({ queryKey: ['affiliate', 'program'], queryFn: () => affiliateApi.program() });
  const me = useQuery({
    queryKey: ['affiliate', 'me'],
    queryFn: () => affiliateApi.me(),
    retry: false,
  });
  const referrals = useQuery({
    queryKey: ['affiliate', 'referrals'],
    queryFn: () => affiliateApi.referrals({ limit: 20 }),
    enabled: !!me.data,
  });

  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  const join = useMutation({
    mutationFn: () => affiliateApi.join(code.trim() || undefined),
    onSuccess: (data: Affiliate) => {
      queryClient.setQueryData(['affiliate', 'me'], data);
      void queryClient.invalidateQueries({ queryKey: ['affiliate', 'referrals'] });
      setCodeError(null);
      toast(t('affiliate.joined'), 'success');
    },
    onError: (error: unknown) => setCodeError(error instanceof Error ? error.message : String(error)),
  });

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(t('affiliate.copied'), 'success');
    } catch {
      toast(value, 'neutral');
    }
  };

  const notAffiliate = me.isError;
  const data = me.data;

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-ink">{t('affiliate.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('affiliate.subtitle')}</p>
      </header>

      {program.isLoading ? <Skeleton className="h-32 w-full" /> : null}

      {notAffiliate ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section className="card p-5">
            <div className="flex items-center gap-2">
              <Percent size={18} className="text-brand-dark" />
              <h2 className="text-base font-bold text-ink">{t('affiliate.joinTitle')}</h2>
            </div>
            <p className="mt-2 text-sm leading-7 text-ink-soft">
              {t('affiliate.joinBody', { percent: num(program.data?.commissionPercent ?? 10) })}
            </p>
            <ol className="mt-4 space-y-3">
              {[t('affiliate.step1'), t('affiliate.step2'), t('affiliate.step3', { days: num(program.data?.holdDays ?? 14), noun: arNoun(program.data?.holdDays ?? 14, 'day') })].map(
                (step, index) => (
                  <li key={step} className="flex items-start gap-3">
                    <span className="num mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-[12px] font-bold text-brand-dark">
                      {num(index + 1)}
                    </span>
                    <p className="text-sm leading-6 text-ink">{step}</p>
                  </li>
                ),
              )}
            </ol>
            <div className="mt-5 max-w-sm">
              <Field
                label={t('affiliate.codeLabel')}
                hint={codeError ?? t('affiliate.codeHint')}
              >
                <Input
                  dir="ltr"
                  value={code}
                  maxLength={20}
                  placeholder="PROMO2026"
                  invalid={!!codeError}
                  onChange={(event) => setCode(event.target.value.replace(/[^A-Za-z0-9]/g, ''))}
                />
              </Field>
            </div>
            <div className="mt-4">
              <Button onClick={() => join.mutate()} loading={join.isPending}>
                {t('affiliate.join')}
              </Button>
            </div>
          </section>

          <aside className="card p-5">
            <p className="text-sm font-semibold text-ink">{t('affiliate.termsTitle')}</p>
            <dl className="mt-3 space-y-3 text-sm">
              {[
                { label: t('affiliate.terms.rate'), value: `${num(program.data?.commissionPercent ?? 10)}%` },
                { label: t('affiliate.terms.attribution'), value: t('affiliate.terms.days', { n: num(program.data?.attributionDays ?? 30), noun: arNoun(program.data?.attributionDays ?? 30, 'day') }) },
                { label: t('affiliate.terms.hold'), value: t('affiliate.terms.days', { n: num(program.data?.holdDays ?? 14), noun: arNoun(program.data?.holdDays ?? 14, 'day') }) },
                { label: t('affiliate.terms.minimum'), value: money(program.data?.payoutMinimum ?? 100) },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 border-b border-surface-line pb-2 last:border-0">
                  <dt className="text-ink-soft">{row.label}</dt>
                  <dd className="num font-semibold text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs leading-5 text-ink-soft">{t('affiliate.termsNote')}</p>
          </aside>
        </div>
      ) : null}

      {data ? (
        <>
          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Link2 size={18} className="text-brand-dark" />
                <h2 className="text-base font-bold text-ink">{t('affiliate.yourLink')}</h2>
              </div>
              <Badge tone={data.isActive ? 'success' : 'neutral'}>
                {data.isActive ? t('affiliate.active') : t('affiliate.inactive')}
              </Badge>
            </div>
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs text-ink-soft">{t('affiliate.codeLabel')}</p>
                <div className="flex items-center gap-2">
                  <span className="num flex-1 rounded-lg bg-surface px-3 py-2.5 text-sm font-bold tracking-wide text-ink" dir="ltr">
                    {data.code}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => copy(data.code)}>
                    <Copy size={15} />
                    {t('affiliate.copy')}
                  </Button>
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-xs text-ink-soft">{t('affiliate.linkLabel')}</p>
                <div className="flex items-center gap-2">
                  <span className="truncate rounded-lg bg-surface px-3 py-2.5 text-xs text-ink-soft" dir="ltr">
                    {data.link.replace(/^https?:\/\/[^/]+/, '')}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => copy(data.link)}>
                    <Share2 size={15} />
                    {t('affiliate.share')}
                  </Button>
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs text-ink-soft">
              {t('affiliate.attribution', { n: num(data.attributionDays), noun: arNoun(data.attributionDays, 'day') })}
            </p>
          </section>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { icon: <MousePointerClick size={16} />, label: t('affiliate.stat.clicks'), value: num(data.stats.clicks), sub: t('affiliate.stat.clicks30', { n: num(data.stats.clicksLast30Days) }) },
              { icon: <ShoppingBag size={16} />, label: t('affiliate.stat.orders'), value: num(data.stats.orders), sub: t('affiliate.stat.courses', { n: num(data.stats.coursesSold), noun: arNoun(data.stats.coursesSold, 'course') }) },
              { icon: <Percent size={16} />, label: t('affiliate.stat.conversion'), value: `${num(data.stats.conversionRate)}%`, sub: t('affiliate.stat.conversionHint') },
              { icon: <BadgeCheck size={16} />, label: t('affiliate.stat.commission'), value: `${num(data.commissionPercent)}%`, sub: t('affiliate.stat.commissionHint') },
              {
                icon: <Users size={16} />,
                label: t('affiliate.stat.net'),
                value: money(data.stats.commissions[0]?.net ?? 0, data.stats.commissions[0]?.currency ?? 'EGP'),
                sub: t('affiliate.stat.earned', {
                  n: money(data.stats.commissions[0]?.earned ?? 0, data.stats.commissions[0]?.currency ?? 'EGP'),
                }),
              },
            ].map((card) => (
              <div key={card.label} className="card p-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-brand-dark">{card.icon}</span>
                <p className="mt-3 text-xs text-ink-soft">{card.label}</p>
                <p className="num mt-1 text-xl font-bold text-ink">{card.value}</p>
                <p className="mt-0.5 text-[11px] text-ink-soft">{card.sub}</p>
              </div>
            ))}
          </div>

          <section className="card overflow-hidden">
            <div className="px-5 py-4">
              <h2 className="text-base font-bold text-ink">
                {t('affiliate.referralsTitle')}
                <span className="num ms-2 text-xs font-medium text-ink-soft">{num(referrals.data?.meta.total ?? 0)}</span>
              </h2>
            </div>
            {referrals.isLoading ? (
              <Skeleton className="mx-5 mb-4 h-24" />
            ) : !referrals.data || referrals.data.data.length === 0 ? (
              <p className="border-t border-surface-line px-5 py-8 text-center text-sm text-ink-soft">
                {t('affiliate.referralsEmpty')}
              </p>
            ) : (
              <div className="scroll-x">
                <Table>
                  <thead>
                    <tr>
                      <Th>{t('affiliate.col.course')}</Th>
                      <Th>{t('affiliate.col.sale')}</Th>
                      <Th>{t('affiliate.col.commission')}</Th>
                      <Th>{t('affiliate.col.date')}</Th>
                      <Th>{t('affiliate.col.status')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {referrals.data.data.map((row) => {
                      const refunded = row.status === 'refunded';
                      return (
                        <tr key={row.id}>
                          <Td>{row.courseTitle}</Td>
                          <Td><span className="num">{money(row.salePrice, row.currency)}</span></Td>
                          <Td>
                            <span className={`num ${refunded ? 'text-ink-faint line-through' : 'font-semibold text-ink'}`}>
                              {money(row.commission, row.currency)}
                            </span>
                          </Td>
                          <Td>{formatDate(row.paidAt, locale)}</Td>
                          <Td>
                            <Badge tone={refunded ? 'danger' : 'success'}>
                              {refunded ? t('affiliate.refunded') : t('affiliate.paid')}
                            </Badge>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
            )}
            <p className="border-t border-surface-line px-5 py-3 text-xs text-ink-soft">{t('affiliate.anonymous')}</p>
          </section>
        </>
      ) : null}

      {me.isLoading ? <Skeleton className="h-40 w-full" /> : null}
    </div>
  );
}
