import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowUpRight, ClipboardList, Star, TrendingUp, Users, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { dashboards, teaching } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, ErrorState, Progress, Skeleton, Stars, Table, Td, Th } from '../../components/ui';
import { CourseCover } from '../../components/CourseCard';
import { formatDate, formatMonth, money, num } from '../../lib/format';
import { arNoun } from '../../lib/plural';

export function InstructorDashboardPage() {
  const { t, locale } = useI18n();
  const dashboard = useQuery({ queryKey: ['dash', 'instructor'], queryFn: dashboards.instructor });
  const waiting = useQuery({
    queryKey: ['submissions', 'waiting'],
    queryFn: () => teaching.submissionsWaiting(),
  });
  const sessions = useQuery({ queryKey: ['live', 'mine'], queryFn: teaching.myLiveSessions });

  if (dashboard.isLoading) return <Skeleton className="h-64 w-full" />;
  if (dashboard.isError || !dashboard.data) return <ErrorState message={t('common.error')} onRetry={() => dashboard.refetch()} />;

  const data = dashboard.data;
  const thisMonth = data.monthly[data.monthly.length - 1];
  const currency = data.perCourse[0]?.currency ?? 'EGP';
  const nextSession = sessions.data?.data?.[0];

  const kpis = [
    { label: t('instructor.kpi.students'), value: num(data.students), icon: Users, tone: 'bg-brand-soft text-brand' },
    {
      label: t('instructor.kpi.rating'),
      value: data.rating.count ? data.rating.average.toFixed(1) : '—',
      sub: data.rating.count ? `${num(data.rating.count)} ${t('course.reviews')}` : undefined,
      icon: Star,
      tone: 'bg-accent-soft text-warning',
    },
    { label: t('instructor.kpi.revenue'), value: money(thisMonth?.revenue ?? 0, currency), icon: TrendingUp, tone: 'bg-success-soft text-success' },
    {
      label: t('instructor.kpi.balance'),
      value: money(data.earnings[0]?.available ?? 0, data.earnings[0]?.currency ?? currency),
      icon: Wallet,
      tone: 'bg-surface text-ink-soft',
    },
  ];

  return (
    <div className="animate-fade-up space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="card p-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-ink-mute">{kpi.label}</span>
              <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${kpi.tone}`}>
                <kpi.icon size={15} />
              </span>
            </div>
            <p className="num mt-2 text-[22px] font-bold text-ink">{kpi.value}</p>
            {kpi.sub ? <p className="text-[11.5px] text-ink-faint">{kpi.sub}</p> : null}
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">{t('instructor.revenueChart')}</h2>
            <Badge tone="neutral">{currency}</Badge>
          </div>
          <div className="mt-3 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthly.map((row) => ({ ...row, label: formatMonth(row.month, locale) }))} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="revenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4F46E5" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#4F46E5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #E5E7EB', fontSize: 12 }}
                  formatter={(value: number, name) => [name === 'revenue' ? money(value, currency) : num(value), name === 'revenue' ? t('instructor.kpi.revenue') : t('admin.kpi.enrollments')]}
                />
                <Area type="monotone" dataKey="revenue" stroke="#4F46E5" strokeWidth={2} fill="url(#revenue)" />
                <Area type="monotone" dataKey="enrollments" stroke="#F59E0B" strokeWidth={2} fillOpacity={0} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-4">
            <h2 className="text-[14px] font-semibold">{t('instructor.attention')}</h2>
            <ul className="mt-2 space-y-2 text-[12.5px]">
              <li className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5">
                <ClipboardList size={15} className="text-brand" />
                <span className="flex-1 text-ink-soft">{t('instructor.attention.submissions', { count: waiting.data?.meta.total ?? 0, noun: arNoun(waiting.data?.meta.total ?? 0, 'submission') })}</span>
                <span className="num font-semibold text-ink">{waiting.data?.meta.total ?? 0}</span>
              </li>
              {Object.entries(data.courses.byStatus)
                .filter(([status]) => status === 'draft' || status === 'pending_review')
                .map(([status, count]) => (
                  <li key={status} className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5">
                    <ClipboardList size={15} className="text-warning" />
                    <span className="flex-1 text-ink-soft">{t(`instructor.courses.tabs.${status}` as 'instructor.courses.tabs.draft')}</span>
                    <span className="num font-semibold text-ink">{count}</span>
                  </li>
                ))}
              {nextSession ? (
                <li className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5">
                  <Star size={15} className="text-accent" />
                  <span dir="auto" className="flex-1 truncate text-ink-soft">{nextSession.title}</span>
                  <span className="text-[11px] text-ink-faint">{formatDate(nextSession.startsAt, locale)}</span>
                </li>
              ) : null}
            </ul>
            <Link to="/instructor/courses" className="mt-3 flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
              {t('instructor.courses.title')} <ArrowUpRight size={13} />
            </Link>
          </div>

          <div className="card p-4">
            <h2 className="text-[14px] font-semibold">{t('instructor.coursesByStatus')}</h2>
            <div className="mt-2 space-y-2">
              {Object.entries(data.courses.byStatus).map(([status, count]) => (
                <div key={status} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 truncate text-[11.5px] text-ink-mute">
                    {t(`instructor.courses.tabs.${status}` as 'instructor.courses.tabs.draft')}
                  </span>
                  <Progress value={(count / Math.max(1, data.courses.total)) * 100} className="flex-1" />
                  <span className="num w-4 text-end text-[11px] text-ink-faint">{count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="text-[14px] font-semibold">{t('instructor.perCourse')}</h2>
          <Link to="/instructor/courses">
            <Button variant="ghost" size="sm">
              {t('common.seeAll')}
            </Button>
          </Link>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>{t('instructor.courses.course')}</Th>
              <Th>{t('instructor.courses.status')}</Th>
              <Th className="text-end">{t('instructor.courses.students')}</Th>
              <Th className="text-end">{t('instructor.courses.rating')}</Th>
              <Th className="text-end">{t('instructor.kpi.revenue')}</Th>
            </tr>
          </thead>
          <tbody>
            {data.perCourse.map((course) => (
              <tr key={course.id} className="row-hover">
                <Td>
                  <Link to={`/courses/${course.slug}`} className="flex items-center gap-2.5">
                    <CourseCover
                      course={{ title: course.title, thumbnail: null, category: { name: '' }, id: course.id }}
                      className="w-[64px] shrink-0"
                      rounded="rounded-md"
                    />
                    <span dir="auto" className="line-clamp-2 max-w-[280px] text-[13px] font-medium text-ink">{course.title}</span>
                  </Link>
                </Td>
                <Td>
                  <Badge tone={course.status === 'published' ? 'success' : course.status === 'rejected' ? 'danger' : 'neutral'}>
                    {t(`instructor.courses.tabs.${course.status}` as 'instructor.courses.tabs.published')}
                  </Badge>
                </Td>
                <Td className="num text-end">{num(course.studentsCount)}</Td>
                <Td className="text-end">
                  {course.ratingCount ? <Stars value={course.ratingAverage} size={12} /> : <span className="text-ink-faint">—</span>}
                </Td>
                <Td dir="ltr" className="num text-end font-medium text-ink">{money(course.revenue, course.currency)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>

      <div className="card p-4">
        <h2 className="text-[14px] font-semibold">{t('instructor.recentEnrollments')}</h2>
        <ul className="mt-2 divide-y divide-surface-line">
          {data.recentEnrollments.slice(0, 6).map((enrollment) => (
            <li key={enrollment.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={enrollment.studentName} src={enrollment.studentAvatar} size={30} />
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate text-[12.5px] font-medium text-ink">{enrollment.studentName}</p>
                <p className="truncate text-[11.5px] text-ink-mute">{enrollment.courseTitle}</p>
              </div>
              <div className="w-24">
                <Progress value={enrollment.progressPercent} />
              </div>
              <span className="w-20 text-end text-[11px] text-ink-faint">{formatDate(enrollment.enrolledAt, locale)}</span>
            </li>
          ))}
          {!data.recentEnrollments.length ? <li className="py-4 text-center text-[12.5px] text-ink-mute">{t('common.empty')}</li> : null}
        </ul>
      </div>
    </div>
  );
}
