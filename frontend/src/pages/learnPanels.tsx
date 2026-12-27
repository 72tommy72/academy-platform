import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, ExternalLink, Paperclip, RotateCcw, Send, XCircle } from 'lucide-react';
import { quizzes, submissions as submissionsApi, type Lesson, type QuizAttemptResult } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Skeleton, Textarea, cx, useToast } from '../components/ui';
import { formatDate } from '../lib/format';

/** Question text with `inline code` kept as code instead of showing the backticks. */
function InlineCode({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((part, index) =>
        part.length > 2 && part.startsWith('`') && part.endsWith('`') ? (
          <code
            key={index}
            dir="ltr"
            className="inline-block rounded bg-surface px-1.5 py-0.5 font-mono text-[0.92em] text-ink"
          >
            {part.slice(1, -1)}
          </code>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

/** Taking a quiz: one card per question, then the marked result with the answers. */
export function QuizPanel({ lesson }: { lesson: Lesson }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const quiz = lesson.quiz!;
  const passing = lesson.passingScore ?? 70;
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<QuizAttemptResult | null>(null);

  const submit = useMutation({
    mutationFn: () =>
      quizzes.submit(
        lesson.id,
        quiz.questions.map((question) => ({ questionId: question.id, optionIds: answers[question.id] ?? [] })),
      ),
    onSuccess: (data) => {
      setResult(data);
      void queryClient.invalidateQueries({ queryKey: ['lesson', lesson.id] });
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
      void queryClient.invalidateQueries({ queryKey: ['enrollments'] });
      if (data.passed) toast(t('quiz.passed'), 'success');
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const toggle = (questionId: string, optionId: string, multiple: boolean) => {
    setAnswers((current) => {
      const picked = current[questionId] ?? [];
      if (multiple) {
        return {
          ...current,
          [questionId]: picked.includes(optionId) ? picked.filter((id) => id !== optionId) : [...picked, optionId],
        };
      }
      return { ...current, [questionId]: [optionId] };
    });
  };

  const answeredCount = quiz.questions.filter((question) => (answers[question.id] ?? []).length > 0).length;
  const allAnswered = answeredCount === quiz.questions.length;

  if (result) {
    return (
      <div className="mt-4 max-w-[880px] space-y-3">
        <div
          className={cx(
            'rounded-card border p-4 sm:p-5',
            result.passed ? 'border-success/30 bg-success-soft/40' : 'border-warning/30 bg-warning-soft/40',
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11.5px] font-medium text-ink-mute">{t('quiz.score', { score: result.score })}</p>
              <p className="num text-[30px] font-bold leading-tight text-ink">{result.score}%</p>
              <p className="text-[12px] text-ink-soft">
                {t('quiz.correctOf', { correct: result.correctCount, total: result.questionsCount })}
              </p>
            </div>
            <Badge tone={result.passed ? 'success' : 'warning'}>
              {result.passed ? t('quiz.passed') : t('quiz.failed')}
            </Badge>
          </div>
          {!result.passed ? (
            <p className="mt-3 text-[12px] leading-relaxed text-ink-soft">
              {t('quiz.needPass', { score: result.passingScore })}
            </p>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => {
              setResult(null);
              setAnswers({});
            }}
          >
            <RotateCcw size={14} /> {t('quiz.retake')}
          </Button>
        </div>

        {quiz.questions.map((question, index) => {
          const marked = result.results.find((row) => row.questionId === question.id);
          const picked = answers[question.id] ?? [];
          return (
            <div key={question.id} className="rounded-card border border-surface-line bg-white p-4">
              <div className="flex items-start gap-2">
                <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-[11.5px] font-semibold text-ink-soft">
                  {index + 1}
                </span>
                <p className="flex-1 text-[13.5px] font-medium leading-relaxed text-ink">
                  <InlineCode text={question.prompt} />
                </p>
                {marked ? (
                  marked.correct ? (
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" />
                  ) : (
                    <XCircle size={16} className="mt-0.5 shrink-0 text-danger" />
                  )
                ) : null}
              </div>
              <ul className="mt-2.5 space-y-1.5 ps-8">
                {question.options.map((option) => {
                  const isPicked = picked.includes(option.id);
                  const isKey = marked?.correctOptionIds?.includes(option.id);
                  return (
                    <li
                      key={option.id}
                      className={cx(
                        'flex items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px]',
                        isKey
                          ? 'border-success/40 bg-success-soft/50 text-ink'
                          : isPicked
                            ? 'border-danger/30 bg-danger-soft/40 text-ink'
                            : 'border-surface-line bg-surface/40 text-ink-soft',
                      )}
                    >
                      <span className="num mt-0.5 text-[11px] font-semibold uppercase text-ink-faint">{option.id}</span>
                      <span className="flex-1 leading-relaxed">{option.text}</span>
                      {isKey ? <span className="shrink-0 text-[10.5px] font-medium text-success">{t('quiz.answerKey')}</span> : null}
                    </li>
                  );
                })}
              </ul>
              {marked?.explanation ? (
                <p className="mt-2 rounded-xl bg-surface/70 px-3 py-2 text-[11.5px] leading-relaxed text-ink-soft">
                  <strong className="font-semibold text-ink">{t('quiz.explanation')}: </strong>
                  {marked.explanation}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="mt-4 max-w-[880px] space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-card border border-surface-line bg-white px-3.5 py-2.5">
        <span className="text-[12px] font-medium text-ink">
          {t('quiz.progress', { current: Math.min(answeredCount + 1, quiz.questions.length), total: quiz.questions.length })}
        </span>
        <Badge tone="brand">{t('quiz.passing', { score: passing })}</Badge>
        {quiz.bestScore !== null ? <Badge tone="neutral">{t('quiz.best', { score: quiz.bestScore })}</Badge> : null}
        {quiz.attempts ? <span className="num text-[11px] text-ink-faint">{t('quiz.attempts', { count: quiz.attempts })}</span> : null}
      </div>

      {quiz.questions.map((question, index) => {
        const picked = answers[question.id] ?? [];
        return (
          <div key={question.id} className="rounded-card border border-surface-line bg-white p-4">
            <div className="flex items-start gap-2">
              <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11.5px] font-semibold text-brand">
                {index + 1}
              </span>
              <div className="flex-1">
                <p className="text-[13.5px] font-medium leading-relaxed text-ink">
                  <InlineCode text={question.prompt} />
                </p>
                {question.multiple ? <p className="mt-0.5 text-[11px] text-ink-faint">{t('quiz.multiple')}</p> : null}
              </div>
            </div>
            <ul className="mt-2.5 space-y-1.5 ps-8">
              {question.options.map((option) => {
                const isPicked = picked.includes(option.id);
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      onClick={() => toggle(question.id, option.id, question.multiple)}
                      className={cx(
                        'flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-start text-[12.5px] transition',
                        isPicked
                          ? 'border-brand bg-brand/5 text-ink'
                          : 'border-surface-line bg-surface/40 text-ink-soft hover:border-brand/40 hover:bg-white',
                      )}
                    >
                      <span
                        className={cx(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border',
                          question.multiple ? 'rounded-[5px]' : 'rounded-full',
                          isPicked ? 'border-brand bg-brand text-white' : 'border-surface-line bg-white',
                        )}
                      >
                        {isPicked ? <Check size={11} /> : null}
                      </span>
                      <span className="flex-1 leading-relaxed">{option.text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}

      <div className="sticky bottom-[76px] z-30 flex flex-wrap items-center gap-3 rounded-card border border-surface-line bg-white/95 px-3.5 py-3 shadow-card backdrop-blur md:static md:bg-white md:shadow-none">
        <Button loading={submit.isPending} disabled={!allAnswered} onClick={() => submit.mutate()}>
          <Send size={14} /> {submit.isPending ? t('quiz.submitting') : t('quiz.submit')}
        </Button>
        {!allAnswered ? (
          <span className="num text-[11.5px] text-ink-faint">
            {t('quiz.answerAll')} ({answeredCount}/{quiz.questions.length})
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Handing in an assignment and reading the instructor's verdict. */
export function AssignmentPanel({ lesson }: { lesson: Lesson }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const mine = useQuery({ queryKey: ['submissions', lesson.id], queryFn: () => submissionsApi.mine(lesson.id) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['submissions', lesson.id] });
    void queryClient.invalidateQueries({ queryKey: ['lesson', lesson.id] });
    void queryClient.invalidateQueries({ queryKey: ['progress'] });
  };

  const handIn = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      if (text.trim()) form.append('text', text.trim());
      if (link.trim()) form.append('link', link.trim());
      if (file) form.append('file', file);
      return submissionsApi.handIn(lesson.id, form);
    },
    onSuccess: () => {
      setText('');
      setLink('');
      setFile(null);
      toast(t('assignment.done'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const withdraw = useMutation({
    mutationFn: (id: string) => submissionsApi.withdraw(id),
    onSuccess: refresh,
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const versions = mine.data?.submissions ?? [];
  const statusTone = (status: string) =>
    status === 'passed' ? 'success' : status === 'needs_revision' ? 'warning' : status === 'submitted' ? 'brand' : 'neutral';
  const statusLabel = (status: string) =>
    status === 'passed'
      ? t('assignment.passed')
      : status === 'needs_revision'
        ? t('assignment.needsRevision')
        : status === 'submitted'
          ? t('assignment.waiting')
          : t('assignment.notSubmitted');

  return (
    <div className="mt-3 max-w-[880px] space-y-3">
      {mine.data?.canSubmit ? (
        <div className="rounded-card border border-surface-line bg-white p-4">
          <p className="text-[12px] font-semibold text-ink">{t('assignment.handIn')}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-faint">{t('assignment.hint')}</p>
          <div className="mt-2.5 space-y-2">
            <div>
              <label className="label" htmlFor="assignment-text">
                {t('assignment.text')}
              </label>
              <Textarea
                id="assignment-text"
                rows={4}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={t('assignment.textPlaceholder')}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="assignment-link">
                  {t('assignment.link')}
                </label>
                <input
                  id="assignment-link"
                  className="field"
                  dir="ltr"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  placeholder="https://"
                />
              </div>
              <div>
                <label className="label" htmlFor="assignment-file">
                  {t('assignment.file')}
                </label>
                <label
                  htmlFor="assignment-file"
                  className="field flex cursor-pointer items-center justify-between gap-2 text-[12px]"
                >
                  <span className={cx('truncate', file ? 'text-ink' : 'text-ink-faint')}>
                    {file ? file.name : t('assignment.chooseFile')}
                  </span>
                  <span className="shrink-0 rounded-lg bg-surface px-2 py-1 text-[11.5px] font-medium text-ink">
                    {t('assignment.browse')}
                  </span>
                </label>
                <input
                  id="assignment-file"
                  type="file"
                  className="sr-only"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </div>
            </div>
          </div>
          <Button
            className="mt-3"
            loading={handIn.isPending}
            disabled={!text.trim() && !link.trim() && !file}
            onClick={() => handIn.mutate()}
          >
            <Paperclip size={14} /> {t('assignment.handIn')}
          </Button>
        </div>
      ) : mine.data && mine.data.status === 'submitted' ? (
        <p className="rounded-card border border-brand/20 bg-brand/5 px-3.5 py-2.5 text-[11.5px] text-ink-soft">
          {t('assignment.blocked')}
        </p>
      ) : null}

      <div className="rounded-card border border-surface-line bg-white p-4">
        <p className="text-[12px] font-semibold text-ink">{t('assignment.versions')}</p>
        {mine.isLoading ? (
          <Skeleton className="mt-2 h-16 w-full" />
        ) : versions.length ? (
          <ul className="mt-2 space-y-2">
            {versions.map((version) => (
              <li key={version.id} className="rounded-xl border border-surface-line bg-surface/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num text-[11.5px] font-semibold text-ink">{t('assignment.version', { n: version.attempt })}</span>
                  <Badge tone={statusTone(version.status)}>{statusLabel(version.status)}</Badge>
                  <span className="text-[11px] text-ink-faint">{formatDate(version.createdAt, locale)}</span>
                  {version.score !== null ? (
                    <span className="num text-[11px] text-ink-soft">{t('assignment.score', { score: version.score })}</span>
                  ) : null}
                  {version.status === 'submitted' ? (
                    <button
                      type="button"
                      className="ms-auto text-[11px] font-medium text-danger hover:underline"
                      onClick={() => withdraw.mutate(version.id)}
                    >
                      {t('assignment.withdraw')}
                    </button>
                  ) : null}
                </div>
                {version.text ? (
                  <p className="mt-1.5 whitespace-pre-line text-[12px] leading-relaxed text-ink-soft">{version.text}</p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  {version.link ? (
                    <a
                      href={version.link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-brand hover:underline"
                      dir="ltr"
                    >
                      <ExternalLink size={12} /> {version.link}
                    </a>
                  ) : null}
                  {version.file ? (
                    <a
                      href={version.file.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-brand hover:underline"
                    >
                      <Paperclip size={12} /> {version.file.name}
                    </a>
                  ) : null}
                </div>
                {version.feedback ? (
                  <p className="mt-2 rounded-lg bg-white px-2.5 py-2 text-[11.5px] leading-relaxed text-ink-soft">
                    <strong className="font-semibold text-ink">{t('assignment.feedback')}: </strong>
                    {version.feedback}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[11.5px] text-ink-faint">{t('assignment.empty')}</p>
        )}
      </div>
    </div>
  );
}
