import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageCircle, Search, Trash2 } from 'lucide-react';
import { catalog, discussions, teaching, type Question } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Input, Select, Skeleton, Switch, Textarea, cx, useToast } from '../../components/ui';
import { formatDateTime, relative } from '../../lib/format';

export function InstructorQuestionsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [courseId, setCourseId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [unresolvedOnly, setUnresolvedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const courses = useQuery({ queryKey: ['courses', 'mine', 'all'], queryFn: () => catalog.mine({ limit: 50 }) });
  // Open on a course that actually has questions, so the inbox never starts empty.
  const [defaultCourse, setDefaultCourse] = useState('');
  useEffect(() => {
    const list = courses.data?.data ?? [];
    if (!list.length || defaultCourse) return;
    let cancelled = false;
    void (async () => {
      for (const course of list) {
        try {
          const page = await discussions.questions(course.id, { limit: 1 });
          if (cancelled) return;
          if (page.meta.total > 0) {
            setDefaultCourse(course.id);
            return;
          }
        } catch {
          /* a course that fails to answer is skipped */
        }
      }
      if (!cancelled) setDefaultCourse(list[0].id);
    })();
    return () => {
      cancelled = true;
    };
  }, [courses.data, defaultCourse]);

  const activeCourse = courseId || defaultCourse || courses.data?.data?.[0]?.id || '';

  const curriculum = useQuery({
    queryKey: ['curriculum', activeCourse],
    queryFn: () => teaching.curriculum(activeCourse),
    enabled: !!activeCourse,
  });

  const questions = useQuery({
    queryKey: ['instructor-questions', activeCourse, lessonId, unresolvedOnly, search],
    queryFn: () =>
      discussions.questions(activeCourse, {
        limit: 50,
        ...(lessonId ? { lessonId } : {}),
        ...(unresolvedOnly ? { unresolved: true } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      }),
    enabled: !!activeCourse,
  });

  const thread = useQuery({
    queryKey: ['question', selected],
    queryFn: () => discussions.question(selected!),
    enabled: !!selected,
  });

  const rows = questions.data?.data ?? [];
  useEffect(() => {
    if (!selected && rows.length) setSelected(rows[0].id);
  }, [rows, selected]);

  const lessons = useMemo(() => (curriculum.data ?? []).flatMap((section) => section.lessons), [curriculum.data]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['instructor-questions'] });
    void queryClient.invalidateQueries({ queryKey: ['question'] });
  };

  const answer = useMutation({
    mutationFn: () => discussions.answer(selected!, { body: draft.trim() }),
    onSuccess: () => {
      setDraft('');
      refresh();
      toast(t('instructor.questions.answered'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const accept = useMutation({
    mutationFn: (answerId: string) => discussions.accept(answerId),
    onSuccess: refresh,
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const dropQuestion = useMutation({
    mutationFn: (id: string) => discussions.remove(id),
    onSuccess: () => {
      setSelected(null);
      refresh();
      toast(t('instructor.questions.deleted'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const dropAnswer = useMutation({
    mutationFn: (id: string) => discussions.removeAnswer(id),
    onSuccess: refresh,
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const current: Question | undefined = thread.data;
  const lessonTitle = (row: Question) => lessons.find((lesson) => lesson.id === row.lessonId)?.title ?? row.lesson?.title ?? t('instructor.questions.courseLevel');

  return (
    <div className="animate-fade-up mx-auto max-w-[1440px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold sm:text-[22px]">{t('instructor.questions.title')}</h1>
          <p className="text-[12px] text-ink-mute">{t('instructor.questions.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute inset-y-0 end-2.5 my-auto text-ink-faint" />
            <Input className="w-[210px] pe-8" placeholder={t('instructor.questions.search')} value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <Select dir="rtl" className="w-[190px] text-start" value={lessonId} onChange={(event) => setLessonId(event.target.value)} aria-label={t('instructor.questions.lesson')}>
            <option value="">{t('instructor.questions.allLessons')}</option>
            {lessons.map((lesson) => (
              <option key={lesson.id} value={lesson.id}>
                {'\u200F'}{lesson.title}
              </option>
            ))}
          </Select>
          <Select dir="rtl" className="w-[210px] text-start" value={activeCourse} onChange={(event) => { setCourseId(event.target.value); setLessonId(''); setSelected(null); }} aria-label={t('instructor.questions.course')}>
            {(courses.data?.data ?? []).map((course) => (
              <option key={course.id} value={course.id}>
                {'\u200F'}{course.title}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <Switch checked={unresolvedOnly} onChange={setUnresolvedOnly} label={t('instructor.questions.unresolvedOnly')} />
        <span className="text-[11.5px] text-ink-mute">{t('instructor.questions.unresolvedOnly')}</span>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[380px_1fr]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
            <h2 className="text-[13.5px] font-semibold">{t('instructor.questions.list')}</h2>
            <span className="num text-[11.5px] text-ink-faint">{rows.length}</span>
          </div>
          {questions.isLoading ? (
            <div className="space-y-2 p-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : questions.isError ? (
            <div className="p-4">
              <ErrorState message={t('common.error')} onRetry={() => questions.refetch()} retryLabel={t('common.retry')} />
            </div>
          ) : rows.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={<MessageCircle size={22} />} title={t('instructor.questions.empty')} body={t('instructor.questions.emptyHint')} />
            </div>
          ) : (
            <ul className="max-h-[560px] divide-y divide-surface-line overflow-y-auto">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(row.id)}
                    className={cx('block w-full px-3.5 py-2.5 text-start transition', selected === row.id ? 'bg-brand/[0.06]' : 'hover:bg-surface/60')}
                  >
                    <div className="flex items-center gap-1.5">
                      <Avatar name={row.author?.userName ?? ''} src={row.author?.avatar ?? undefined} size={20} />
                      <span dir="auto" className="truncate text-[11.5px] text-ink-soft">{row.author?.userName}</span>
                      <span className="ms-auto shrink-0 text-[10.5px] text-ink-faint">{relative(row.createdAt, locale)}</span>
                    </div>
                    <p dir="auto" className="mt-1 line-clamp-2 text-[12.5px] font-medium text-ink">{row.title}</p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="truncate text-[10.5px] text-ink-faint">{lessonTitle(row)}</span>
                      <span className="num ms-auto shrink-0 text-[10.5px] text-ink-faint">
                        {row.answersCount} {t('instructor.questions.answers')}
                      </span>
                      {row.isResolved ? <Badge tone="success">{t('instructor.questions.resolved')}</Badge> : null}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card min-h-[520px] overflow-hidden">
          {!selected ? (
            <div className="p-8">
              <EmptyState icon={<MessageCircle size={22} />} title={t('instructor.questions.pickOne')} />
            </div>
          ) : thread.isLoading || !current ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <div className="flex h-full flex-col">
              <div className="border-b border-surface-line px-4 py-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="text-[13.5px] font-semibold text-ink">{current.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-faint">
                      <span dir="auto">{current.author?.userName}</span>
                      <span>·</span>
                      <span>{lessonTitle(current)}</span>
                      <span>·</span>
                      <span className="num">{formatDateTime(current.createdAt, locale)}</span>
                    </p>
                  </div>
                  {current.isResolved ? <Badge tone="success">{t('instructor.questions.resolved')}</Badge> : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('instructor.questions.deleteQuestion')}
                    loading={dropQuestion.isPending}
                    onClick={() => dropQuestion.mutate(current.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
                <p dir="auto" className="bidi-plain mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">{current.body}</p>
              </div>

              <div className="max-h-[330px] space-y-2 overflow-y-auto px-4 py-3">
                {(current.answers ?? []).length === 0 ? (
                  <p className="text-[12px] text-ink-mute">{t('instructor.questions.noAnswers')}</p>
                ) : (
                  (current.answers ?? []).map((item) => (
                    <div
                      key={item.id}
                      className={cx(
                        'rounded-xl border px-3 py-2',
                        item.id === current.acceptedAnswerId ? 'border-success/40 bg-success-soft' : 'border-surface-line bg-white',
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <Avatar name={item.author?.userName ?? ''} src={item.author?.avatar ?? undefined} size={20} />
                        <span dir="auto" className="text-[11.5px] font-medium text-ink">{item.author?.userName}</span>
                        {item.isInstructor ? <Badge tone="brand">{t('qa.instructor')}</Badge> : null}
                        {item.id === current.acceptedAnswerId ? <Badge tone="success">{t('instructor.questions.accepted')}</Badge> : null}
                        <span className="num ms-auto text-[10.5px] text-ink-faint">{relative(item.createdAt, locale)}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('instructor.questions.deleteAnswer')}
                          loading={dropAnswer.isPending && dropAnswer.variables === item.id}
                          onClick={() => dropAnswer.mutate(item.id)}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </div>
                      <p dir="auto" className="bidi-plain mt-1 whitespace-pre-line text-[12px] leading-relaxed text-ink-soft">{item.body}</p>
                      {item.id !== current.acceptedAnswerId ? (
                        <button
                          type="button"
                          onClick={() => accept.mutate(item.id)}
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline"
                        >
                          <CheckCircle2 size={11} /> {t('instructor.questions.acceptAnswer')}
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>

              <div className="mt-auto border-t border-surface-line px-4 py-3">
                <Textarea
                  rows={3}
                  className="leading-relaxed"
                  placeholder={t('instructor.questions.answerPlaceholder')}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <div className="mt-2 flex items-center justify-between">
                  <p className="text-[10.5px] text-ink-faint">{t('instructor.questions.answerNote')}</p>
                  <Button size="sm" loading={answer.isPending} disabled={draft.trim().length < 2} onClick={() => answer.mutate()}>
                    {t('instructor.questions.sendAnswer')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
