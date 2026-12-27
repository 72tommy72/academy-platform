import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowUpRight, BookOpen, ClipboardCheck, CreditCard, Flag, Users, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { dashboards } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { ErrorState, MixedValue, Skeleton, Stars, Table, Td, Th } from '../../components/ui';
import { CourseCover } from '../../components/CourseCard';
import { formatMonth, money, num } from '../../lib/format';
import { arNoun } from '../../lib/plural';

export function AdminDashboardPage() {
  const { t, locale } = useI18n();
  const dashboard = useQuery({ queryKey: ['dash', 'admin'], queryFn: dashboards.admin });

  if (dashboard.isLoading) return <Skeleton className="h-64 w-full" />;
  if (dashboard.isError || !dashboard.data) return <ErrorState message={t('common.error')} onRetry={() => dashboard.refetch()} />;

  const data = dashboard.data;
  const revenue = data.revenue[0];
  const currency = revenue?.currency ?? 'EGP';

  const kpis = [
    { label: t('admin.kpi.users'), value: num(data.users.total), sub: `${t('admin.kpi.newUsers')}: ${num(data.users.newLast30Days)}`, icon: Users },
    { label: t('admin.kpi.courses'), value: num(data.courses.total), sub: `${t('admin.kpi.pending')}: ${num(data.courses.pendingReview)}`, icon: BookOpen },
    { label: t('admin.kpi.enrollments'), value: num(data.enrollments.total), sub: `${t('admin.kpi.newEnrollments')}: ${num(data.enrollments.last30Days)}`, icon: ClipboardCheck },
    { label: t('admin.kpi.revenue'), value: money(revenue?.last30Days ?? 0, currency), sub: `${t('checkout.total')}: ${money(revenue?.total ?? 0, currency)}`, icon: Wallet },
  ];

  const actions = [
    { label: t('admin.action.refunds'), value: data.refundRequestsPending, icon: CreditCard, to: '/admin' },
    { label: t('admin.action.orders'), value: data.ordersNeedingAttention, icon: Flag, to: '/admin' },
    { label: t('admin.action.payouts'), value: data.payoutsToProcess, icon: Wallet, to: '/admin' },
    { label: t('admin.action.reports'), value: data.openReports.items, icon: Flag, to: '/admin' },
  ];

  return (
    <div className="animate-fade-up space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="card p-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-ink-mute">{kpi.label}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <kpi.icon size={15} />
              </span>
            </div>
            <p className="num mt-2 text-[22px] font-bold text-ink">{kpi.value}</p>
            <p className="text-[11.5px] text-ink-faint">{kpi.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {actions.map((action) => (
          <div key={action.label} className="card flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-ink-soft">
              <action.icon size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] text-ink-mute">{action.label}</p>
              <p className="num text-[18px] font-bold text-ink">{num(action.value)}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-semibold">{t('admin.revenue.title', { currency })}</h2>
          <p className="text-[11.5px] text-ink-mute">{t('admin.revenue.note')}</p>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          {[
            { label: t('admin.revenue.total'), value: revenue?.total ?? 0 },
            { label: t('admin.revenue.last30'), value: revenue?.last30Days ?? 0 },
            { label: t('admin.revenue.fees'), value: revenue?.platformFees ?? 0 },
            { label: t('admin.revenue.commissions'), value: revenue?.affiliateCommissions ?? 0 },
            { label: t('admin.revenue.subscriptions'), value: revenue?.subscriptionsSold ?? 0 },
            { label: t('admin.revenue.shares'), value: revenue?.sharesPaid ?? 0 },
            {
              label: t('admin.revenue.unallocated'),
              value: Math.max(
                0,
                (revenue?.total ?? 0) -
                  ((revenue?.platformFees ?? 0) +
                    (revenue?.affiliateCommissions ?? 0) +
                    (revenue?.subscriptionsSold ?? 0) +
                    (revenue?.sharesPaid ?? 0)),
              ),
            },
          ].map((item) => (
            <div key={item.label} className="rounded-xl bg-surface px-3 py-2">
              <dt className="text-[11px] text-ink-mute">{item.label}</dt>
              <dd className="num mt-0.5 text-[14px] font-semibold text-ink">{money(item.value, currency)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="card p-4">
          <h2 className="text-[14px] font-semibold">{t('admin.chart')}</h2>
          <div className="mt-3 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthly.map((row) => ({ ...row, label: formatMonth(row.month, locale) }))} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E5E7EB', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="signups" name={t('admin.chart.signups')} fill="#4F46E5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="enrollments" name={t('admin.chart.enrollments')} fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <h2 className="text-[14px] font-semibold">{t('admin.topCourses')}</h2>
          </div>
          <ul className="divide-y divide-surface-line">
            {data.topCourses.slice(0, 5).map((course, index) => (
              <li key={course.id} className="flex items-center gap-2.5 px-4 py-2.5">
                <span className="num w-4 text-[12px] font-bold text-ink-faint">{index + 1}</span>
                <CourseCover
                  course={{ title: course.title, thumbnail: null, category: { name: '' }, id: course.id }}
                  className="w-[52px] shrink-0"
                  rounded="rounded-md"
                />
                <div className="min-w-0 flex-1">
                  <Link to={`/courses/${course.slug}`} className="line-clamp-1 text-[12.5px] font-medium text-ink hover:text-brand">
                    <MixedValue text={course.title} />
                  </Link>
                  <div className="flex items-center gap-2 text-[11px] text-ink-faint">
                    <span>{t('course.studentsCount', { count: course.studentsCount, noun: arNoun(course.studentsCount, 'student') })}</span>
                    {course.ratingCount ? <Stars value={course.ratingAverage} size={10} /> : null}
                  </div>
                </div>
                <ArrowUpRight size={13} className="text-ink-faint" />
              </li>
            ))}
            {!data.topCourses.length ? <li className="px-4 py-6 text-center text-[12.5px] text-ink-mute">{t('common.empty')}</li> : null}
          </ul>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <h2 className="text-[14px] font-semibold">{t('admin.users.title')}</h2>
          <span className="text-[11.5px] text-ink-faint">
            {t('common.results', { count: data.users.total, noun: arNoun(data.users.total, 'result') })}
          </span>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>{t('admin.users.role')}</Th>
              <Th className="w-28">{t('checkout.total')}</Th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(data.users.byRole).map(([role, count]) => (
              <tr key={role}>
                <Td>{t(`admin.users.role.${role}` as 'admin.users.role.student')}</Td>
                <Td className="num w-28">{num(count)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
