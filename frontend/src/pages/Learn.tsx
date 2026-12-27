import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, Clock, Download, FileText, Lock, MessageSquare, MoreVertical, NotebookPen, Pencil, PlayCircle, Sparkles, Trash2, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { catalog, lessons, type Announcement, type CurriculumLesson, type Lesson, type LessonNote, type Section } from '../lib/api';
import { AssignmentPanel, QuizPanel } from './learnPanels';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, MixedValue, Modal, Progress, Skeleton, Tabs, Textarea, cx, useToast } from '../components/ui';
import { CourseCover, LessonTypeIcon, SectionHeader } from '../components/CourseCard';
import { duration, formatDate, formatDateTime, relative } from '../lib/format';
import { arNoun } from '../lib/plural';

/** Minimal Markdown for lesson bodies: headings, code fences, lists, bold, inline code. */
function Markdown({ text, skipTitle }: { text: string; skipTitle?: string }) {
  const blocks = useMemo(() => {
    const lines = text.split('\n');
    if (skipTitle && lines[0]?.startsWith('# ') && lines[0].slice(2).trim() === skipTitle.trim()) {
      return lines.slice(1);
    }
    return lines;
  }, [text, skipTitle]);
  const out: JSX.Element[] = [];
  let code: string[] | null = null;

  const inline = (value: string) =>
    value
      .split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
      .filter(Boolean)
      .map((part, index) => {
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code key={index} className="rounded bg-surface px-1.5 py-0.5 font-mono text-[12.5px] text-ink">
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={index} className="font-semibold text-ink">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <span key={index}>{part}</span>;
      });

  blocks.forEach((line, index) => {
    if (line.trim().startsWith('```')) {
      if (code) {
        out.push(
          <pre key={index} dir="ltr" className="overflow-x-auto rounded-xl bg-ink px-4 py-3 text-start font-mono text-[12.5px] leading-relaxed text-white/90">
            <code>{code.join('\n')}</code>
          </pre>,
        );
        code = null;
      } else {
        code = [];
      }
      return;
    }
    if (code) {
      code.push(line);
      return;
    }
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('### ')) {
      out.push(<h4 key={index} className="mt-4 text-[14px] font-semibold">{trimmed.slice(4)}</h4>);
      return;
    }
    if (trimmed.startsWith('## ')) {
      out.push(<h3 key={index} className="mt-5 text-[16px] font-bold">{trimmed.slice(3)}</h3>);
      return;
    }
    if (trimmed.startsWith('# ')) {
      out.push(<h2 key={index} className="mt-2 text-[19px] font-bold">{trimmed.slice(2)}</h2>);
      return;
    }
    if (/^[-*] /.test(trimmed)) {
      out.push(
        <p key={index} className="bidi-plain flex gap-2 ps-1 text-[13.5px] leading-relaxed text-ink-soft">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand/60" />
          <span>{inline(trimmed.slice(2))}</span>
        </p>,
      );
      return;
    }
    out.push(
      <p key={index} className="bidi-plain text-[13.5px] leading-relaxed text-ink-soft">
        {inline(trimmed)}
      </p>,
    );
  });
  const tail = code as string[] | null;
  if (tail) {
    out.push(
      <pre key="tail" dir="ltr" className="overflow-x-auto rounded-xl bg-ink px-4 py-3 text-start font-mono text-[12.5px] text-white/90">
        <code>{tail.join('\n')}</code>
      </pre>,
    );
  }
  return <div className="space-y-2.5">{out}</div>;
}

function CurriculumList({
  sections,
  currentId,
  completedIds,
  courseSlug,
}: {
  sections: Section[];
  currentId?: string;
  completedIds: Set<string>;
  courseSlug: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <div className="divide-y divide-surface-line overflow-hidden rounded-card border border-surface-line bg-white">
      {sections.map((section, index) => {
        const isOpen = open[section.id] ?? sections.some((s) => s.lessons.some((lesson) => lesson.id === currentId)) ? open[section.id] ?? true : index === 0;
        return (
          <div key={section.id}>
            <button
              type="button"
              onClick={() => setOpen((prev) => ({ ...prev, [section.id]: !isOpen }))}
              className="flex w-full items-center gap-2 px-3.5 py-2.5 text-start transition hover:bg-surface/60"
            >
              <ChevronDown size={15} className={cx('shrink-0 text-ink-faint transition', isOpen ? '' : '-rotate-90 rtl:rotate-90')} />
              <span dir="auto" className="text-[12.5px] font-semibold text-ink">{section.title}</span>
              <span className="num ms-auto text-[11px] text-ink-faint">{section.lessons.length}</span>
            </button>
            {isOpen ? (
              <ul className="pb-1">
                {section.lessons.map((lesson: CurriculumLesson) => {
                  const active = lesson.id === currentId;
                  const done = completedIds.has(lesson.id);
                  const inner = (
                    <>
                      <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full', done ? 'bg-success-soft text-success' : 'bg-surface text-ink-faint')}>
                        {done ? <Check size={12} /> : <LessonTypeIcon type={lesson.type} />}
                      </span>
                      <span className={cx('min-w-0 flex-1 leading-snug', active ? 'font-semibold text-brand' : done ? 'text-ink-mute' : 'text-ink-soft')}>
                        <span dir="auto" className="line-clamp-2 text-[12.5px]">{lesson.title}</span>
                        <span className="num mt-0.5 block text-[10.5px] text-ink-faint">
                          {duration(lesson.durationSeconds, t)}
                          {lesson.isFreePreview ? ` · ${t('course.freePreview')}` : ''}
                        </span>
                      </span>
                      {lesson.locked ? <Lock size={11} className="text-ink-faint" /> : null}
                    </>
                  );
                  return (
                    <li key={lesson.id}>
                      {lesson.locked ? (
                        <div className="flex items-center gap-2 px-3.5 py-2 ps-9 opacity-60">{inner}</div>
                      ) : (
                        <Link
                          to={`/learn/${courseSlug}/${lesson.id}`}
                          className={cx('flex items-center gap-2 px-3.5 py-2 ps-9 transition', active ? 'bg-brand-soft/60' : 'hover:bg-surface/70')}
                        >
                          {inner}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function CurriculumPage() {
  const { slug = '' } = useParams();
  const { t, locale } = useI18n();
  const course = useQuery({ queryKey: ['course', slug], queryFn: () => catalog.course(slug) });
  const courseId = course.data?.id;

  const progress = useQuery({ queryKey: ['progress', courseId], queryFn: () => lessons.progress(courseId!), enabled: !!courseId });
  const announcements = useQuery({ queryKey: ['announcements', courseId], queryFn: () => lessons.announcements(courseId!), enabled: !!courseId });
  const notes = useQuery({ queryKey: ['notes', courseId], queryFn: () => lessons.courseNotes(courseId!), enabled: !!courseId });

  if (course.isLoading) return <Skeleton className="h-64 w-full" />;
  if (course.isError || !course.data) return <ErrorState message={t('common.error')} onRetry={() => course.refetch()} />;

  const data = course.data;
  const completedIds = new Set((progress.data?.lessons ?? []).filter((item) => item.completed).map((item) => item.lessonId));
  const totalLessons = data.curriculum.reduce((sum, section) => sum + section.lessons.length, 0);
  const nextLesson =
    data.curriculum.flatMap((section) => section.lessons).find((lesson) => !completedIds.has(lesson.id) && !lesson.locked) ??
    data.curriculum.flatMap((section) => section.lessons)[0];
  const latest: Announcement | undefined = announcements.data?.data?.[0];

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="card p-4">
            <div className="flex items-start gap-3">
              <CourseCover course={data} className="w-[128px] shrink-0" />
              <div className="min-w-0 flex-1">
                <Link to={`/courses/${data.slug}`} className="text-[11.5px] font-medium text-brand hover:underline">
                  {data.title}
                </Link>
                <h1 className="mt-0.5 text-[18px] leading-tight sm:text-[20px]">{t('learn.curriculum')}</h1>
                <p className="num mt-1 text-[12px] text-ink-mute">
                  {t('learning.lessonsDone', { done: progress.data?.completedLessonsCount ?? 0, total: totalLessons, noun: arNoun(totalLessons, 'lesson') })}
                </p>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Progress value={progress.data?.progressPercent ?? 0} className="flex-1" />
              <span className="num text-[12px] font-semibold text-ink">{progress.data?.progressPercent ?? 0}%</span>
            </div>
            {nextLesson ? (
              <Link to={`/learn/${data.slug}/${nextLesson.id}`} className="mt-3 block">
                <Button fullWidth size="lg">
                  <PlayCircle size={16} /> {t('learn.continueWhere')}
                </Button>
              </Link>
            ) : null}
          </div>

          {latest ? (
            <div className="card mt-3 flex items-start gap-3 p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-warning">
                <Sparkles size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-faint">
                  {relative(latest.createdAt, locale)}
                </p>
                <Link to={`/courses/${data.slug}/announcements`} className="block truncate text-[13px] font-semibold text-ink hover:text-brand">
                  {latest.title}
                </Link>
                <p dir="auto" className="line-clamp-2 text-[12px] text-ink-soft">{latest.body}</p>
                <Link
                  to={`/courses/${data.slug}/announcements`}
                  className="mt-1 inline-block text-[11px] font-medium text-brand hover:underline"
                >
                  {t('announcements.title')}
                </Link>
              </div>
            </div>
          ) : null}

          <div className="mt-4 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">{t('learn.lessons')}</h2>
            <span className="num text-[11.5px] text-ink-faint">
              {progress.data?.completedLessonsCount ?? 0}/{totalLessons}
            </span>
          </div>
          <div className="mt-2">
            <CurriculumList sections={data.curriculum} completedIds={completedIds} courseSlug={data.slug} />
          </div>
        </div>

        <aside className="lg:w-[320px] lg:shrink-0">
          <div className="card p-4">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <NotebookPen size={15} className="text-brand" /> {t('learn.notes')}
              <span className="num text-[11.5px] font-normal text-ink-faint">{notes.data?.data.length ?? 0}</span>
              <Link to={`/courses/${data.slug}/notes`} className="ms-auto text-[11px] font-medium text-brand hover:underline">
                {t('courseNotes.title')}
              </Link>
            </h2>
            <ul className="mt-2 space-y-2">
              {(notes.data?.data ?? []).slice(0, 4).map((note) => (
                <li key={note.id} className="rounded-xl bg-surface p-2.5">
                  <div className="flex items-center gap-1.5">
                    {note.positionSeconds !== null ? (
                      <span className="num rounded bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-brand">
                        {Math.floor((note.positionSeconds ?? 0) / 60)}:{String((note.positionSeconds ?? 0) % 60).padStart(2, '0')}
                      </span>
                    ) : null}
                    <span dir="auto" className="truncate text-[11px] text-ink-faint">{note.lesson?.title}</span>
                  </div>
                  <p dir="auto" className="mt-1 line-clamp-2 text-[12px] text-ink-soft">{note.body}</p>
                </li>
              ))}
              {!notes.data?.data.length ? <li className="py-3 text-center text-[12px] text-ink-mute">{t('common.empty')}</li> : null}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

function wasEdited(note: LessonNote) {
  if (!note.updatedAt) return false;
  return new Date(note.updatedAt).getTime() - new Date(note.createdAt).getTime() > 1500;
}

function clockLabel(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${mins}:${String(rest).padStart(2, '0')}`;
}

function NotesTab({
  lessonId,
  currentSeconds,
  onSeek,
}: {
  lessonId: string;
  currentSeconds: number;
  onSeek: (seconds: number) => void;
}) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [stamp, setStamp] = useState(true);
  const [editing, setEditing] = useState<LessonNote | null>(null);
  const [editBody, setEditBody] = useState('');
  const [removing, setRemoving] = useState<LessonNote | null>(null);
  const [menu, setMenu] = useState<string | null>(null);

  const notes = useQuery({ queryKey: ['lesson-notes', lessonId], queryFn: () => lessons.notes(lessonId) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['lesson-notes', lessonId] });
    void queryClient.invalidateQueries({ queryKey: ['course-notes'] });
  };

  const add = useMutation({
    mutationFn: () => lessons.addNote(lessonId, body.trim(), stamp ? currentSeconds : undefined),
    onSuccess: () => {
      setBody('');
      refresh();
      toast(t('notes.saved'), 'success');
    },
  });
  const save = useMutation({
    mutationFn: () => lessons.updateNote(editing!.id, { body: editBody.trim() }),
    onSuccess: () => {
      setEditing(null);
      refresh();
      toast(t('notes.saved'), 'success');
    },
  });
  const remove = useMutation({
    mutationFn: () => lessons.deleteNote(removing!.id),
    onSuccess: () => {
      setRemoving(null);
      refresh();
      toast(t('notes.deleted'), 'success');
    },
  });

  const rows = notes.data ?? [];
  const timed = rows.filter((note) => note.positionSeconds !== null);
  const general = rows.filter((note) => note.positionSeconds === null);

  return (
    <div className="rounded-card border border-surface-line bg-white p-3.5">
      <div className="rounded-xl border border-surface-line bg-surface/60 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStamp((value) => !value)}
            className={cx(
              'num flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold transition',
              stamp ? 'bg-brand text-white' : 'bg-white text-ink-mute',
            )}
          >
            <Clock size={11} />
            {stamp ? `${t('notes.addAt')} ${clockLabel(currentSeconds)}` : t('notes.general')}
          </button>
          <span className="num ms-auto text-[10.5px] text-ink-faint">
            {body.length}/2000
          </span>
        </div>
        <Textarea
          value={body}
          maxLength={2000}
          onChange={(event) => setBody(event.target.value.slice(0, 2000))}
          placeholder={t('notes.placeholder')}
          className="mt-2 min-h-20 border-0 bg-white"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[10.5px] text-ink-faint">
            <Lock size={11} /> {t('notes.lock')}
          </span>
          <Button size="sm" onClick={() => add.mutate()} disabled={body.trim().length < 2} loading={add.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </div>

      <ul className="mt-3 space-y-2">
        {timed.map((note) => (
          <li key={note.id} className="rounded-xl border border-surface-line bg-white p-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSeek(note.positionSeconds ?? 0)}
                className="num rounded-md bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-brand hover:bg-brand hover:text-white"
              >
                {clockLabel(note.positionSeconds ?? 0)}
              </button>
              <span className="num text-[10.5px] text-ink-faint">{formatDate(note.createdAt, locale)}</span>
              {wasEdited(note) ? <span className="text-[10.5px] text-ink-faint">· {t('notes.edited')}</span> : null}
              <div className="relative ms-auto">
                <button
                  type="button"
                  aria-label={t('notes.more')}
                  onClick={() => setMenu(menu === note.id ? null : note.id)}
                  className="rounded-md p-1 text-ink-faint hover:bg-surface hover:text-ink"
                >
                  <MoreVertical size={14} />
                </button>
                {menu === note.id ? (
                  <div className="absolute end-0 top-7 z-10 w-32 overflow-hidden rounded-xl border border-surface-line bg-white shadow-pop">
                    <button
                      type="button"
                      className="block w-full px-3 py-1.5 text-start text-[12px] hover:bg-surface"
                      onClick={() => {
                        setEditing(note);
                        setEditBody(note.body);
                        setMenu(null);
                      }}
                    >
                      {t('notes.edit')}
                    </button>
                    <button
                      type="button"
                      className="block w-full px-3 py-1.5 text-start text-[12px] text-danger hover:bg-danger-soft"
                      onClick={() => {
                        setRemoving(note);
                        setMenu(null);
                      }}
                    >
                      {t('notes.delete')}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
            <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">
              <MixedValue text={note.body} />
            </p>
          </li>
        ))}

        {general.map((note) => (
          <li key={note.id} className="rounded-xl border border-surface-line bg-surface/40 p-3">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-mute">
                {t('notes.general')}
              </span>
              <span className="num text-[10.5px] text-ink-faint">{formatDate(note.createdAt, locale)}</span>
              {wasEdited(note) ? <span className="text-[10.5px] text-ink-faint">· {t('notes.edited')}</span> : null}
              <div className="ms-auto flex gap-1">
                <button
                  type="button"
                  className="rounded-md p-1 text-ink-faint hover:bg-white hover:text-ink"
                  aria-label={t('notes.edit')}
                  onClick={() => {
                    setEditing(note);
                    setEditBody(note.body);
                  }}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="rounded-md p-1 text-ink-faint hover:bg-white hover:text-danger"
                  aria-label={t('notes.delete')}
                  onClick={() => setRemoving(note)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
            <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">
              <MixedValue text={note.body} />
            </p>
          </li>
        ))}

        {!rows.length ? (
          <li className="rounded-xl border border-dashed border-surface-line py-6 text-center text-[12.5px] text-ink-mute">
            {t('notes.empty')}
          </li>
        ) : null}
      </ul>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t('notes.edit')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={editBody.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Textarea
          rows={5}
          maxLength={2000}
          value={editBody}
          onChange={(event) => setEditBody(event.target.value.slice(0, 2000))}
        />
        <p className="num mt-1 text-[10.5px] text-ink-faint">{editBody.length}/2000</p>
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('notes.delete')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t('notes.delete')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">{t('notes.deleteNote')}</p>
      </Modal>
    </div>
  );
}

export function LessonPage() {
  const { slug = '', lessonId = '' } = useParams();
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'notes' | 'resources' | 'qa'>('notes');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [positionSeconds, setPositionSeconds] = useState(0);

  const course = useQuery({ queryKey: ['course', slug], queryFn: () => catalog.course(slug) });
  const lesson = useQuery({ queryKey: ['lesson', lessonId], queryFn: () => lessons.get(lessonId) });
  const progress = useQuery({
    queryKey: ['progress', course.data?.id],
    queryFn: () => lessons.progress(course.data!.id),
    enabled: !!course.data?.id,
  });
  const questions = useQuery({
    queryKey: ['questions', course.data?.id, lessonId],
    queryFn: () => lessons.questions(course.data!.id, lessonId),
    enabled: !!course.data?.id && tab === 'qa',
  });

  const toggleComplete = useMutation({
    mutationFn: async () => {
      if (lesson.data?.progress?.completed) await lessons.uncomplete(lessonId);
      else await lessons.complete(lessonId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
      void queryClient.invalidateQueries({ queryKey: ['enrollments'] });
      toast(lesson.data?.progress?.completed ? t('common.clear') : t('common.save'), 'success');
    },
  });

  if (course.isLoading || lesson.isLoading) return <Skeleton className="h-72 w-full" />;
  if (course.isError || lesson.isError || !course.data || !lesson.data) {
    return <ErrorState message={t('common.error')} onRetry={() => lesson.refetch()} />;
  }

  const data = lesson.data;
  const courseData = course.data;
  const completedIds = new Set((progress.data?.lessons ?? []).filter((item) => item.completed).map((item) => item.lessonId));
  const done = data.progress?.completed ?? false;
  const resources = data.resources ?? [];

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          {data.type === 'video' ? (
            <div className="overflow-hidden rounded-panel border border-surface-line bg-ink">
              {data.videoUrl ? (
                <video
                  key={data.id}
                  ref={videoRef}
                  controls
                  className="aspect-video max-h-[420px] w-full bg-black"
                  poster={courseData.thumbnail ?? undefined}
                  onTimeUpdate={(event) => {
                    const seconds = Math.floor(event.currentTarget.currentTime);
                    setPositionSeconds(seconds);
                    if (seconds > 0 && seconds % 30 === 0) void lessons.savePosition(data.id, seconds).catch(() => undefined);
                  }}
                >
                  <source src={data.videoUrl} />
                </video>
              ) : (
                <div className="relative aspect-video max-h-[420px] w-full">
                  <CourseCover course={courseData} rounded="rounded-none" className="absolute inset-0 h-full w-full" />
                  <div className="absolute inset-0 flex items-center justify-center bg-ink/40">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-brand shadow-pop">
                      <PlayCircle size={28} />
                    </span>
                  </div>
                  <p className="absolute inset-x-3 bottom-3 rounded-lg bg-ink/70 px-2.5 py-1.5 text-center text-[10.5px] leading-snug text-white/85">
                    {t('learn.videoNote')}
                  </p>
                </div>
              )}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone="brand">
              <LessonTypeIcon type={data.type} /> {data.type}
            </Badge>
            <span className="flex items-center gap-1 text-[11.5px] text-ink-mute">
              <Clock size={12} /> {duration(data.durationSeconds, t)}
            </span>
            {data.isFreePreview ? <Badge tone="success">{t('course.freePreview')}</Badge> : null}
            {done ? (
              <Badge tone="success">
                <CheckCircle2 size={11} /> {t('learning.completed')}
              </Badge>
            ) : null}
          </div>

          <h1 dir="auto" className="mt-2 text-[19px] leading-tight sm:text-[22px]">{data.title}</h1>
          <Link to={`/learn/${courseData.slug}`} className="text-[12px] font-medium text-brand hover:underline">
            {courseData.title}
          </Link>

          {data.type === 'article' && data.content ? (
            <article className="mt-4 rounded-card border border-surface-line bg-white p-4 sm:p-5">
              <p className="mb-3 text-[11.5px] text-ink-faint">
                {t('learn.readTime', { min: Math.max(1, Math.round((data.durationSeconds ?? 300) / 60)) })}
              </p>
              <Markdown text={data.content} skipTitle={data.title} />
            </article>
          ) : null}

          {data.type === 'assignment' && data.assignment ? (
            <article className="mt-4 rounded-card border border-surface-line bg-white p-4">
              <p className="mb-2 text-[12px] font-semibold text-ink">{t('course.requirements')}</p>
              <Markdown text={data.assignment.instructions ?? data.content ?? ''} />
            </article>
          ) : null}

          {data.type === 'assignment' && data.assignment ? <AssignmentPanel lesson={data} /> : null}

          {data.type === 'quiz' && data.quiz ? <QuizPanel lesson={data} /> : null}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant={done ? 'secondary' : 'primary'} loading={toggleComplete.isPending} onClick={() => toggleComplete.mutate()}>
              <Check size={15} /> {done ? t('learn.markIncomplete') : t('learn.markComplete')}
            </Button>
            {data.navigation.previousLessonId ? (
              <Link to={`/learn/${courseData.slug}/${data.navigation.previousLessonId}`}>
                <Button variant="ghost" size="sm">
                  <ArrowRight size={14} className="rtl:hidden" />
                  <ArrowLeft size={14} className="hidden rtl:block" />
                  {t('common.previous')}
                </Button>
              </Link>
            ) : null}
            {data.navigation.nextLessonId ? (
              <Link to={`/learn/${courseData.slug}/${data.navigation.nextLessonId}`} className="ms-auto">
                <Button size="sm">
                  {t('common.next')}
                  <ArrowLeft size={14} className="rtl:hidden" />
                  <ArrowRight size={14} className="hidden rtl:block" />
                </Button>
              </Link>
            ) : null}
          </div>

          <div className="mt-5">
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { value: 'notes', label: t('learn.notes') },
                { value: 'resources', label: `${t('learn.resources')} (${resources.length})` },
                { value: 'qa', label: t('learn.qa') },
              ]}
            />
            <div className="mt-3">
              {tab === 'notes' ? (
                <NotesTab
                  lessonId={data.id}
                  currentSeconds={positionSeconds}
                  onSeek={(seconds) => {
                    const player = videoRef.current;
                    if (!player) return;
                    player.currentTime = seconds;
                    void player.play().catch(() => undefined);
                  }}
                />
              ) : null}
              {tab === 'resources' ? (
                resources.length ? (
                  <ul className="space-y-2">
                    {resources.map((resource) => (
                      <li key={resource.id}>
                        <a
                          href={resource.url}
                          className="flex items-center gap-2.5 rounded-xl border border-surface-line bg-white px-3 py-2.5 text-[12.5px] transition hover:border-brand/40"
                        >
                          <FileText size={15} className="text-brand" />
                          <span className="flex-1 truncate text-ink">{resource.fileName ?? resource.name ?? 'file'}</span>
                          {resource.byteSize || resource.size ? (
                            <span className="num text-[11px] text-ink-faint">
                              {Math.max(1, Math.round(((resource.byteSize ?? resource.size ?? 0) / 1024 / 1024) * 10) / 10)} MB
                            </span>
                          ) : null}
                          <Download size={14} className="text-ink-faint" />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title={t('common.empty')} />
                )
              ) : null}
              {tab === 'qa' ? (
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[11.5px] text-ink-faint">{t('qa.lessonHint')}</p>
                  <Link to={`/courses/${slug}/questions`} className="shrink-0 text-[11.5px] font-medium text-brand hover:underline">
                    {t('qa.title')}
                  </Link>
                </div>
              ) : null}
              {tab === 'qa' ? (
                questions.data?.data.length ? (
                  <ul className="space-y-2">
                    {questions.data.data.map((question) => (
                      <li key={question.id} className="rounded-xl border border-surface-line bg-white p-3">
                        <div className="flex items-center gap-2">
                          <Avatar name={question.user?.userName ?? '?'} size={24} />
                          <span dir="auto" className="text-[12px] font-medium text-ink">{question.user?.userName}</span>
                          <span className="ms-auto text-[11px] text-ink-faint">{relative(question.createdAt, locale)}</span>
                        </div>
                        <p dir="auto" className="mt-1 text-[12.5px] text-ink-soft">{question.body}</p>
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-ink-faint">
                          <MessageSquare size={11} /> {question.answersCount}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={<MessageSquare />} title={t('common.empty')} />
                )
              ) : null}
            </div>
          </div>
        </div>

        <aside className="lg:w-[330px] lg:shrink-0">
          <div className="card p-3.5 lg:sticky lg:top-20">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold">{t('course.curriculum')}</h2>
              <span className="num text-[11px] text-ink-faint">
                {progress.data?.completedLessonsCount ?? 0}/{progress.data?.lessonsCount ?? 0}
              </span>
            </div>
            <Progress value={progress.data?.progressPercent ?? 0} className="mt-2" />
            <div className="mt-3 max-h-[60vh] overflow-y-auto">
              <CurriculumList sections={courseData.curriculum} currentId={data.id} completedIds={completedIds} courseSlug={courseData.slug} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function AnnouncementsStrip({ items, locale }: { items: Announcement[]; locale: 'ar' | 'en' }) {
  if (!items.length) return null;
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item.id} className="card p-3">
          <p className="text-[11px] text-ink-faint">{formatDateTime(item.createdAt, locale)}</p>
          <p dir="auto" className="text-[13px] font-semibold text-ink">{item.title}</p>
          <p dir="auto" className="text-[12px] text-ink-soft">{item.body}</p>
        </div>
      ))}
    </div>
  );
}

export function LearnShellHeader({ courseTitle, courseSlug }: { courseTitle: string; courseSlug: string }) {
  const { t } = useI18n();
  return (
    <div className="mb-3 flex items-center gap-2 text-[12px] text-ink-mute">
      <Link to={`/courses/${courseSlug}`} className="hover:text-ink">
        {courseTitle}
      </Link>
      <span>/</span>
      <span className="text-ink">{t('nav.learning')}</span>
      <span className="ms-auto flex items-center gap-1">
        <Users size={12} /> {t('learning.title')}
      </span>
    </div>
  );
}

export function LessonNotFound() {
  const { t } = useI18n();
  return <EmptyState title={t('error.notFound')} />;
}

export type { Lesson };
export { SectionHeader };
