import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarDays, Clock, Link2, Play, Save, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { liveSessions } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, Skeleton, Table, Td, Th, useToast } from '../../components/ui';
import { formatDateTime, relative } from '../../lib/format';

export function LiveSessionAttendancePage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);

  const session = useQuery({ queryKey: ['live', 'session', id], queryFn: () => liveSessions.get(id) });
  const attendance = useQuery({ queryKey: ['live', 'attendance', id], queryFn: () => liveSessions.attendance(id, { limit: 50 }) });

  const saveRecording = useMutation({
    mutationFn: (url: string) => liveSessions.update(id, { recordingUrl: url }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['live'] });
      toast(t('instructor.attendance.recordingSaved'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  if (session.isLoading || attendance.isLoading) return <Skeleton className="h-80 w-full" />;
  if (session.isError || !session.data) {
    return <ErrorState message={t('common.error')} onRetry={() => session.refetch()} retryLabel={t('common.retry')} />;
  }

  const data = session.data;
  const summary = attendance.data?.summary;
  const rows = attendance.data?.data ?? [];
  const statusLabel = data.status === 'ended' ? t('instructor.attendance.ended') : data.status === 'live' ? t('instructor.live.now') : data.status === 'cancelled' ? t('instructor.live.cancelledShort') : t('instructor.attendance.scheduled');

  return (
    <div className="animate-fade-up mx-auto max-w-[1180px]">
      <Link to="/instructor/live" className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.live.title')}
      </Link>

      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 dir="auto" className="text-[20px] font-bold">{data.title}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-mute">
            <span className="num inline-flex items-center gap-1">
              <CalendarDays size={12} /> {formatDateTime(data.startsAt, locale)}
            </span>
            <span className="num inline-flex items-center gap-1">
              <Clock size={12} /> {data.durationMinutes} {t('common.min')}
            </span>
            <span dir="auto">{data.course?.title}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={data.status === 'ended' ? 'neutral' : data.status === 'live' ? 'danger' : 'brand'}>{statusLabel}</Badge>
          {data.status !== 'ended' && data.status !== 'cancelled' ? (
            <a href={`/instructor/live/${data.id}/join`} className="hidden" aria-hidden="true" />
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-3 p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Users size={17} />
          </span>
          <div>
            <p className="num text-[19px] font-bold leading-tight text-ink">{summary?.joined ?? 0}</p>
            <p className="text-[11.5px] text-ink-mute">{t('instructor.attendance.joined')}</p>
          </div>
        </div>
        <div className="card flex items-center gap-3 p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-ink-soft">
            <Users size={17} />
          </span>
          <div>
            <p className="num text-[19px] font-bold leading-tight text-ink">{summary?.enrolled ?? 0}</p>
            <p className="text-[11.5px] text-ink-mute">{t('instructor.attendance.enrolled')}</p>
          </div>
        </div>
        <div className="card flex items-center gap-3 p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-success/10 text-success">
            <Play size={17} />
          </span>
          <div>
            <p className="num text-[19px] font-bold leading-tight text-ink">{summary?.rate ?? 0}%</p>
            <p className="text-[11.5px] text-ink-mute">{t('instructor.attendance.rate')}</p>
          </div>
        </div>
      </div>

      <section className="card mt-3 overflow-hidden">
        <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
          <h2 className="text-[13.5px] font-semibold">{t('instructor.attendance.attendees')}</h2>
          <span className="num text-[11.5px] text-ink-faint">{rows.length}</span>
        </div>
        {rows.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={<Users size={22} />} title={t('instructor.attendance.empty')} body={t('instructor.attendance.emptyHint')} />
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('instructor.review.student')}</Th>
                <Th>{t('instructor.attendance.first')}</Th>
                <Th>{t('instructor.attendance.last')}</Th>
                <Th className="w-[90px]">{t('instructor.attendance.joins')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.user.id} className="transition hover:bg-surface/60">
                  <Td>
                    <div className="flex items-center gap-2">
                      <Avatar name={row.user.userName} src={row.user.avatar ?? undefined} size={28} />
                      <div className="min-w-0">
                        <p dir="auto" className="text-[12.5px] font-medium text-ink">{row.user.userName}</p>
                        <p className="truncate text-[11px] text-ink-faint" dir="ltr">
                          {row.user.email}
                        </p>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <span className="num text-[11.5px] text-ink-soft">{formatDateTime(row.firstJoinedAt, locale)}</span>
                  </Td>
                  <Td>
                    <span className="num text-[11.5px] text-ink-soft">{formatDateTime(row.lastJoinedAt, locale)}</span>
                  </Td>
                  <Td>
                    <span className="num text-[12px] font-medium text-ink">{row.joins}</span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section className="card mt-3 p-4">
        <h2 className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold">
          <Link2 size={15} /> {t('instructor.attendance.recording')}
        </h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[280px] flex-1">
          <Field label={t('instructor.attendance.recordingUrl')} hint={t('instructor.attendance.recordingHint')}>
            <Input
              dir="ltr"
              value={recordingUrl ?? data.recordingUrl ?? ''}
              onChange={(event) => setRecordingUrl(event.target.value)}
              placeholder="https://..."
            />
          </Field>
          </div>
          <Button
            loading={saveRecording.isPending}
            onClick={() => saveRecording.mutate((recordingUrl ?? data.recordingUrl ?? '').trim())}
          >
            <Save size={14} /> {t('common.save')}
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-ink-faint">{t('instructor.attendance.recordingNote')}</p>
      </section>

      <p className="mt-2 text-[11px] text-ink-faint">{relative(data.startsAt, locale)}</p>
    </div>
  );
}
