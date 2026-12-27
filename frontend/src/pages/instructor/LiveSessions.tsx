import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarPlus,
  Clock,
  ExternalLink,
  Pencil,
  Radio,
  Trash2,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { catalog, liveSessions, type LiveProvider, type LiveSession } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Select, Skeleton, Textarea, useToast } from '../../components/ui';
import { DateTimeField } from '../../components/DateTimeField';
import { formatDate, formatDateTime, formatMonthShort, formatTime, formatWeekday } from '../../lib/format';

const providerLabel: Record<LiveProvider, string> = { zoom: 'Zoom', jitsi: 'Jitsi', link: 'Meet / Teams' };

/** Local wall-clock value for a datetime-local input. */
function toLocalInput(iso: string) {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function startOfWeek(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  // Saturday starts the week in Egypt.
  const shift = (copy.getDay() + 1) % 7;
  copy.setDate(copy.getDate() - shift);
  return copy;
}

const dayKey = (value: string | Date) => {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

export function InstructorLivePage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [weekOffset, setWeekOffset] = useState(0);
  const [editing, setEditing] = useState<LiveSession | null>(null);
  const [creating, setCreating] = useState(false);

  const sessions = useQuery({ queryKey: ['live', 'mine', 'all'], queryFn: () => liveSessions.mine({ limit: 50 }) });
  const courses = useQuery({ queryKey: ['courses', 'mine', 'all'], queryFn: () => catalog.mine({ limit: 50 }) });
  const providers = useQuery({ queryKey: ['live', 'providers'], queryFn: () => liveSessions.providers() });

  const weekStart = useMemo(() => {
    const start = startOfWeek(new Date());
    start.setDate(start.getDate() + weekOffset * 7);
    return start;
  }, [weekOffset]);

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = new Date(weekStart);
        date.setDate(date.getDate() + index);
        return date;
      }),
    [weekStart],
  );

  const all = sessions.data?.data ?? [];
  const byDay = useMemo(() => {
    const map = new Map<string, LiveSession[]>();
    for (const session of all) {
      if (session.status === 'cancelled') continue;
      const key = dayKey(session.startsAt);
      map.set(key, [...(map.get(key) ?? []), session]);
    }
    for (const list of map.values()) list.sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1));
    return map;
  }, [all]);

  const upcoming = all
    .filter((session) => session.status !== 'ended' && session.status !== 'cancelled' && new Date(session.startsAt) >= new Date(Date.now() - 3600e3))
    .sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['live'] });
  };

  const cancel = useMutation({
    mutationFn: (id: string) => liveSessions.cancel(id),
    onSuccess: () => {
      refresh();
      toast(t('instructor.live.cancelled'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const weekLabel = `${formatDate(days[0].toISOString(), locale)} – ${formatDate(days[6].toISOString(), locale)}`;

  return (
    <div className="animate-fade-up mx-auto max-w-[1360px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold sm:text-[22px]">{t('instructor.live.title')}</h1>
          <p className="text-[12px] text-ink-mute">{t('instructor.live.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-surface-line bg-white p-1">
            <Button variant="ghost" size="sm" onClick={() => setWeekOffset((value) => value - 1)} aria-label={t('instructor.live.prevWeek')}>
              <ArrowRight size={14} className="rotate-180 rtl:rotate-0" />
            </Button>
            <span className="num px-1 text-[12px] font-medium text-ink-soft">{weekLabel}</span>
            <Button variant="ghost" size="sm" onClick={() => setWeekOffset((value) => value + 1)} aria-label={t('instructor.live.nextWeek')}>
              <ArrowRight size={14} className="rtl:rotate-180" />
            </Button>
          </div>
          <Button onClick={() => setCreating(true)}>
            <CalendarPlus size={15} /> {t('instructor.live.schedule')}
          </Button>
        </div>
      </div>

      <section className="card mt-4 overflow-hidden">
        <div className="grid grid-cols-7 divide-x divide-surface-line rtl:divide-x-reverse">
          {days.map((day) => {
            const list = byDay.get(dayKey(day)) ?? [];
            const today = dayKey(day) === dayKey(new Date());
            return (
              <div key={day.toISOString()} className={today ? 'min-h-[190px] bg-brand/[0.04] p-2' : 'min-h-[190px] p-2'}>
                <div className="mb-2 flex items-center justify-between">
                  <p className={today ? 'text-[11.5px] font-semibold text-brand' : 'text-[11.5px] font-medium text-ink-soft'}>
                    {formatWeekday(day, locale)}
                  </p>
                  <p className={today ? 'num rounded-md bg-brand px-1.5 text-[11px] font-semibold text-white' : 'num text-[11px] text-ink-faint'}>
                    {day.getDate()}
                  </p>
                </div>
                <div className="space-y-1.5">
                  {list.map((session) => (
                    <Link
                      key={session.id}
                      to={`/instructor/live/${session.id}`}
                      className="block rounded-lg border border-surface-line bg-white p-1.5 transition hover:border-brand/40 hover:shadow-sm"
                    >
                      <p className="num text-[10.5px] font-semibold text-brand" dir="ltr" style={{ textAlign: 'start' }}>
                        {formatTime(session.startsAt, locale)}
                      </p>
                      <p dir="auto" className="mt-0.5 line-clamp-2 text-[11px] font-medium leading-snug text-ink">{session.title}</p>
                      {session.status === 'live' ? (
                        <span className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-semibold text-danger">
                          <Radio size={9} /> {t('instructor.live.now')}
                        </span>
                      ) : null}
                    </Link>
                  ))}
                  {list.length === 0 ? <p className="text-[10.5px] text-ink-faint">{t('instructor.live.none')}</p> : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card mt-3">
        <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
          <h2 className="text-[13.5px] font-semibold">{t('instructor.live.upcoming')}</h2>
          <span className="num text-[11.5px] text-ink-faint">{upcoming.length}</span>
        </div>
        {sessions.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : sessions.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => sessions.refetch()} retryLabel={t('common.retry')} />
          </div>
        ) : upcoming.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={<Video size={22} />} title={t('instructor.live.empty')} body={t('instructor.live.emptyHint')} />
          </div>
        ) : (
          <ul className="divide-y divide-surface-line">
            {upcoming.map((session) => (
              <li key={session.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-brand/8 text-brand">
                  <span className="num text-[13px] font-bold leading-none">{new Date(session.startsAt).getDate()}</span>
                  <span className="text-[9px] font-medium">{formatMonthShort(session.startsAt, locale)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="truncate text-[13px] font-semibold text-ink">{session.title}</p>
                  <p dir="auto" className="truncate text-[11.5px] text-ink-mute">{session.course?.title}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-soft">
                  <span className="num inline-flex items-center gap-1">
                    <Clock size={12} /> {formatDateTime(session.startsAt, locale)}
                  </span>
                  <span className="num">
                    {session.durationMinutes} {t('common.min')}
                  </span>
                  <Badge tone="neutral">{providerLabel[session.provider]}</Badge>
                  {session.status === 'live' ? <Badge tone="danger">{t('instructor.live.now')}</Badge> : null}
                </div>
                <div className="flex items-center gap-1">
                  <a href={`/instructor/live/${session.id}`} className="hidden" aria-hidden="true" />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing(session)}
                  >
                    <Pencil size={13} /> {t('instructor.live.edit')}
                  </Button>
                  <Link to={`/instructor/live/${session.id}`}>
                    <Button size="sm" variant="ghost">
                      <ExternalLink size={13} /> {t('instructor.live.open')}
                    </Button>
                  </Link>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('instructor.live.cancel')}
                    loading={cancel.isPending && cancel.variables === session.id}
                    onClick={() => cancel.mutate(session.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ScheduleModal
        open={creating || !!editing}
        session={editing}
        courses={courses.data?.data ?? []}
        providers={providers.data}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          refresh();
          setCreating(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

function ScheduleModal({
  open,
  session,
  courses,
  providers,
  onClose,
  onSaved,
}: {
  open: boolean;
  session: LiveSession | null;
  courses: { id: string; title: string }[];
  providers?: { available: LiveProvider[]; default: LiveProvider };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [courseId, setCourseId] = useState(session?.courseId ?? '');
  const [title, setTitle] = useState(session?.title ?? '');
  const [description, setDescription] = useState(session?.description ?? '');
  const [startsAt, setStartsAt] = useState(() => {
    if (session) return toLocalInput(session.startsAt);
    const next = new Date();
    next.setMinutes(0, 0, 0);
    next.setHours(next.getHours() + 1);
    return toLocalInput(next.toISOString());
  });
  const [duration, setDuration] = useState(session?.durationMinutes ?? 60);
  const [provider, setProvider] = useState<LiveProvider | ''>(session?.provider ?? '');
  const [joinUrl, setJoinUrl] = useState('');

  const available = providers?.available ?? ['jitsi'];
  const defaultProvider = provider || providers?.default || 'jitsi';

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        description: description.trim() || undefined,
        startsAt: new Date(startsAt).toISOString(),
        durationMinutes: duration,
        provider: defaultProvider,
        ...(defaultProvider === 'link' && joinUrl.trim() ? { joinUrl: joinUrl.trim() } : {}),
      };
      return session ? liveSessions.update(session.id, body) : liveSessions.create(courseId, body);
    },
    onSuccess: () => {
      toast(session ? t('instructor.live.updated') : t('instructor.live.scheduled'), 'success');
      onSaved();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const invalid = !title.trim() || title.trim().length < 3 || !startsAt || (!session && !courseId) || (defaultProvider === 'link' && !joinUrl.trim());

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={session ? t('instructor.live.editTitle') : t('instructor.live.scheduleTitle')}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" loading={save.isPending} disabled={invalid} onClick={() => save.mutate()}>
            {session ? t('common.save') : t('instructor.live.schedule')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {!session ? (
          <Field label={t('instructor.live.course')}>
            <Select value={courseId} onChange={(event) => setCourseId(event.target.value)}>
              <option value="">{t('instructor.live.pickCourse')}</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={t('instructor.live.sessionTitle')}>
          <Input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder={t('instructor.live.titlePlaceholder')} />
        </Field>
        <Field label={t('instructor.live.description')} hint={t('instructor.live.descriptionHint')}>
          <Textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('instructor.live.startsAt')} hint={t('instructor.live.localTime')}>
            <DateTimeField
              value={startsAt ? new Date(startsAt).toISOString() : ''}
              onChange={(iso) => setStartsAt(toLocalInput(iso))}
            />
          </Field>
          <Field label={t('instructor.live.duration')} hint={t('instructor.live.durationHint')}>
            <Select className="num" value={duration} onChange={(event) => setDuration(Number(event.target.value))}>
              {[15, 30, 45, 60, 90, 120, 180, 240, 480].map((value) => (
                <option key={value} value={value}>
                  {value} {t('common.min')}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('instructor.live.provider')} hint={t('instructor.live.providerHint')}>
          <Select value={defaultProvider} onChange={(event) => setProvider(event.target.value as LiveProvider)}>
            {available.map((kind) => (
              <option key={kind} value={kind}>
                {providerLabel[kind]}
                {kind === providers?.default ? ` — ${t('instructor.live.defaultProvider')}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        {defaultProvider === 'link' ? (
          <Field label={t('instructor.live.joinUrl')}>
            <Input dir="ltr" value={joinUrl} onChange={(event) => setJoinUrl(event.target.value)} placeholder="https://meet.google.com/..." />
          </Field>
        ) : null}
        <p className="rounded-xl bg-surface/70 px-3 py-2 text-[11.5px] text-ink-mute">{t('instructor.live.notifyNote')}</p>
      </div>
    </Modal>
  );
}
