import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, Clock, Info, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { earnings as earningsApi, type EarningEntry } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Pagination, Skeleton, Table, Td, Th, cx } from '../../components/ui';
import { formatDate, money } from '../../lib/format';

const stateTone = (state: string) =>
  state === 'available' ? 'success' : state === 'paid_out' ? 'neutral' : state === 'in_payout' ? 'brand' : state === 'on_hold' ? 'danger' : 'warning';

export function InstructorEarningsPage() {
  const { t, locale } = useI18n();
  const [page, setPage] = useState(1);

  const summary = useQuery({ queryKey: ['earnings', 'summary'], queryFn: () => earningsApi.summary() });
  const entries = useQuery({ queryKey: ['earnings', 'entries', page], queryFn: () => earningsApi.entries(page) });

  if (summary.isLoading) return <Skeleton className="h-80 w-full" />;
  if (summary.isError || !summary.data) {
    return <ErrorState message={t('common.error')} onRetry={() => summary.refetch()} retryLabel={t('common.retry')} />;
  }

  const balance = summary.data.balances[0];
  const rules = summary.data.rules;
  const rows: EarningEntry[] = entries.data?.data ?? [];
  const meta = entries.data?.meta;

  const cards = [
    { key: 'pending', value: balance?.pending ?? 0, label: t('instructor.earnings.pending'), foot: balance?.nextAvailableAt ? `${t('instructor.earnings.availableOn')} ${formatDate(balance.nextAvailableAt, locale)}` : t('instructor.earnings.holdDays', { n: rules.holdDays }), tone: 'bg-warning/10 text-warning', icon: <Clock size={17} /> },
    { key: 'available', value: balance?.available ?? 0, label: t('instructor.earnings.available'), foot: `${t('instructor.earnings.minimum')} ${money(rules.minimumPayout, balance?.currency ?? 'EGP')}`, tone: 'bg-success/10 text-success', icon: <Wallet size={17} /> },
    { key: 'inPayout', value: balance?.inPayout ?? 0, label: t('instructor.earnings.inPayout'), foot: `${summary.data.openPayouts.length} ${t('instructor.earnings.requests')}`, tone: 'bg-brand/10 text-brand', icon: <Banknote size={17} /> },
    { key: 'paidOut', value: balance?.paidOut ?? 0, label: t('instructor.earnings.paidOut'), foot: t('instructor.earnings.paidOutHint'), tone: 'bg-surface text-ink-soft', icon: <Banknote size={17} /> },
  ];

  const breakdown = [
    { key: 'gross', label: t('instructor.earnings.grossSales'), value: balance?.grossSales ?? 0, sign: 1 },
    { key: 'refunds', label: t('instructor.earnings.refunds'), value: -(balance?.refunded ?? 0), sign: -1 },
    { key: 'fees', label: t('instructor.earnings.fees', { n: rules.platformFeePercent }), value: -(balance?.platformFees ?? 0), sign: -1 },
    { key: 'affiliate', label: t('instructor.earnings.affiliate'), value: balance?.affiliateCommissionsOnSales ?? 0, sign: -1 },
    { key: 'subscription', label: t('instructor.earnings.subscription'), value: balance?.subscriptionShares ?? 0, sign: 1 },
  ];

  return (
    <div className="animate-fade-up mx-auto max-w-[1360px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold sm:text-[22px]">{t('instructor.earnings.title')}</h1>
          <p className="text-[12px] text-ink-mute">{t('instructor.earnings.subtitle')}</p>
        </div>
        <Link to="/instructor/payouts">
          <Button>
            <Wallet size={15} /> {t('instructor.earnings.goPayouts')}
          </Button>
        </Link>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <div key={card.key} className="card p-3.5">
            <span className={cx('mb-2 flex h-8 w-8 items-center justify-center rounded-xl', card.tone)}>{card.icon}</span>
            <p className="num text-[20px] font-bold leading-tight text-ink">{money(card.value, balance?.currency ?? 'EGP')}</p>
            <p className="text-[11.5px] text-ink-mute">{card.label}</p>
            <p className="num mt-0.5 text-[10.5px] text-ink-faint">{card.foot}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[1fr_340px]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
            <h2 className="text-[13.5px] font-semibold">{t('instructor.earnings.ledger')}</h2>
            <span className="num text-[11.5px] text-ink-faint">
              {meta ? `${meta.total} ${t('instructor.earnings.entries')}` : ''}
            </span>
          </div>
          {entries.isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={<Banknote size={22} />} title={t('instructor.earnings.noEntries')} body={t('instructor.earnings.noEntriesHint')} />
            </div>
          ) : (
            <div className="max-h-[430px] overflow-auto">
              <Table>
                <thead className="sticky top-0 z-10 bg-white">
                  <tr>
                    <Th className="min-w-[120px]">{t('instructor.earnings.date')}</Th>
                    <Th>{t('instructor.earnings.type')}</Th>
                    <Th className="min-w-[150px]">{t('instructor.earnings.course')}</Th>
                    <Th className="w-[110px]">{t('instructor.earnings.gross')}</Th>
                    <Th className="w-[100px]">{t('instructor.earnings.fee')}</Th>
                    <Th className="w-[110px]">{t('instructor.earnings.net')}</Th>
                    <Th className="w-[100px]">{t('instructor.earnings.state')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="transition hover:bg-surface/60">
                      <Td><span className="num text-[11.5px] text-ink-soft">{formatDate(row.createdAt, locale)}</span></Td>
                      <Td><span className="text-[11.5px] text-ink">{t(`instructor.earnings.type.${row.type}` as 'instructor.earnings.type.sale')}</span></Td>
                      <Td><span dir={locale === 'ar' ? 'rtl' : 'ltr'} className="bidi-value block max-w-[190px] truncate text-[11.5px] text-ink-soft" title={row.courseTitle}>{locale === 'ar' ? `\u200F${row.courseTitle}` : row.courseTitle}</span></Td>
                      <Td><span className="num text-[11.5px]">{money(row.gross, row.currency)}</span></Td>
                      <Td><span className="num text-[11.5px] text-ink-faint">{money(-row.platformFee, row.currency)}</span></Td>
                      <Td><span className={cx('num text-[11.5px] font-medium', row.net < 0 ? 'text-danger' : 'text-ink')}>{money(row.net, row.currency)}</span></Td>
                      <Td><Badge tone={stateTone(row.state)}>{t(`instructor.earnings.state.${row.state}` as 'instructor.earnings.state.available')}</Badge></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          {meta && meta.totalPages > 1 ? (
            <div className="border-t border-surface-line px-4 py-2.5">
              <Pagination
                page={meta.page}
                totalPages={meta.totalPages}
                onChange={setPage}
                labels={{
                  page: (current, pages) => t('common.page', { page: current, pages }),
                  previous: t('common.back'),
                  next: t('common.next'),
                }}
              />
            </div>
          ) : null}
        </section>

        <div className="space-y-3">
          <section className="card p-4">
            <h2 className="mb-2 text-[13.5px] font-semibold">{t('instructor.earnings.breakdown')}</h2>
            <dl className="space-y-1.5 text-[12px]">
              {breakdown.map((line) => (
                <div key={line.key} className="flex items-center justify-between gap-2">
                  <dt className="text-ink-mute">{line.label}</dt>
                  <dd className={cx('num font-medium', line.value < 0 ? 'text-danger' : 'text-ink')}>{money(line.value, balance?.currency ?? 'EGP')}</dd>
                </div>
              ))}
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-surface-line pt-2">
                <dt className="text-[12.5px] font-semibold text-ink">{t('instructor.earnings.net')}</dt>
                <dd className="num text-[13px] font-bold text-ink">{money(balance?.netEarnings ?? 0, balance?.currency ?? 'EGP')}</dd>
              </div>
            </dl>
          </section>

          <div className="flex items-start gap-2 rounded-xl border border-surface-line bg-white px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-soft">
            <Info size={14} className="mt-0.5 shrink-0 text-ink-faint" />
            <p>{t('instructor.earnings.holdNote', { n: rules.holdDays })}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
