import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarClock, CalendarPlus, Clock, ExternalLink, Radio, Video } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { learning, liveSessions, type LiveSession } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton, Tabs, useToast } from '../components/ui';
import { CourseCover, assignCovers } from '../components/CourseCard';
import { formatDate, formatDateTime, relative } from '../lib/format';

function providerLabel(provider: string) {
  return provider === 'zoom' ? 'Zoom' : provider === 'jitsi' ? 'Jitsi' : 'Link';
}

/** Scheduled / live now / ended / cancelled, from the API's own status. */
function statusChip(session: LiveSession, t: (k: 'live.scheduled' | 'live.liveNow' | 'live.ended' | 'live.cancelled') => string) {
  if (session.cancelledAt || session.status === 'cancelled') return <Badge tone="danger">{t('live.cancelled')}</Badge>;
  if (session.status === 'live') {
    return (
      <Badge tone="danger">
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger opacity-75" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-danger" />
        </span>
        {t('live.liveNow')}
      </Badge>
    );
  }
  if (session.status === 'ended' || new Date(session.endsAt).getTime() < Date.now()) return <Badge tone="neutral">{t('live.ended')}</Badge>;
  return <Badge tone="brand">{t('live.scheduled')}</Badge>;
}

function dayKey(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function SessionCard({ session, past, photo }: { session: LiveSession; past?: boolean; photo?: string }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const join = useMutation({
    mutationFn: () => liveSessions.join(session.id),
    onSuccess: (data) => {
      const url = typeof data === 'string' ? data : (data as { joinUrl?: string } | undefined)?.joinUrl;
      if (url) window.open(url, '_blank', 'noreferrer');
      else toast(t('common.error'), 'danger');
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const facts = (
    <>
      <span className="flex items-center gap-1">
        <CalendarClock size={12} /> {formatDateTime(session.startsAt, locale)}
      </span>
      <span className="num flex items-center gap-1">
        <Clock size={12} /> {session.durationMinutes} {t('common.min')}
      </span>
      <span className="flex items-center gap-1 font-medium text-ink-mute">
        <Video size={12} /> {providerLabel(session.provider)}
      </span>
    </>
  );

  return (
    <div className="card p-3.5 sm:flex sm:items-center sm:gap-4">
      <div className="flex items-start gap-3 sm:min-w-0 sm:flex-1 sm:items-center">
        <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl sm:h-[88px] sm:w-[156px]">
          <CourseCover
            course={{
              id: session.courseId,
              title: session.course?.title ?? session.title,
              thumbnail: session.course?.thumbnail ?? null,
              category: null,
            }}
            photo={photo}
            rounded="rounded-xl"
            className="h-full w-full"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/live/${session.id}`}
              className="min-w-0 truncate text-[13.5px] font-semibold text-ink hover:text-brand"
            >
              {session.title}
            </Link>
            {statusChip(session, t)}
          </div>
          <p dir="auto" className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-mute">{session.course?.title}</p>
          {session.description ? (
            <p className="mt-1 hidden line-clamp-2 text-[11.5px] leading-relaxed text-ink-soft md:block">
              {session.description}
            </p>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-soft md:hidden">
            {facts}
          </div>
        </div>
      </div>

      <div className="hidden shrink-0 flex-col gap-1.5 border-s border-surface-line ps-5 text-[11.5px] text-ink-soft md:flex">
        {facts}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 sm:mt-0 sm:shrink-0">
        {past ? (
          session.recordingUrl ? (
            <a href={session.recordingUrl} target="_blank" rel="noreferrer">
              <Button size="sm" variant="secondary">
                <ExternalLink size={13} /> {t('live.watchRecording')}
              </Button>
            </a>
          ) : (
            <span className="text-[11px] text-ink-faint">{t('live.noRecording')}</span>
          )
        ) : session.cancelledAt || session.status === 'cancelled' ? (
          <span className="text-[11px] text-ink-faint">{t('live.cancelledBody')}</span>
        ) : session.canJoin ? (
          <Button size="sm" loading={join.isPending} onClick={() => join.mutate()}>
            <Radio size={13} /> {t('live.join')}
          </Button>
        ) : (
          <span className="max-w-[210px] text-[11px] text-ink-faint">
            {t('live.joinHint')} · {relative(session.joinOpensAt, locale)}
          </span>
        )}
        <Link to={`/live/${session.id}`} className="text-[11.5px] font-medium text-brand hover:underline">
          {t('live.details')}
        </Link>
      </div>
    </div>
  );
}

export function LiveSessionsPage() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');

  const upcoming = useQuery({
    queryKey: ['live', 'mine'],
    queryFn: () => liveSessions.mine({ includeCancelled: true, limit: 30 }),
  });

  // Past sessions live per course, so the enrolled courses are asked in turn.
  const enrollments = useQuery({
    queryKey: ['enrollments', 'live'],
    queryFn: () => learning.myEnrollments({ limit: 30 }),
    enabled: tab === 'past',
  });
  const courseIds = (enrollments.data?.data ?? []).map((item) => item.courseId);
  const past = useQuery({
    queryKey: ['live', 'past', courseIds.join(',')],
    queryFn: async () => {
      const pages = await Promise.all(courseIds.map((id) => liveSessions.forCourse(id, { when: 'past', limit: 10 })));
      const all = pages.flatMap((page) => page.data);
      const seen = new Set<string>();
      return all
        .filter((session) => (seen.has(session.id) ? false : seen.add(session.id)))
        .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());
    },
    enabled: tab === 'past' && courseIds.length > 0,
  });

  const sessions = tab === 'upcoming' ? upcoming.data?.data ?? [] : past.data ?? [];
  const loading = tab === 'upcoming' ? upcoming.isLoading : enrollments.isLoading || past.isLoading;
  const failed = tab === 'upcoming' ? upcoming.isError : past.isError;

  const covers = useMemo(
    () =>
      assignCovers(
        sessions.map((session) => ({
          id: session.id,
          title: session.title,
          categoryName: session.course?.title ?? null,
        })),
      ),
    [sessions],
  );

  const groups = useMemo(() => {
    const map = new Map<string, LiveSession[]>();
    for (const session of sessions) {
      const key = dayKey(session.startsAt);
      map.set(key, [...(map.get(key) ?? []), session]);
    }
    return [...map.entries()];
  }, [sessions]);

  return (
    <div className="animate-fade-up">
      <h1 className="text-[20px] sm:text-[24px]">{t('live.title')}</h1>
      <div className="mt-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'upcoming', label: t('live.upcoming') },
            { value: 'past', label: t('live.past') },
          ]}
        />
      </div>

      <div className="mt-4 space-y-4">
        {loading ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-28 w-full" />)
        ) : failed ? (
          <ErrorState message={t('common.error')} onRetry={() => (tab === 'upcoming' ? upcoming.refetch() : past.refetch())} retryLabel={t('common.retry')} />
        ) : groups.length ? (
          groups.map(([key, items]) => (
            <section key={key}>
              <h2 className="mb-2 text-[12px] font-semibold text-ink-soft">{formatDate(items[0].startsAt, locale)}</h2>
              <div className="space-y-2.5">
                {items.map((session) => (
                  <SessionCard key={session.id} session={session} past={tab === 'past'} photo={covers.get(session.id)} />
                ))}
              </div>
            </section>
          ))
        ) : (
          <EmptyState
            title={tab === 'upcoming' ? t('live.emptyUpcoming') : t('live.emptyPast')}
            body={t('live.emptyHint')}
          />
        )}
      </div>
    </div>
  );
}

/** "Starts in 00:42:10" — counted from the API's start time, ticking every second. */
function Countdown({ to }: { to: string }) {
  const { t } = useI18n();
  const [left, setLeft] = useState(() => new Date(to).getTime() - Date.now());
  useEffect(() => {
    const timer = setInterval(() => setLeft(new Date(to).getTime() - Date.now()), 1000);
    return () => clearInterval(timer);
  }, [to]);
  if (left <= 0) return null;
  const total = Math.floor(left / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    <div className="rounded-card border border-brand/20 bg-brand/5 px-3.5 py-2.5">
      <p className="text-[11px] font-medium text-ink-mute">{t('live.startsIn')}</p>
      <p className="num text-[22px] font-bold leading-tight text-brand" dir="ltr">
        {days ? `${days}d ` : ''}
        {pad(hours)}:{pad(minutes)}:{pad(seconds)}
      </p>
    </div>
  );
}

export function LiveSessionDetailPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useQuery({ queryKey: ['live', id], queryFn: () => liveSessions.get(id) });

  const join = useMutation({
    mutationFn: () => liveSessions.join(id),
    onSuccess: (data) => {
      const url = typeof data === 'string' ? data : (data as { joinUrl?: string } | undefined)?.joinUrl;
      if (url) window.open(url, '_blank', 'noreferrer');
      else toast(t('common.error'), 'danger');
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  // A calendar file built from this session's real times, opened by the phone's calendar.
  const calendarHref = useMemo(() => {
    const current = session.data;
    if (!current) return '';
    const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const body = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `UID:${current.id}`,
      `DTSTAMP:${stamp(new Date().toISOString())}`,
      `DTSTART:${stamp(current.startsAt)}`,
      `DTEND:${stamp(current.endsAt)}`,
      `SUMMARY:${current.title}`,
      `DESCRIPTION:${(current.description ?? '').replace(/\n/g, '\\n')}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
  }, [session.data]);

  if (session.isLoading) return <Skeleton className="h-64 w-full" />;
  if (session.isError || !session.data) return <ErrorState message={t('common.error')} onRetry={() => session.refetch()} />;

  const data = session.data;
  const cancelled = !!data.cancelledAt || data.status === 'cancelled';
  const ended = data.status === 'ended' || new Date(data.endsAt).getTime() < Date.now();

  return (
    <div className="animate-fade-up mx-auto max-w-[880px]">
      <Link to="/live" className="text-[12px] font-medium text-brand hover:underline">
        {t('live.title')}
      </Link>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <h1 dir="auto" className="text-[19px] leading-tight sm:text-[22px]">{data.title}</h1>
        {statusChip(data, t)}
      </div>
      {data.course ? (
        <Link to={`/courses/${data.course.slug}`} className="text-[12px] font-medium text-brand hover:underline">
          {data.course.title}
        </Link>
      ) : null}

      {cancelled ? (
        <p className="mt-3 rounded-card border border-danger/20 bg-danger-soft/40 px-3.5 py-2.5 text-[12px] text-danger">
          {t('live.cancelledBody')}
        </p>
      ) : null}

      <div className={`mt-3 grid gap-2.5 ${!cancelled && !ended ? 'sm:grid-cols-2' : ''}`}>
        <div className="card p-3.5">
          <p className="text-[11px] text-ink-mute">{t('live.startsAt')}</p>
          <p className="mt-0.5 text-[13.5px] font-semibold text-ink">{formatDateTime(data.startsAt, locale)}</p>
          <p className="num mt-1 flex items-center gap-1 text-[11.5px] text-ink-soft">
            <Clock size={12} /> {data.durationMinutes} {t('common.min')} · {providerLabel(data.provider)}
          </p>
        </div>
        {!cancelled && !ended ? <Countdown to={data.startsAt} /> : null}
      </div>

      {data.description ? (
        <p className="mt-3 whitespace-pre-line rounded-card border border-surface-line bg-white p-3.5 text-[12.5px] leading-relaxed text-ink-soft">
          {data.description}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!cancelled && !ended ? (
          <>
            <Button loading={join.isPending} disabled={!data.canJoin} onClick={() => join.mutate()}>
              <Radio size={15} /> {t('live.join')}
            </Button>
            <a href={calendarHref} download={`${data.id}.ics`}>
              <Button variant="secondary" size="sm">
                <CalendarPlus size={14} /> {t('live.addToCalendar')}
              </Button>
            </a>
          </>
        ) : null}
        {!cancelled && !ended && !data.canJoin ? (
          <span className="text-[11.5px] text-ink-faint">
            {t('live.joinHint')} · {relative(data.joinOpensAt, locale)}
          </span>
        ) : null}
      </div>

      {ended && data.recordingUrl ? (
        <div className="mt-4 card p-3.5">
          <p className="text-[12px] font-semibold text-ink">{t('live.recording')}</p>
          <p className="mt-0.5 text-[11.5px] text-ink-mute">{t('live.recordingBody')}</p>
          <a href={data.recordingUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block">
            <Button size="sm" variant="secondary">
              <ExternalLink size={14} /> {t('live.watchRecording')}
            </Button>
          </a>
        </div>
      ) : null}
    </div>
  );
}
