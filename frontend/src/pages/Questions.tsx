import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageSquare, Search, Send, Trash2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { catalog, discussions, lessons, type Answer, type Question } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Select, Skeleton, Tabs, Textarea, cx, useToast } from '../components/ui';
import { formatDate, relative } from '../lib/format';

function AskForm({ courseId, onDone }: { courseId: string; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [lessonId, setLessonId] = useState('');
  const curriculum = useQuery({ queryKey: ['curriculum', courseId], queryFn: () => lessons.curriculum(courseId) });

  const ask = useMutation({
    mutationFn: () =>
      discussions.ask(courseId, {
        title: title.trim(),
        body: body.trim(),
        ...(lessonId ? { lessonId } : {}),
      }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      setLessonId('');
      toast(t('qa.sent'), 'success');
      onDone();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  return (
    <div className="card p-3.5">
      <p className="text-[12px] font-semibold text-ink">{t('qa.ask')}</p>
      <div className="mt-2 space-y-2">
        <input
          className="field"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t('qa.titlePlaceholder')}
        />
        <Textarea
          rows={3}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder={t('qa.bodyPlaceholder')}
        />
        <Select value={lessonId} onChange={(event) => setLessonId(event.target.value)}>
          <option value="">{t('qa.wholeCourse')}</option>
          {(curriculum.data ?? []).flatMap((section) =>
            section.lessons.map((lesson) => (
              <option key={lesson.id} value={lesson.id}>
                {lesson.title}
              </option>
            )),
          )}
        </Select>
        <Button
          size="sm"
          loading={ask.isPending}
          disabled={title.trim().length < 5 || body.trim().length < 10}
          onClick={() => ask.mutate()}
        >
          <Send size={14} /> {t('qa.send')}
        </Button>
      </div>
    </div>
  );
}

export function CourseQuestionsPage() {
  const { slug = '' } = useParams();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'all' | 'resolved' | 'open'>('all');
  const [search, setSearch] = useState('');
  const [asking, setAsking] = useState(false);

  const course = useQuery({ queryKey: ['course', slug], queryFn: () => catalog.course(slug) });
  const courseId = course.data?.id;
  const questions = useQuery({
    queryKey: ['questions', courseId],
    queryFn: () => discussions.questions(courseId!, { limit: 30 }),
    enabled: !!courseId,
  });

  const rows = useMemo(() => {
    const all = questions.data?.data ?? [];
    const term = search.trim().toLowerCase();
    return all.filter((question) => {
      if (tab === 'resolved' && !question.isResolved) return false;
      if (tab === 'open' && question.isResolved) return false;
      if (!term) return true;
      return `${question.title} ${question.body}`.toLowerCase().includes(term);
    });
  }, [questions.data, tab, search]);

  if (course.isLoading) return <Skeleton className="h-64 w-full" />;
  if (course.isError || !course.data) return <ErrorState message={t('common.error')} onRetry={() => course.refetch()} />;

  return (
    <div className="animate-fade-up mx-auto max-w-[900px]">
      <Link to={`/courses/${slug}`} className="text-[12px] font-medium text-brand hover:underline">
        {course.data.title}
      </Link>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-[19px] leading-tight sm:text-[22px]">{t('qa.title')}</h1>
        <Button size="sm" onClick={() => setAsking((value) => !value)}>
          <MessageSquare size={14} /> {t('qa.ask')}
        </Button>
      </div>

      {asking ? (
        <div className="mt-3">
          <AskForm
            courseId={course.data.id}
            onDone={() => {
              setAsking(false);
              void queryClient.invalidateQueries({ queryKey: ['questions', courseId] });
            }}
          />
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'all', label: t('qa.all') },
            { value: 'open', label: t('qa.unresolved') },
            { value: 'resolved', label: t('qa.resolved') },
          ]}
        />
        <label className="relative ms-auto block w-full sm:w-[320px]">
          <Search size={14} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            className="field pe-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('qa.search')}
          />
        </label>
      </div>

      <div className="mt-3 space-y-2.5">
        {questions.isLoading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)
        ) : rows.length ? (
          rows.map((question) => <QuestionRow key={question.id} question={question} />)
        ) : (
          <EmptyState icon={<MessageSquare />} title={t('qa.empty')} body={t('qa.emptyHint')} />
        )}
      </div>
    </div>
  );
}

function QuestionRow({ question }: { question: Question }) {
  const { t, locale } = useI18n();
  return (
    <Link to={`/questions/${question.id}`} className="card block p-3.5 transition hover:border-brand/30">
      <div className="flex flex-wrap items-start gap-2">
        <p dir="auto" className="min-w-0 flex-1 text-[13.5px] font-semibold text-ink">{question.title}</p>
        {question.isResolved ? (
          <Badge tone="success">
            <CheckCircle2 size={11} /> {t('qa.resolved')}
          </Badge>
        ) : null}
      </div>
      <p dir="auto" className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-mute">{question.body}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-faint">
        <span className="flex items-center gap-1">
          <Avatar name={question.author?.userName ?? ''} src={question.author?.avatar ?? undefined} size={18} />
          {question.author?.userName}
        </span>
        <span>{relative(question.createdAt, locale)}</span>
        <span className="num flex items-center gap-1">
          <MessageSquare size={11} /> {question.answersCount} {t('qa.answers')}
        </span>
      </div>
    </Link>
  );
}

function AnswerCard({
  answer,
  accepted,
  canAccept,
  onAccept,
}: {
  answer: Answer;
  accepted: boolean;
  canAccept: boolean;
  onAccept: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <div
      className={cx(
        'rounded-card border p-3.5',
        accepted ? 'border-success/40 bg-success-soft/30' : answer.isInstructor ? 'border-brand/25 bg-brand/[0.03]' : 'border-surface-line bg-white',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Avatar name={answer.author?.userName ?? ''} src={answer.author?.avatar ?? undefined} size={22} />
        <span dir="auto" className="text-[12px] font-semibold text-ink">{answer.author?.userName}</span>
        {answer.isInstructor ? <Badge tone="brand">{t('qa.instructor')}</Badge> : null}
        {accepted ? (
          <Badge tone="success">
            <CheckCircle2 size={11} /> {t('qa.accepted')}
          </Badge>
        ) : null}
        <span className="ms-auto text-[11px] text-ink-faint">{formatDate(answer.createdAt, locale)}</span>
      </div>
      <p dir="auto" className="mt-1.5 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">{answer.body}</p>
      {canAccept && !accepted ? (
        <button type="button" onClick={onAccept} className="mt-2 text-[11.5px] font-medium text-brand hover:underline">
          {t('qa.accept')}
        </button>
      ) : null}
    </div>
  );
}

export function QuestionThreadPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const question = useQuery({ queryKey: ['question', id], queryFn: () => discussions.question(id) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['question', id] });
  };

  const answer = useMutation({
    mutationFn: () => discussions.answer(id, { body: draft.trim() }),
    onSuccess: () => {
      setDraft('');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const accept = useMutation({
    mutationFn: (answerId: string) => discussions.accept(answerId),
    onSuccess: refresh,
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const remove = useMutation({
    mutationFn: () => discussions.remove(id),
    onSuccess: () => {
      toast(t('qa.deleted'), 'success');
      window.history.back();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  if (question.isLoading) return <Skeleton className="h-64 w-full" />;
  if (question.isError || !question.data) return <ErrorState message={t('common.error')} onRetry={() => question.refetch()} />;

  const data = question.data;
  const answers = [...(data.answers ?? [])].sort((a, b) => {
    if (a.id === data.acceptedAnswerId) return -1;
    if (b.id === data.acceptedAnswerId) return 1;
    return 0;
  });

  return (
    <div className="animate-fade-up mx-auto max-w-[880px]">
      <div className="card p-4">
        <div className="flex flex-wrap items-start gap-2">
          <h1 dir="auto" className="min-w-0 flex-1 text-[17px] font-semibold leading-snug text-ink sm:text-[19px]">{data.title}</h1>
          {data.isResolved ? (
            <Badge tone="success">
              <CheckCircle2 size={11} /> {t('qa.resolved')}
            </Badge>
          ) : (
            <Badge tone="warning">{t('qa.unresolved')}</Badge>
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-faint">
          <Avatar name={data.author?.userName ?? ''} src={data.author?.avatar ?? undefined} size={18} />
          <span dir="auto" className="font-medium text-ink-soft">{data.author?.userName}</span>
          <span>{formatDate(data.createdAt, locale)}</span>
          {data.lesson ? <Badge tone="neutral">{data.lesson.title}</Badge> : null}
          <button
            type="button"
            onClick={() => remove.mutate()}
            className="ms-auto inline-flex items-center gap-1 text-[11px] text-ink-faint hover:text-danger"
          >
            <Trash2 size={12} /> {t('qa.delete')}
          </button>
        </div>
        <p dir="auto" className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">{data.body}</p>
      </div>

      <div className="mt-3 space-y-2.5">
        {answers.map((item) => (
          <AnswerCard
            key={item.id}
            answer={item}
            accepted={item.id === data.acceptedAnswerId}
            canAccept={!data.isResolved}
            onAccept={() => accept.mutate(item.id)}
          />
        ))}
      </div>

      <div className="mt-3 card p-3.5">
        <p className="text-[12px] font-semibold text-ink">{t('qa.yourAnswer')}</p>
        <Textarea
          className="mt-2"
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('qa.answerPlaceholder')}
        />
        <Button className="mt-2" size="sm" loading={answer.isPending} disabled={draft.trim().length < 2} onClick={() => answer.mutate()}>
          <Send size={14} /> {t('qa.send')}
        </Button>
      </div>
    </div>
  );
}
