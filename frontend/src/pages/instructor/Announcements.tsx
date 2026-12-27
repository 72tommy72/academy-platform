import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Pencil, Send, Trash2 } from 'lucide-react';
import { catalog, lessons, type Announcement, type Course } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Skeleton, Textarea, useToast } from '../../components/ui';
import { NotificationText } from '../../components/NotificationText';
import { formatDateTime } from '../../lib/format';
import { arNoun } from '../../lib/plural';

const TITLE_MAX = 200;
const BODY_MIN = 10;
const BODY_MAX = 5000;
const DAILY_LIMIT = 3;

export function InstructorAnnouncementsPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();

  const courses = useQuery({ queryKey: ['my-courses', 'announcements'], queryFn: () => catalog.mine({ limit: 50 }) });
  const eligible = useMemo(
    () => (courses.data?.data ?? []).filter((course: Course) => course.status !== 'draft'),
    [courses.data],
  );
  const [courseId, setCourseId] = useState('');
  useEffect(() => {
    if (!courseId && eligible.length) setCourseId(eligible[0].id);
  }, [courseId, eligible]);

  const selected = eligible.find((course) => course.id === courseId);

  const sent = useQuery({
    queryKey: ['course-announcements', courseId],
    queryFn: () => lessons.announcements(courseId),
    enabled: !!courseId,
  });

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [removing, setRemoving] = useState<Announcement | null>(null);

  const rows = sent.data?.data ?? [];
  const sentToday = rows.filter((item) => new Date(item.createdAt).toDateString() === new Date().toDateString()).length;
  const limitReached = sentToday >= DAILY_LIMIT;
  const valid =
    title.trim().length >= 3 && title.trim().length <= TITLE_MAX &&
    body.trim().length >= BODY_MIN && body.trim().length <= BODY_MAX && !limitReached;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['course-announcements', courseId] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const send = useMutation({
    mutationFn: () => lessons.sendAnnouncement(courseId, { title: title.trim(), body: body.trim() }),
    onSuccess: () => {
      setConfirming(false);
      setTitle('');
      setBody('');
      refresh();
      toast(t('instructor.ann.sent'), 'success');
    },
  });

  const save = useMutation({
    mutationFn: () => lessons.updateAnnouncement(editing!.id, { title: editTitle.trim(), body: editBody.trim() }),
    onSuccess: () => {
      setEditing(null);
      refresh();
      toast(t('instructor.ann.updated'), 'success');
    },
  });

  const remove = useMutation({
    mutationFn: () => lessons.deleteAnnouncement(removing!.id),
    onSuccess: () => {
      setRemoving(null);
      refresh();
      toast(t('instructor.ann.deleted'), 'success');
    },
  });

  return (
    <div className="animate-fade-up space-y-3">
      <div>
        <h1 className="text-[18px] font-bold">{t('instructor.ann.title')}</h1>
        <p className="text-[12.5px] text-ink-mute">{t('instructor.ann.subtitle')}</p>
      </div>

      <div className="card p-3.5">
        <p className="mb-1.5 text-[11.5px] font-semibold text-ink-soft">{t('instructor.ann.course')}</p>
        <div className="flex flex-wrap gap-1.5">
          {eligible.map((course) => (
            <button
              key={course.id}
              type="button"
              onClick={() => setCourseId(course.id)}
              className={
                course.id === courseId
                  ? 'rounded-full bg-brand px-3 py-1.5 text-[12px] font-semibold text-white'
                  : 'rounded-full bg-surface px-3 py-1.5 text-[12px] text-ink-soft hover:bg-surface-2'
              }
            >
              {course.title}
            </button>
          ))}
          {!eligible.length && !courses.isLoading ? (
            <p className="text-[12px] text-ink-mute">{t('instructor.ann.noCourses')}</p>
          ) : null}
        </div>
        <p className="mt-1.5 text-[11px] text-ink-faint">{t('instructor.ann.draftHint')}</p>
      </div>

      {selected ? (
        <div className="card p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13.5px] font-semibold">{t('instructor.ann.compose')}</h2>
            <Badge tone={limitReached ? 'warning' : 'neutral'}>
              {t('instructor.ann.todayCount', { used: sentToday, max: DAILY_LIMIT })}
            </Badge>
          </div>
          <div className="mt-2 space-y-2">
            <Field label={t('instructor.ann.fieldTitle')}>
              <Input
                value={title}
                maxLength={TITLE_MAX}
                onChange={(event) => setTitle(event.target.value.slice(0, TITLE_MAX))}
                placeholder={t('instructor.ann.titlePlaceholder')}
              />
              <p className="num mt-1 text-[10.5px] text-ink-faint">{title.trim().length}/{TITLE_MAX}</p>
            </Field>
            <Field label={t('instructor.ann.fieldBody')}>
              <Textarea
                rows={4}
                value={body}
                maxLength={BODY_MAX}
                onChange={(event) => setBody(event.target.value.slice(0, BODY_MAX))}
                placeholder={t('instructor.ann.bodyPlaceholder')}
              />
              <p className="num mt-1 text-[10.5px] text-ink-faint">{body.trim().length}/{BODY_MAX}</p>
            </Field>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] text-ink-mute">
              {selected.studentsCount ? t('instructor.ann.audience', { count: selected.studentsCount, noun: arNoun(selected.studentsCount, 'student') }) : t('instructor.ann.noStudents')}
            </p>
            <Button disabled={!valid} onClick={() => setConfirming(true)}>
              <Send size={14} /> {t('instructor.ann.send')}
            </Button>
          </div>
          {limitReached ? (
            <p className="mt-2 rounded-lg bg-accent-soft/60 px-2.5 py-1.5 text-[11.5px] text-warning">
              {t('instructor.ann.limitReached')}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="card overflow-hidden">
        <div className="border-b border-surface-line px-3.5 py-2.5">
          <h2 className="text-[13.5px] font-semibold">{t('instructor.ann.sentTitle')}</h2>
        </div>
        {sent.isLoading ? (
          <div className="space-y-2 p-3.5">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : sent.isError ? (
          <div className="p-3.5">
            <ErrorState message={t('common.error')} onRetry={() => sent.refetch()} />
          </div>
        ) : rows.length ? (
          <ul className="divide-y divide-surface-line">
            {rows.map((item) => (
              <li key={item.id} className="px-3.5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-ink">
                      <NotificationText text={item.title} />
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-ink-soft">
                      <NotificationText text={item.body} />
                    </p>
                    <p className="num mt-1 text-[10.5px] text-ink-faint">{formatDateTime(item.createdAt, locale)}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditing(item);
                        setEditTitle(item.title);
                        setEditBody(item.body);
                      }}
                    >
                      <Pencil size={13} /> {t('instructor.ann.edit')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setRemoving(item)}>
                      <Trash2 size={13} /> {t('instructor.ann.delete')}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-6">
            <EmptyState icon={<Megaphone />} title={t('instructor.ann.empty')} body={t('instructor.ann.emptyHint')} />
          </div>
        )}
      </div>

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('instructor.ann.confirmTitle', { count: selected?.studentsCount ?? 0, noun: arNoun(selected?.studentsCount ?? 0, 'student') })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t('instructor.ann.backToEdit')}
            </Button>
            <Button loading={send.isPending} onClick={() => send.mutate()}>
              {t('instructor.ann.send')}
            </Button>
          </>
        }
      >
        <p className="mb-2 text-[11.5px] text-ink-mute">{t('instructor.ann.preview')}</p>
        <div className="rounded-xl border border-surface-line p-3">
          <p dir="auto" className="text-[12.5px] font-semibold text-ink">{title}</p>
          <p dir="auto" className="mt-1 whitespace-pre-line text-[12px] leading-relaxed text-ink-soft">{body}</p>
        </div>
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t('instructor.ann.edit')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label={t('instructor.ann.fieldTitle')}>
            <Input value={editTitle} maxLength={TITLE_MAX} onChange={(event) => setEditTitle(event.target.value.slice(0, TITLE_MAX))} />
          </Field>
          <Field label={t('instructor.ann.fieldBody')}>
            <Textarea rows={5} value={editBody} maxLength={BODY_MAX} onChange={(event) => setEditBody(event.target.value.slice(0, BODY_MAX))} />
          </Field>
          <p className="text-[11px] text-ink-faint">{t('instructor.ann.editNote')}</p>
        </div>
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('instructor.ann.delete')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t('instructor.ann.delete')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">{t('instructor.ann.deleteNote')}</p>
      </Modal>
    </div>
  );
}
