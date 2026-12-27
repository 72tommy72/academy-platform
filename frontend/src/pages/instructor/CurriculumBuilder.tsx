import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  FileText,
  ClipboardList,
  ListChecks,
  Plus,
  Trash2,
  Video,
  HelpCircle,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { teaching, type LessonType, type Section } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Button, EmptyState, ErrorState, Field, Input, Modal, Select, Skeleton, Switch, useToast } from '../../components/ui';
import { arNoun } from '../../lib/plural';

const TYPES: LessonType[] = ['video', 'article', 'quiz', 'assignment'];

function typeIcon(type: LessonType) {
  if (type === 'video') return <Video size={14} />;
  if (type === 'article') return <FileText size={14} />;
  if (type === 'quiz') return <HelpCircle size={14} />;
  return <ClipboardList size={14} />;
}

export function CurriculumBuilderPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [sectionTitle, setSectionTitle] = useState('');
  const [adding, setAdding] = useState<Record<string, { title: string; type: LessonType }>>({});
  const [confirm, setConfirm] = useState<{ sectionId: string; title: string; lessonIds: string[] } | null>(null);

  const curriculum = useQuery({ queryKey: ['curriculum', id], queryFn: () => teaching.curriculum(id) });
  const course = useQuery({ queryKey: ['course', 'edit', id], queryFn: () => teaching.course(id) });
  const checklist = useQuery({ queryKey: ['course', 'checklist', id], queryFn: () => teaching.checklist(id) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['curriculum', id] });
    void queryClient.invalidateQueries({ queryKey: ['course', 'checklist', id] });
    void queryClient.invalidateQueries({ queryKey: ['course', 'edit', id] });
  };
  const fail = (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger');

  const order = useMutation({
    mutationFn: (sections: Section[]) =>
      teaching.reorder(
        id,
        sections.map((section) => ({ id: section.id, lessonIds: section.lessons.map((lesson) => lesson.id) })),
      ),
    onSuccess: refresh,
    onError: fail,
  });

  const addSection = useMutation({
    mutationFn: () => teaching.addSection(id, sectionTitle.trim()),
    onSuccess: () => {
      setSectionTitle('');
      refresh();
    },
    onError: fail,
  });

  const removeSection = useMutation({
    // The API refuses to delete a section that still holds lessons, so they go first.
    mutationFn: async (target: { sectionId: string; lessonIds: string[] }) => {
      for (const lessonId of target.lessonIds) await teaching.removeLesson(lessonId);
      await teaching.removeSection(target.sectionId);
    },
    onSuccess: () => {
      setConfirm(null);
      refresh();
    },
    onError: fail,
  });

  const addLesson = useMutation({
    mutationFn: (sectionId: string) => {
      const draft = adding[sectionId];
      return teaching.addLesson(sectionId, { title: draft.title.trim(), type: draft.type });
    },
    onSuccess: (_data, sectionId) => {
      setAdding({ ...adding, [sectionId]: { title: '', type: 'video' } });
      refresh();
    },
    onError: fail,
  });

  const togglePreview = useMutation({
    mutationFn: ({ lessonId, value }: { lessonId: string; value: boolean }) =>
      teaching.updateLesson(lessonId, { isFreePreview: value }),
    onSuccess: refresh,
    onError: fail,
  });

  const removeLesson = useMutation({
    mutationFn: (lessonId: string) => teaching.removeLesson(lessonId),
    onSuccess: refresh,
    onError: fail,
  });

  const submit = useMutation({
    mutationFn: () => teaching.submitCourse(id),
    onSuccess: () => {
      refresh();
      toast(t('instructor.courses.submitted'), 'success');
    },
    onError: fail,
  });

  const sections = curriculum.data ?? [];
  const totals = useMemo(() => {
    const lessons = sections.flatMap((section) => section.lessons);
    const seconds = lessons.reduce((sum, lesson) => sum + (lesson.durationSeconds ?? 0), 0);
    return { lessons: lessons.length, minutes: Math.round(seconds / 60) };
  }, [sections]);

  const moveSection = (index: number, delta: number) => {
    const next = [...sections];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    order.mutate(next);
  };

  const moveLesson = (sectionIndex: number, lessonIndex: number, delta: number) => {
    const next = sections.map((section) => ({ ...section, lessons: [...section.lessons] }));
    const lessons = next[sectionIndex].lessons;
    const target = lessonIndex + delta;
    if (target < 0 || target >= lessons.length) return;
    [lessons[lessonIndex], lessons[target]] = [lessons[target], lessons[lessonIndex]];
    order.mutate(next);
  };

  if (curriculum.isLoading) return <Skeleton className="h-80 w-full" />;
  if (curriculum.isError) {
    return <ErrorState message={t('common.error')} onRetry={() => curriculum.refetch()} retryLabel={t('common.retry')} />;
  }

  return (
    <div className="animate-fade-up mx-auto max-w-[1180px]">
      <Link to="/instructor/courses" className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.courses.title')}
      </Link>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold">{t('instructor.curriculum.title')}</h1>
          <p dir="auto" className="text-[12px] text-ink-mute">{course.data?.title}</p>
        </div>
        <Link to={`/instructor/courses/${id}/edit`} className="text-[12.5px] font-medium text-brand hover:underline">
          {t('instructor.curriculum.backToDetails')}
        </Link>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="space-y-3">
          {sections.length === 0 ? (
            <div className="card p-4">
              <EmptyState title={t('instructor.curriculum.empty')} body={t('instructor.curriculum.emptyHint')} />
            </div>
          ) : null}

          {sections.map((section, sectionIndex) => {
            const expanded = open[section.id] ?? true;
            const draft = adding[section.id] ?? { title: '', type: 'video' as LessonType };
            return (
              <section key={section.id} className="card overflow-hidden">
                <div className="flex items-center gap-2 border-b border-surface-line px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpen({ ...open, [section.id]: !expanded })}
                    className="rounded-lg p-1 text-ink-faint transition hover:bg-surface hover:text-ink"
                    aria-label={t('instructor.curriculum.toggle')}
                  >
                    <ChevronDown size={15} className={expanded ? '' : 'rtl:rotate-90 -rotate-90'} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate text-[13px] font-semibold text-ink">{section.title}</p>
                    <p className="num text-[11px] text-ink-faint">
                      {t('instructor.curriculum.sectionMeta', { count: section.lessons.length, noun: arNoun(section.lessons.length, 'lesson') })}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" disabled={sectionIndex === 0 || order.isPending} onClick={() => moveSection(sectionIndex, -1)} aria-label={t('instructor.curriculum.up')}>
                      <ArrowUp size={14} />
                    </Button>
                    <Button variant="ghost" size="sm" disabled={sectionIndex === sections.length - 1 || order.isPending} onClick={() => moveSection(sectionIndex, 1)} aria-label={t('instructor.curriculum.down')}>
                      <ArrowDown size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirm({ sectionId: section.id, title: section.title, lessonIds: section.lessons.map((lesson) => lesson.id) })}
                      aria-label={t('instructor.curriculum.removeSection')}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>

                {expanded ? (
                  <div className="divide-y divide-surface-line">
                    {section.lessons.map((lesson, lessonIndex) => (
                      <div key={lesson.id} className="flex flex-wrap items-center gap-2 px-3 py-2 sm:flex-nowrap">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-ink-soft">
                          {typeIcon(lesson.type)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/instructor/courses/${id}/lessons/${lesson.id}`}
                            className="block truncate text-[12.5px] font-medium text-ink hover:text-brand"
                          >
                            {lesson.title}
                          </Link>
                          <p className="num text-[11px] text-ink-faint">
                            {t(`lesson.type.${lesson.type}` as 'lesson.type.video')}
                            {lesson.durationSeconds
                              ? ` · ${Math.max(1, Math.round(lesson.durationSeconds / 60))} ${t('common.min')}`
                              : ''}
                          </p>
                        </div>
                        <label className="flex items-center gap-1.5 text-[11px] text-ink-soft">
                          {t('instructor.curriculum.freePreview')}
                          <Switch
                            checked={lesson.isFreePreview}
                            onChange={(value) => togglePreview.mutate({ lessonId: lesson.id, value })}
                            label={t('instructor.curriculum.freePreview')}
                          />
                        </label>
                        <div className="flex items-center gap-0.5">
                          <Button variant="ghost" size="sm" disabled={lessonIndex === 0 || order.isPending} onClick={() => moveLesson(sectionIndex, lessonIndex, -1)} aria-label={t('instructor.curriculum.up')}>
                            <ArrowUp size={13} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={lessonIndex === section.lessons.length - 1 || order.isPending}
                            onClick={() => moveLesson(sectionIndex, lessonIndex, 1)}
                            aria-label={t('instructor.curriculum.down')}
                          >
                            <ArrowDown size={13} />
                          </Button>
                          <Button variant="ghost" size="sm" loading={removeLesson.isPending} onClick={() => removeLesson.mutate(lesson.id)} aria-label={t('instructor.curriculum.removeLesson')}>
                            <Trash2 size={13} />
                          </Button>
                        </div>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-end gap-2 bg-surface/40 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <Input
                          value={draft.title}
                          onChange={(event) => setAdding({ ...adding, [section.id]: { ...draft, title: event.target.value } })}
                          placeholder={t('instructor.curriculum.lessonTitlePlaceholder')}
                        />
                      </div>
                      <Select
                        className="w-[130px]"
                        value={draft.type}
                        onChange={(event) => setAdding({ ...adding, [section.id]: { ...draft, type: event.target.value as LessonType } })}
                      >
                        {TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(`lesson.type.${type}` as 'lesson.type.video')}
                          </option>
                        ))}
                      </Select>
                      <Button
                        size="sm"
                        loading={addLesson.isPending && addLesson.variables === section.id}
                        disabled={draft.title.trim().length < 2}
                        onClick={() => addLesson.mutate(section.id)}
                      >
                        <Plus size={14} /> {t('instructor.curriculum.addLesson')}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}

          <div className="card flex flex-wrap items-end gap-2 p-3">
            <div className="min-w-0 flex-1">
              <Field label={t('instructor.curriculum.newSection')}>
                <Input value={sectionTitle} onChange={(event) => setSectionTitle(event.target.value)} placeholder={t('instructor.curriculum.sectionPlaceholder')} />
              </Field>
            </div>
            <Button size="sm" loading={addSection.isPending} disabled={sectionTitle.trim().length < 2} onClick={() => addSection.mutate()}>
              <Plus size={14} /> {t('instructor.curriculum.addSection')}
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <section className="card p-4">
            <h2 className="mb-2 text-[13.5px] font-semibold">{t('instructor.curriculum.summary')}</h2>
            <dl className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between">
                <dt className="text-ink-mute">{t('instructor.curriculum.sections')}</dt>
                <dd className="num font-medium">{sections.length}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-mute">{t('common.lessons')}</dt>
                <dd className="num font-medium">{totals.lessons}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-mute">{t('instructor.curriculum.totalDuration')}</dt>
                <dd className="num font-medium">
                  {totals.minutes} {t('common.min')}
                </dd>
              </div>
            </dl>
          </section>

          <section className="card p-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold">
              <ListChecks size={15} /> {t('instructor.checklist.title')}
            </h2>
            {checklist.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <ul className="space-y-1.5">
                {(checklist.data?.items ?? []).map((item) => (
                  <li key={item.key} className="flex items-start gap-1.5 text-[11.5px]">
                    <span className={item.ok ? 'text-success' : 'text-danger'}>{item.ok ? '✓' : '✕'}</span>
                    <span className={item.ok ? 'text-ink-soft' : 'text-danger'}>{item.message}</span>
                  </li>
                ))}
              </ul>
            )}
            {course.data && (course.data.status === 'draft' || course.data.status === 'rejected') ? (
              <>
                <Button
                  className="mt-3 w-full"
                  size="sm"
                  loading={submit.isPending}
                  disabled={!checklist.data?.canSubmit}
                  onClick={() => submit.mutate()}
                >
                  {t('instructor.courses.submitForReview')}
                </Button>
                {!checklist.data?.canSubmit ? (
                  <p className="mt-1.5 text-[11px] text-ink-mute">{t('instructor.checklist.hint')}</p>
                ) : null}
                <Link to={`/instructor/courses/${id}/submit`} className="mt-2 inline-block text-[11.5px] font-medium text-brand hover:underline">
                  {t('instructor.checklist.openPage')}
                </Link>
              </>
            ) : (
              <p className="mt-3 text-[11px] text-ink-mute">{t('instructor.curriculum.noSubmit')}</p>
            )}
          </section>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-ink-faint">{t('instructor.curriculum.dragHint')}</p>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={t('instructor.curriculum.removeSection')}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirm(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={removeSection.isPending}
              onClick={() => confirm && removeSection.mutate(confirm)}
            >
              {t('instructor.curriculum.confirmDelete')}
            </Button>
          </div>
        }
      >
        <p className="text-[12.5px] text-ink-soft">
          {confirm && confirm.lessonIds.length
            ? t('instructor.curriculum.confirmDeleteBody', { title: confirm.title, count: confirm.lessonIds.length })
            : confirm
              ? t('instructor.curriculum.confirmDeleteEmpty', { title: confirm.title })
              : ''}
        </p>
      </Modal>
    </div>
  );
}
