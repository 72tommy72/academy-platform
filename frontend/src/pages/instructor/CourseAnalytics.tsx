import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ClipboardCheck, Star, TrendingUp, Users, Video } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { analytics, catalog } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, ErrorState, Progress, Select, Skeleton, Table, Td, Th, cx } from '../../components/ui';
import { formatDateTime, formatMonth, money, num } from '../../lib/format';
import { arNoun } from '../../lib/plural';

export function CourseAnalyticsPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [refreshKey, setRefreshKey] = useState(0);

  const courses = useQuery({ queryKey: ['courses', 'mine', 'all'], queryFn: () => catalog.mine({ limit: 50 }) });
  const query = useQuery({
    queryKey: ['analytics', 'course', id, refreshKey],
    queryFn: () => analytics.course(id, refreshKey > 0),
    enabled: !!id,
  });

  const data = query.data;
  const monthly = useMemo(
    () =>
      (data?.monthly ?? []).map((row) => ({
        ...row,
        label: formatMonth(row.month, locale),
      })),
    [data, locale],
  );

  if (query.isLoading) return <Skeleton className="h-80 w-full" />;
  if (query.isError || !data) {
    return <ErrorState message={t('common.error')} onRetry={() => query.refetch()} retryLabel={t('common.retry')} />;
  }

  const students = data.students;
  const stageLabel: Record<string, string> = {
    enrolled: t('instructor.analytics.stage.enrolled'),
    started: t('instructor.analytics.stage.started'),
    progress_25: t('instructor.analytics.stage.p25'),
    progress_50: t('instructor.analytics.stage.p50'),
    progress_75: t('instructor.analytics.stage.p75'),
    completed: t('instructor.analytics.stage.completed'),
  };

  const kpis = [
    { value: num(students.enrolled), label: t('instructor.analytics.enrolled'), foot: `+${num(students.newLast30Days)} ${t('instructor.analytics.in30')}` },
    { value: num(students.activeLast7Days), label: t('instructor.analytics.activeShort'), foot: `${num(students.activeLast30Days)} ${t('instructor.analytics.in30')}` },
    { value: `${num(students.completionRate)}%`, label: t('instructor.analytics.completionRate'), foot: `${num(students.completed)} ${t('instructor.analytics.completed')}` },
    { value: `${num(students.averageProgress)}%`, label: t('instructor.analytics.avgProgress') },
    {
      value: students.averageDaysToComplete === null ? '—' : `${num(students.averageDaysToComplete)} ${t('instructor.analytics.days')}`,
      label: t('instructor.analytics.daysToComplete'),
    },
  ];

  return (
    <div className="animate-fade-up mx-auto max-w-[1440px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/instructor/analytics" className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
            <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.analytics.title')}
          </Link>
          <h1 dir="auto" className="mt-1 text-[20px] font-bold">{data.course.title}</h1>
          <p className="num text-[11.5px] text-ink-faint">
            {t('instructor.analytics.generatedAt')} {formatDateTime(data.generatedAt, locale)} · {t('instructor.analytics.fiveMinutes')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            className="w-[240px]"
            value={id}
            onChange={(event) => navigate(`/instructor/analytics/${event.target.value}`)}
            aria-label={t('instructor.analytics.course')}
          >
            {(courses.data?.data ?? []).map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </Select>
          <Button variant="secondary" size="sm" loading={query.isFetching} onClick={() => setRefreshKey((key) => key + 1)}>
            {t('instructor.analytics.refresh')}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="card p-3.5">
            <p className="num text-[21px] font-bold leading-tight text-ink">{kpi.value}</p>
            <p className="text-[11.5px] text-ink-mute">{kpi.label}</p>
            {kpi.foot ? <p className="num mt-0.5 text-[10.5px] text-ink-faint">{kpi.foot}</p> : null}
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-[13.5px] font-semibold">
            <TrendingUp size={15} /> {t('instructor.analytics.funnel')}
          </h2>
          <ul className="space-y-2">
            {data.funnel.map((stage) => (
              <li key={stage.stage} className="flex items-center gap-2.5">
                <span className="w-[86px] shrink-0 text-[11.5px] text-ink-soft">{stageLabel[stage.stage] ?? stage.stage}</span>
                <div className="h-4 flex-1 overflow-hidden rounded-md bg-surface">
                  <div
                    className="flex h-full items-center justify-end rounded-md bg-brand/80 px-1.5"
                    style={{ width: `${Math.max(stage.rate, stage.students ? 6 : 0)}%` }}
                  >
                    <span className="num text-[10px] font-semibold text-white">{stage.students}</span>
                  </div>
                </div>
                <span className="num w-[46px] shrink-0 text-end text-[11px] text-ink-faint">{num(stage.rate)}%</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-4">
          <h2 className="mb-3 text-[13.5px] font-semibold">{t('instructor.analytics.monthly')}</h2>
          <div className="h-[190px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthly} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
                <defs>
                  <linearGradient id="enroll" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4F46E5" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#4F46E5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#8A8F98' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#8A8F98' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 10, border: '1px solid #E6E8EC' }} />
                <Area type="monotone" dataKey="enrollments" name={t('instructor.analytics.enrollments')} stroke="#4F46E5" strokeWidth={2} fill="url(#enroll)" />
                <Area type="monotone" dataKey="completions" name={t('instructor.analytics.completions')} stroke="#16A34A" strokeWidth={2} fill="transparent" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex items-center gap-3 text-[10.5px] text-ink-faint">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-brand" /> {t('instructor.analytics.enrollments')}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-success" /> {t('instructor.analytics.completions')}</span>
          </div>
        </section>
      </div>

      <section className="card mt-3 p-4">
        <h2 className="mb-1 text-[13.5px] font-semibold">{t('instructor.analytics.lessons')}</h2>
        <p className="mb-3 text-[11px] text-ink-faint">{t('instructor.analytics.lessonsHint')}</p>
        {data.lessons.length === 0 ? (
          <p className="text-[12px] text-ink-mute">{t('instructor.analytics.noLessons')}</p>
        ) : (
          <ul className="space-y-1.5">
            {data.lessons.map((lesson) => (
              <li key={lesson.id} className="flex items-center gap-2">
                <span className="num w-[22px] shrink-0 text-[10.5px] text-ink-faint">{lesson.position}</span>
                <span className="w-[190px] shrink-0 truncate text-[11.5px] text-ink" title={lesson.title}>
                  {lesson.title}
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface">
                  <div className="h-full rounded-full bg-brand/70" style={{ width: `${Math.min(100, lesson.completionRate)}%` }} />
                </div>
                <span className="num w-[42px] shrink-0 text-end text-[11px] text-ink-soft">{num(lesson.completionRate)}%</span>
                {lesson.stoppedHere ? (
                  <Badge tone="warning" className="shrink-0">
                    {num(lesson.stoppedHere)} {t('instructor.analytics.stopped')}
                  </Badge>
                ) : (
                  <span className="w-[92px] shrink-0" />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="border-b border-surface-line px-4 py-2.5">
            <h2 className="text-[13.5px] font-semibold">{t('instructor.analytics.quizzes')}</h2>
          </div>
          {data.quizzes.length === 0 ? (
            <p className="p-4 text-[12px] text-ink-mute">{t('instructor.analytics.noQuizzes')}</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t('instructor.analytics.quiz')}</Th>
                  <Th className="w-[80px]">{t('instructor.analytics.attempts')}</Th>
                  <Th className="w-[80px]">{t('instructor.analytics.passRate')}</Th>
                  <Th className="w-[80px]">{t('instructor.analytics.avgScore')}</Th>
                  <Th className="w-[80px]">{t('instructor.analytics.avgAttempts')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.quizzes.map((quiz) => (
                  <tr key={quiz.lessonId}>
                    <Td>
                      <p dir="auto" className="truncate text-[12px] text-ink" title={quiz.title}>{quiz.title}</p>
                      {quiz.questions.length ? (
                        <p className="truncate text-[10.5px] text-ink-faint" title={quiz.questions[0].prompt}>
                          {t('instructor.analytics.hardest')}: {quiz.questions[0].prompt} ({num(quiz.questions[0].correctRate)}%)
                        </p>
                      ) : null}
                    </Td>
                    <Td><span className="num text-[11.5px]">{num(quiz.attempts)}</span></Td>
                    <Td><span className="num text-[11.5px] text-ink-soft">{num(quiz.passRate)}%</span></Td>
                    <Td><span className="num text-[11.5px] text-ink-soft">{quiz.averageScore === null ? '—' : num(quiz.averageScore)}</span></Td>
                    <Td><span className="num text-[11.5px] text-ink-soft">{quiz.averageAttempts === null ? '—' : quiz.averageAttempts}</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-surface-line px-4 py-2.5">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <ClipboardCheck size={14} /> {t('instructor.analytics.assignments')}
            </h2>
          </div>
          {data.assignments.length === 0 ? (
            <p className="p-4 text-[12px] text-ink-mute">{t('instructor.analytics.noAssignments')}</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t('instructor.analytics.assignment')}</Th>
                  <Th className="w-[70px]">{t('instructor.analytics.submissions')}</Th>
                  <Th className="w-[70px]">{t('instructor.analytics.waitingShort')}</Th>
                  <Th className="w-[70px]">{t('instructor.analytics.passed')}</Th>
                  <Th className="w-[80px]">{t('instructor.analytics.avgReview')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.assignments.map((row) => (
                  <tr key={row.lessonId}>
                    <Td><p dir="auto" className="truncate text-[12px] text-ink" title={row.title}>{row.title}</p></Td>
                    <Td><span className="num text-[11.5px]">{num(row.submissions)}</span></Td>
                    <Td>{row.pendingReviews ? <Badge tone="warning">{num(row.pendingReviews)}</Badge> : <span className="text-[11px] text-ink-faint">—</span>}</Td>
                    <Td><span className="num text-[11.5px] text-ink-soft">{num(row.passed)}</span></Td>
                    <Td><span className="num text-[11.5px] text-ink-soft">{row.averageReviewHours === null ? '—' : `${num(row.averageReviewHours)} ${t('common.hour')}`}</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </section>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-1 flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Video size={15} /> {t('instructor.analytics.liveTitle')}
          </h2>
          <p className="num mb-3 text-[11.5px] text-ink-mute">
            {num(data.live.held)} {t('instructor.analytics.held')} · {num(data.live.upcoming)} {t('instructor.analytics.upcoming')}
            {data.live.averageAttendanceRate !== null ? ` · ${num(data.live.averageAttendanceRate)}% ${t('instructor.analytics.avgAttendance')}` : ''}
          </p>
          {data.live.sessions.length === 0 ? (
            <p className="text-[12px] text-ink-mute">{t('instructor.analytics.noLive')}</p>
          ) : (
            <div className="h-[170px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.live.sessions.slice(-10)} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" vertical={false} />
                  <XAxis dataKey="title" tick={{ fontSize: 9, fill: '#8A8F98' }} axisLine={false} tickLine={false} interval={0} height={40} />
                  <YAxis tick={{ fontSize: 10, fill: '#8A8F98' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ fontSize: 11, borderRadius: 10, border: '1px solid #E6E8EC' }} />
                  <Bar dataKey="attended" name={t('instructor.analytics.attended')} radius={[4, 4, 0, 0]}>
                    {data.live.sessions.slice(-10).map((session) => (
                      <Cell key={session.id} fill="#4F46E5" />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card p-4">
          <h2 className="mb-1 flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Star size={15} className="text-warning" /> {t('instructor.analytics.reviews')}
          </h2>
          <p className="num mb-3 text-[11.5px] text-ink-mute">
            {data.reviews.average === null ? t('instructor.analytics.noReviews') : `${data.reviews.average} · ${num(data.reviews.count)} ${t('instructor.analytics.ratings')}`}
          </p>
          <ul className="space-y-1.5">
            {data.reviews.distribution.map((row) => {
              const total = data.reviews.count || 1;
              return (
                <li key={row.rating} className="flex items-center gap-2">
                  <span className="num w-[26px] text-[11px] text-ink-soft">{row.rating}★</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface">
                    <div className={cx('h-full rounded-full', row.rating >= 4 ? 'bg-success' : row.rating === 3 ? 'bg-warning' : 'bg-danger')} style={{ width: `${(row.count / total) * 100}%` }} />
                  </div>
                  <span className="num w-[30px] text-end text-[10.5px] text-ink-faint">{num(row.count)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <section className="card mt-3 overflow-hidden">
        <div className="border-b border-surface-line px-4 py-2.5">
          <h2 className="text-[13.5px] font-semibold">{t('instructor.analytics.revenue')}</h2>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>{t('instructor.analytics.month')}</Th>
              <Th className="w-[90px]">{t('instructor.analytics.sales')}</Th>
              <Th className="w-[120px]">{t('instructor.analytics.revenueShort')}</Th>
              <Th className="w-[120px]">{t('instructor.analytics.earnings')}</Th>
            </tr>
          </thead>
          <tbody>
            {[...data.monthly].reverse().slice(0, 6).map((row) => (
              <tr key={row.month}>
                <Td><span className="num text-[12px]">{formatMonth(row.month, locale)}</span></Td>
                <Td><span className="num text-[11.5px] text-ink-soft">{num(row.sales)}</span></Td>
                <Td><span className="num text-[11.5px]">{money(row.revenue, data.course.currency)}</span></Td>
                <Td><span className="num text-[11.5px] text-success">{money(row.earnings, data.course.currency)}</span></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <div className="mt-3 flex items-center gap-2 text-[11px] text-ink-faint">
        <Users size={12} /> {t('instructor.analytics.footer', { n: students.viaSubscription, noun: arNoun(students.viaSubscription, 'student') })}
        <Progress value={students.averageProgress} className="ms-2 w-24" />
      </div>
    </div>
  );
}
