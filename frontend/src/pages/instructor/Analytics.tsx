import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, ArrowRight, ClipboardCheck, MessageCircle, Star, TrendingUp, Users, Video, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { analytics, type AnalyticsCourseRow } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  MixedValue,
  Skeleton,
  Table,
  Td,
  Th,
  cx,
} from '../../components/ui';
import { formatDateTime, money, num } from '../../lib/format';

type SortKey = 'title' | 'students' | 'activeLast7Days' | 'completionRate' | 'averageProgress' | 'rating' | 'revenueLast30Days' | 'pendingReviews' | 'unansweredQuestions' | 'upcomingLiveSessions';

export function InstructorAnalyticsPage() {
  const { t, locale } = useI18n();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'students', desc: true });
  const [refreshing, setRefreshing] = useState(false);

  const query = useQuery({ queryKey: ['analytics', 'overview'], queryFn: () => analytics.overview() });
  const refresh = useQuery({
    queryKey: ['analytics', 'overview', 'fresh'],
    queryFn: () => analytics.overview(true),
    enabled: false,
  });

  const data = refresh.data ?? query.data;
  const rows = useMemo(() => {
    const list = [...(data?.courses ?? [])];
    const direction = sort.desc ? -1 : 1;
    list.sort((a, b) => {
      if (sort.key === 'title') return a.title.localeCompare(b.title) * direction;
      if (sort.key === 'rating') return (a.rating.average - b.rating.average) * direction;
      return ((a[sort.key] as number) - (b[sort.key] as number)) * direction;
    });
    return list;
  }, [data, sort]);

  if (query.isLoading) return <Skeleton className="h-80 w-full" />;
  if (query.isError || !data) {
    return <ErrorState message={t('common.error')} onRetry={() => query.refetch()} retryLabel={t('common.retry')} />;
  }

  const totals = data.totals;
  const revenue = totals.revenueLast30Days[0];

  const head = (key: SortKey, label: string, className?: string) => (
    <Th className={className}>
      <button
        type="button"
        onClick={() => setSort((current) => ({ key, desc: current.key === key ? !current.desc : true }))}
        className={cx('inline-flex items-center gap-1 hover:text-ink', sort.key === key ? 'text-ink' : '')}
      >
        {label}
        <ArrowLeftRight size={10} className={sort.key === key ? 'text-brand' : 'text-ink-faint'} />
      </button>
    </Th>
  );

  const cards = [
    { key: 'students', icon: <Users size={17} />, tone: 'bg-brand/10 text-brand', value: num(totals.students), label: t('instructor.analytics.students'), foot: `${num(totals.courses)} ${t('instructor.analytics.courses')}` },
    { key: 'active', icon: <TrendingUp size={17} />, tone: 'bg-success/10 text-success', value: num(totals.activeLast7Days), label: t('instructor.analytics.active'), foot: `${num(totals.completionRate)}% ${t('instructor.analytics.completionRate')}` },
    { key: 'pending', icon: <ClipboardCheck size={17} />, tone: 'bg-warning/10 text-warning', value: num(totals.pendingReviews), label: t('instructor.analytics.pendingReviews'), foot: `${num(totals.unansweredQuestions)} ${t('instructor.analytics.unanswered')}` },
    { key: 'live', icon: <Video size={17} />, tone: 'bg-brand/10 text-brand', value: num(totals.upcomingLiveSessions), label: t('instructor.analytics.upcomingLive') },
    { key: 'revenue', icon: <Wallet size={17} />, tone: 'bg-success/10 text-success', value: revenue ? money(revenue.amount, revenue.currency) : money(0), label: t('instructor.analytics.revenue30') },
  ];

  return (
    <div className="animate-fade-up mx-auto max-w-[1440px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold sm:text-[22px]">{t('instructor.analytics.title')}</h1>
          <p className="num text-[11.5px] text-ink-faint">
            {t('instructor.analytics.generatedAt')} {formatDateTime(data.generatedAt, locale)}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={refresh.isFetching}
          onClick={() => {
            setRefreshing(true);
            void refresh.refetch().finally(() => setRefreshing(false));
          }}
        >
          {refreshing ? t('instructor.analytics.refreshing') : t('instructor.analytics.refresh')}
        </Button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((card) => (
          <div key={card.key} className="card p-3.5">
            <span className={cx('mb-2 flex h-8 w-8 items-center justify-center rounded-xl', card.tone)}>{card.icon}</span>
            <p className="num text-[21px] font-bold leading-tight text-ink">{card.value}</p>
            <p className="text-[11.5px] text-ink-mute">{card.label}</p>
            {card.foot ? <p className="num mt-0.5 text-[10.5px] text-ink-faint">{card.foot}</p> : null}
          </div>
        ))}
      </div>

      <section className="card mt-3 overflow-hidden">
        <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
          <h2 className="text-[13.5px] font-semibold">{t('instructor.analytics.perCourse')}</h2>
          <span className="num text-[11.5px] text-ink-faint">
            {rows.length} {t('instructor.analytics.courses')}
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={<TrendingUp size={22} />} title={t('instructor.analytics.empty')} body={t('instructor.analytics.emptyHint')} />
          </div>
        ) : (
          <div className="max-h-[430px] overflow-auto">
          <Table>
            <thead className="sticky top-0 z-10 bg-white">
              <tr>
                <Th className="min-w-[210px]">
                  <button
                    type="button"
                    onClick={() => setSort((current) => ({ key: 'title', desc: current.key === 'title' ? !current.desc : true }))}
                    className={cx('inline-flex items-center gap-1 hover:text-ink', sort.key === 'title' ? 'text-ink' : '')}
                  >
                    {t('instructor.analytics.course')}
                    <ArrowLeftRight size={10} className={sort.key === 'title' ? 'text-brand' : 'text-ink-faint'} />
                  </button>
                </Th>
                {head('students', t('instructor.analytics.students'), 'w-[90px]')}
                {head('activeLast7Days', t('instructor.analytics.activeShort'), 'w-[90px]')}
                {head('completionRate', t('instructor.analytics.completionRate'), 'w-[110px]')}
                {head('averageProgress', t('instructor.analytics.avgProgress'), 'w-[110px]')}
                {head('rating', t('instructor.analytics.rating'), 'w-[100px]')}
                {head('revenueLast30Days', t('instructor.analytics.revenueShort'), 'w-[130px]')}
                {head('pendingReviews', t('instructor.analytics.reviewsWaiting'), 'w-[100px]')}
                {head('unansweredQuestions', t('instructor.analytics.questionsWaiting'), 'w-[100px]')}
                {head('upcomingLiveSessions', t('instructor.analytics.liveShort'), 'w-[90px]')}
                <Th className="w-[70px]" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row: AnalyticsCourseRow) => (
                <tr key={row.id} className="transition hover:bg-surface/60">
                  <Td>
                    <Link
                      to={`/instructor/analytics/${row.id}`}
                      className="line-clamp-2 max-w-[200px] text-[12.5px] font-medium text-ink hover:text-brand hover:underline"
                    >
                      <MixedValue text={row.title} />
                    </Link>
                    <p className="text-[10.5px] text-ink-faint">{t(`instructor.courses.tabs.${row.status}` as 'instructor.courses.tabs.draft')}</p>
                  </Td>
                  <Td><span className="num text-[12px]">{num(row.students)}</span></Td>
                  <Td><span className="num text-[12px] text-ink-soft">{num(row.activeLast7Days)}</span></Td>
                  <Td><span className="num text-[12px] text-ink-soft">{num(row.completionRate)}%</span></Td>
                  <Td>
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 w-10 overflow-hidden rounded-full bg-surface-line">
                        <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, row.averageProgress)}%` }} />
                      </div>
                      <span className="num text-[11px] text-ink-soft">{num(row.averageProgress)}%</span>
                    </div>
                  </Td>
                  <Td>
                    {row.rating.count ? (
                      <span className="num inline-flex items-center gap-1 text-[11.5px] text-ink-soft">
                        <Star size={11} className="text-warning" /> {row.rating.average}
                      </span>
                    ) : (
                      <span className="text-[11px] text-ink-faint">—</span>
                    )}
                  </Td>
                  <Td><span className="num text-[12px] font-medium">{money(row.revenueLast30Days, row.currency)}</span></Td>
                  <Td>
                    {row.pendingReviews ? <Badge tone="warning">{num(row.pendingReviews)}</Badge> : <span className="text-[11px] text-ink-faint">—</span>}
                  </Td>
                  <Td>
                    {row.unansweredQuestions ? (
                      <span className="num inline-flex items-center gap-1 text-[11.5px] text-ink-soft">
                        <MessageCircle size={11} /> {num(row.unansweredQuestions)}
                      </span>
                    ) : (
                      <span className="text-[11px] text-ink-faint">—</span>
                    )}
                  </Td>
                  <Td><span className="num text-[12px] text-ink-soft">{num(row.upcomingLiveSessions) || '—'}</span></Td>
                  <Td>
                    <Link to={`/instructor/analytics/${row.id}`} className="inline-flex text-brand hover:underline" aria-label={t('instructor.analytics.open')}>
                      <ArrowRight size={14} className="rtl:rotate-180" />
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-surface-line px-4 py-2">
          <span className="num text-[11px] text-ink-faint">
            {rows.length} {t('instructor.analytics.courses')}
          </span>
          <span className="text-[11px] text-ink-faint">{t('instructor.analytics.scrollHint')}</span>
        </div>
      </section>
    </div>
  );
}
