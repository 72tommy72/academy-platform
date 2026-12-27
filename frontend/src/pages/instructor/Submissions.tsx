import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Clock, FileText, Inbox, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { catalog, submissions as submissionsApi, type SubmissionStatus } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  MixedValue,
  Select,
  Skeleton,
  Table,
  Td,
  Th,
} from '../../components/ui';
import { formatDateTime, relative } from '../../lib/format';

const statusTone = (status: string) => (status === 'passed' ? 'success' : status === 'needs_revision' ? 'warning' : 'brand');

export function InstructorSubmissionsPage() {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<SubmissionStatus>('submitted');
  const [courseId, setCourseId] = useState('');
  const [search, setSearch] = useState('');

  const courses = useQuery({ queryKey: ['courses', 'mine', 'all'], queryFn: () => catalog.mine({ limit: 50 }) });
  const queue = useQuery({
    queryKey: ['submissions-queue', status, courseId],
    queryFn: () => submissionsApi.list({ status, courseId: courseId || undefined, limit: 50 }),
  });

  const all = useQuery({ queryKey: ['submissions-queue', 'stats'], queryFn: () => submissionsApi.list({ limit: 100 }) });
  const stats = (() => {
    const list = all.data?.data ?? [];
    const waiting = list.filter((row) => row.status === 'submitted');
    const oldest = waiting.reduce<string | null>((acc, row) => (!acc || row.createdAt < acc ? row.createdAt : acc), null);
    return {
      waiting: waiting.length,
      oldest,
      approved: list.filter((row) => row.status === 'passed').length,
      revision: list.filter((row) => row.status === 'needs_revision').length,
    };
  })();

  const rows = (queue.data?.data ?? []).filter((row) => {
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return `${row.student?.userName ?? ''} ${row.course?.title ?? ''} ${row.lesson?.title ?? ''}`.toLowerCase().includes(needle);
  });
  // Oldest first: the queue is a promise to students, so whoever waited longest is at the top.
  const sorted = [...rows].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));

  const statusLabel = (value: string) =>
    value === 'passed' ? t('assignment.passed') : value === 'needs_revision' ? t('assignment.needsRevision') : t('assignment.waiting');

  return (
    <div className="animate-fade-up mx-auto max-w-[1280px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold sm:text-[22px]">{t('instructor.review.title')}</h1>
          <p className="text-[12px] text-ink-mute">{t('instructor.review.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute inset-y-0 end-2.5 my-auto text-ink-faint" />
            <Input
              className="w-[240px] pe-8"
              placeholder={t('instructor.review.search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select className="w-[200px]" value={courseId} onChange={(event) => setCourseId(event.target.value)} aria-label={t('instructor.review.course')}>
            <option value="">{t('instructor.review.allCourses')}</option>
            {(courses.data?.data ?? []).map((course) => (
              <option key={course.id} value={course.id}>
                {'\u200F'}{course.title}
              </option>
            ))}
          </Select>
          <Select
            className="w-[170px]"
            value={status}
            onChange={(event) => setStatus(event.target.value as SubmissionStatus)}
            aria-label={t('instructor.review.status')}
          >
            <option value="submitted">{t('assignment.waiting')}</option>
            <option value="passed">{t('assignment.passed')}</option>
            <option value="needs_revision">{t('assignment.needsRevision')}</option>
          </Select>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-3 p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Inbox size={17} />
          </span>
          <div>
            <p className="num text-[19px] font-bold leading-tight text-ink">{stats.waiting}</p>
            <p className="text-[11.5px] text-ink-mute">{t('instructor.review.statWaiting')}</p>
          </div>
        </div>
        <div className="card flex items-center gap-3 p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning/10 text-warning">
            <Clock size={17} />
          </span>
          <div>
            <p className="text-[15px] font-bold leading-tight text-ink">{stats.oldest ? relative(stats.oldest, locale) : t('instructor.review.nothingWaiting')}</p>
            <p className="text-[11.5px] text-ink-mute">{t('instructor.review.statOldest')}</p>
          </div>
        </div>
        <div className="card flex items-center gap-3 p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-success/10 text-success">
            <CheckCircle2 size={17} />
          </span>
          <div>
            <p className="num text-[19px] font-bold leading-tight text-ink">{stats.approved}</p>
            <p className="text-[11.5px] text-ink-mute">
              {t('instructor.review.statApproved')}
              <span className="num"> · {stats.revision} </span>
              {t('instructor.review.statRevision')}
            </p>
          </div>
        </div>
      </div>

      <div className="card mt-3 overflow-hidden">
        {queue.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : queue.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => queue.refetch()} retryLabel={t('common.retry')} />
          </div>
        ) : sorted.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Inbox size={22} />}
              title={status === 'submitted' ? t('instructor.review.empty') : t('instructor.review.emptyAll')}
              body={status === 'submitted' ? t('instructor.review.emptyHint') : undefined}
            />
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('instructor.review.student')}</Th>
                <Th>{t('instructor.review.assignment')}</Th>
                <Th className="w-[80px]">{t('instructor.review.version')}</Th>
                <Th className="w-[170px]">{t('instructor.review.submitted')}</Th>
                <Th className="w-[130px]">{t('instructor.review.waiting')}</Th>
                <Th className="w-[110px]" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr key={row.id} className="transition hover:bg-surface/60">
                  <Td>
                    <div className="flex items-center gap-2">
                      <span
                        className={
                          row.status === 'submitted'
                            ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-brand'
                            : row.status === 'passed'
                              ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-success'
                              : 'h-1.5 w-1.5 shrink-0 rounded-full bg-warning'
                        }
                      />
                      <Avatar name={row.student?.userName ?? ''} src={row.student?.avatar ?? undefined} size={28} />
                      <span className="text-[12.5px] font-medium text-ink">{row.student?.userName ?? '—'}</span>
                    </div>
                  </Td>
                  <Td>
                    <p className="text-[12.5px] text-ink"><MixedValue text={row.lesson?.title ?? '—'} /></p>
                    <p className="truncate text-[11px] text-ink-faint"><MixedValue text={row.course?.title ?? ''} /></p>
                  </Td>
                  <Td>
                    <span className="num text-[12px] text-ink-soft">#{row.attempt}</span>
                  </Td>
                  <Td>
                    <span className="num text-[11.5px] text-ink-soft">{formatDateTime(row.createdAt, locale)}</span>
                  </Td>
                  <Td>
                    {row.status === 'submitted' ? (
                      <Badge tone={Date.now() - new Date(row.createdAt).getTime() > 72 * 3600e3 ? 'danger' : 'warning'}>
                        {relative(row.createdAt, locale)}
                      </Badge>
                    ) : (
                      <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                    )}
                  </Td>
                  <Td>
                    <Link to={`/instructor/submissions/${row.id}`}>
                      <Button size="sm" variant={row.status === 'submitted' ? 'primary' : 'secondary'}>
                        <FileText size={13} /> {row.status === 'submitted' ? t('review.review') : t('instructor.review.open')}
                      </Button>
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>

      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-ink-faint">
        <ArrowRight size={12} className="rtl:rotate-180" /> {t('instructor.review.order')}
      </p>
    </div>
  );
}
