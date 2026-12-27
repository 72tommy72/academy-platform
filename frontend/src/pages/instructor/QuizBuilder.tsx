import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { api, teaching } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, ErrorState, Field, Input, Skeleton, Textarea, useToast } from '../../components/ui';

interface OwnerQuestion {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  correctOptionIds: string[];
  multiple: boolean;
  explanation: string | null;
}

interface OwnerQuiz {
  lessonId: string;
  passingScore: number;
  questions: OwnerQuestion[];
}

type DraftQuestion = { prompt: string; options: string[]; correct: number[]; explanation: string };

const emptyQuestion = (): DraftQuestion => ({ prompt: '', options: ['', ''], correct: [], explanation: '' });

export function QuizBuilderPage() {
  const { courseId = '', lessonId = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const quiz = useQuery({ queryKey: ['quiz', 'edit', lessonId], queryFn: () => api.get<OwnerQuiz>(`/lessons/${lessonId}/quiz`) });
  const lesson = useQuery({ queryKey: ['lesson', 'edit', lessonId], queryFn: () => teaching.lesson(lessonId) });

  const [passingScore, setPassingScore] = useState(70);
  const [questions, setQuestions] = useState<DraftQuestion[]>([emptyQuestion()]);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    const data = quiz.data;
    if (!data) return;
    setPassingScore(data.passingScore ?? 70);
    setQuestions(
      data.questions.length
        ? data.questions.map((question) => ({
            prompt: question.prompt,
            options: question.options.map((option) => option.text),
            correct: question.options
              .map((option, index) => (question.correctOptionIds.includes(option.id) ? index : -1))
              .filter((index) => index >= 0),
            explanation: question.explanation ?? '',
          }))
        : [emptyQuestion()],
    );
  }, [quiz.data]);

  const save = useMutation({
    mutationFn: () =>
      api.put<OwnerQuiz>(`/lessons/${lessonId}/quiz`, {
        passingScore,
        questions: questions.map((question) => ({
          prompt: question.prompt.trim(),
          options: question.options.map((option) => option.trim()),
          correct: question.correct,
          explanation: question.explanation.trim() || undefined,
        })),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['quiz', 'edit', lessonId] });
      toast(t('instructor.quiz.saved'), 'success');
    },
    onError: (error) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const questionError = (question: DraftQuestion) => {
    if (question.prompt.trim().length < 3) return t('instructor.quiz.errorPrompt');
    const filled = question.options.filter((option) => option.trim().length > 0);
    if (filled.length < 2) return t('instructor.quiz.errorOptions');
    if (question.correct.length === 0) return t('instructor.quiz.errorCorrect');
    if (question.correct.some((index) => !question.options[index]?.trim())) return t('instructor.quiz.errorCorrectMissing');
    return '';
  };

  const errors = questions.map(questionError);
  const valid = errors.every((error) => !error);

  const patchQuestion = (index: number, next: DraftQuestion) =>
    setQuestions(questions.map((question, i) => (i === index ? next : question)));

  const toggleCorrect = (question: DraftQuestion, optionIndex: number) => {
    const has = question.correct.includes(optionIndex);
    return { ...question, correct: has ? question.correct.filter((i) => i !== optionIndex) : [...question.correct, optionIndex] };
  };

  if (quiz.isLoading) return <Skeleton className="h-72 w-full" />;
  if (quiz.isError) {
    return <ErrorState message={t('common.error')} onRetry={() => quiz.refetch()} retryLabel={t('common.retry')} />;
  }

  return (
    <div className="animate-fade-up mx-auto max-w-[980px]">
      <Link
        to={`/instructor/courses/${courseId}/lessons/${lessonId}`}
        className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
      >
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.lesson.title')}
      </Link>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold">{t('instructor.quiz.title')}</h1>
          <p dir="auto" className="text-[12px] text-ink-mute">{lesson.data?.title}</p>
        </div>
        <Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
          {t('instructor.quiz.save')}
        </Button>
      </div>

      <section className="card mt-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold">{t('instructor.quiz.passingScore')}</p>
            <p className="text-[11.5px] text-ink-mute">{t('instructor.quiz.passingScoreHint')}</p>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={passingScore}
              onChange={(event) => setPassingScore(Number(event.target.value))}
              className="w-[220px] accent-brand"
              aria-label={t('instructor.quiz.passingScore')}
            />
            <span className="num w-12 text-[15px] font-bold text-brand" dir="ltr">
              {passingScore}%
            </span>
          </div>
        </div>
      </section>

      <div className="mt-3 space-y-3">
        {questions.map((question, index) => (
          <section key={index} className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="num flex h-6 w-6 items-center justify-center rounded-lg bg-brand-soft text-[12px] font-bold text-brand">
                  {index + 1}
                </span>
                {question.correct.length > 1 ? <Badge tone="warning">{t('instructor.quiz.multiple')}</Badge> : null}
              </div>
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => {
                    const next = [...questions];
                    [next[index - 1], next[index]] = [next[index], next[index - 1]];
                    setQuestions(next);
                  }}
                  aria-label={t('instructor.curriculum.up')}
                >
                  <ArrowUp size={14} />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={index === questions.length - 1}
                  onClick={() => {
                    const next = [...questions];
                    [next[index + 1], next[index]] = [next[index], next[index + 1]];
                    setQuestions(next);
                  }}
                  aria-label={t('instructor.curriculum.down')}
                >
                  <ArrowDown size={14} />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={questions.length === 1}
                  onClick={() => setQuestions(questions.filter((_, i) => i !== index))}
                  aria-label={t('instructor.quiz.removeQuestion')}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            </div>

            <div className="mt-2.5 space-y-2.5">
              <Field label={t('instructor.quiz.prompt')}>
                <Textarea
                  rows={2}
                  value={question.prompt}
                  onChange={(event) => patchQuestion(index, { ...question, prompt: event.target.value })}
                  placeholder={t('instructor.quiz.promptPlaceholder')}
                />
              </Field>

              <div>
                <p className="label">{t('instructor.quiz.options')}</p>
                <div className="space-y-1.5">
                  {question.options.map((option, optionIndex) => (
                    <div key={optionIndex} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => patchQuestion(index, toggleCorrect(question, optionIndex))}
                        className={
                          question.correct.includes(optionIndex)
                            ? 'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-success text-white'
                            : 'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-surface-line text-ink-faint hover:border-success hover:text-success'
                        }
                        aria-label={t('instructor.quiz.markCorrect')}
                        aria-pressed={question.correct.includes(optionIndex)}
                      >
                        <CheckCircle2 size={15} />
                      </button>
                      <Input
                        value={option}
                        onChange={(event) => {
                          const next = [...question.options];
                          next[optionIndex] = event.target.value;
                          patchQuestion(index, { ...question, options: next });
                        }}
                        placeholder={t('instructor.quiz.optionPlaceholder', { number: optionIndex + 1 })}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={question.options.length <= 2}
                        onClick={() =>
                          patchQuestion(index, {
                            ...question,
                            options: question.options.filter((_, i) => i !== optionIndex),
                            correct: question.correct
                              .filter((i) => i !== optionIndex)
                              .map((i) => (i > optionIndex ? i - 1 : i)),
                          })
                        }
                        aria-label={t('instructor.quiz.removeOption')}
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  ))}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  disabled={question.options.length >= 10}
                  onClick={() => patchQuestion(index, { ...question, options: [...question.options, ''] })}
                >
                  <Plus size={13} /> {t('instructor.quiz.addOption')}
                </Button>
              </div>

              <Field label={t('instructor.quiz.explanation')} hint={t('instructor.quiz.explanationHint')}>
                <Textarea
                  rows={2}
                  value={question.explanation}
                  onChange={(event) => patchQuestion(index, { ...question, explanation: event.target.value })}
                />
              </Field>

              {showErrors && errors[index] ? (
                <p className="text-[12px] text-danger">
                  {t('instructor.quiz.questionLabel', { number: index + 1 })}: {errors[index]}
                </p>
              ) : null}
            </div>
          </section>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" disabled={questions.length >= 100} onClick={() => setQuestions([...questions, emptyQuestion()])}>
          <Plus size={14} /> {t('instructor.quiz.addQuestion')}
        </Button>
        <Button size="sm" loading={save.isPending} onClick={() => { setShowErrors(true); if (valid) save.mutate(); }} className="ms-auto">
          {t('instructor.quiz.save')}
        </Button>
      </div>
      {!valid && showErrors ? <p className="mt-2 text-[11.5px] text-danger">{t('instructor.quiz.fixErrors')}</p> : null}
    </div>
  );
}
