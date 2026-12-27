import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Clock, Download, ExternalLink, Paperclip, RotateCcw } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { submissions as submissionsApi, type Submission } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, ErrorState, Field, Input, Skeleton, Textarea, cx, useToast } from '../../components/ui';
import { formatDateTime, relative } from '../../lib/format';

function statusLabelFor(status: string, t: (key: 'assignment.passed' | 'assignment.needsRevision' | 'assignment.waiting') => string) {
  return status === 'passed' ? t('assignment.passed') : status === 'needs_revision' ? t('assignment.needsRevision') : t('assignment.waiting');
}

/** One version of the work: text, link and file, as the student handed it in. */
function WorkBlock({ submission }: { submission: Submission }) {
  const { t, locale } = useI18n();
  return (
    <div className="space-y-2.5">
      {submission.text ? (
        <div className="rounded-xl bg-surface/60 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-soft">
          {submission.text.split(/\n{2,}/).map((block, index) => (
            <p key={index} className="bidi-plain mb-2 last:mb-0">
              {block}
            </p>
          ))}
        </div>
      ) : null}
      {submission.link ? (
        <a
          href={submission.link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1.5 text-[12px] font-medium text-brand hover:underline"
          dir="ltr"
        >
          <ExternalLink size={13} className="shrink-0" /> <span className="truncate">{submission.link}</span>
        </a>
      ) : null}
      {submission.file ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-surface-line px-3 py-2">
          <Paperclip size={14} className="shrink-0 text-ink-faint" />
          <span dir="auto" className="min-w-0 flex-1 truncate text-[12px] text-ink">{submission.file.name}</span>
          <a href={submission.file.url} target="_blank" rel="noreferrer">
            <Button size="sm" variant="secondary">
              <Download size={13} /> {t('instructor.review.download')}
            </Button>
          </a>
          <p className="w-full text-[10.5px] text-ink-faint">{t('instructor.review.linkValid')}</p>
        </div>
      ) : null}
      <p className="flex items-center gap-1.5 text-[11px] text-ink-faint">
        <Clock size={11} /> {formatDateTime(submission.createdAt, locale)} · {relative(submission.createdAt, locale)}
      </p>
    </div>
  );
}

export function SubmissionReviewPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const query = useQuery({ queryKey: ['submission', id], queryFn: () => submissionsApi.get(id) });
  const [verdict, setVerdict] = useState<'passed' | 'needs_revision'>('passed');
  const [score, setScore] = useState('');
  const [feedback, setFeedback] = useState('');
  const [versionId, setVersionId] = useState<string | null>(null);

  const review = useMutation({
    mutationFn: () =>
      submissionsApi.review(id, {
        status: verdict,
        ...(score.trim() ? { score: Number(score) } : {}),
        ...(feedback.trim() ? { feedback: feedback.trim() } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['submission', id] });
      void queryClient.invalidateQueries({ queryKey: ['submissions-queue'] });
      toast(t('review.done'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  if (query.isLoading) return <Skeleton className="h-80 w-full" />;
  if (query.isError || !query.data) {
    return <ErrorState message={t('common.error')} onRetry={() => query.refetch()} retryLabel={t('common.retry')} />;
  }

  const data = query.data;
  const versions = [data, ...(data.otherVersions ?? [])].sort((a, b) => b.attempt - a.attempt);
  const shown = versions.find((version) => version.id === versionId) ?? data;
  const decided = data.status !== 'submitted';
  const needsFeedback = verdict === 'needs_revision' && !feedback.trim();

  return (
    <div className="animate-fade-up mx-auto max-w-[1280px]">
      <Link to="/instructor/submissions" className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.review.title')}
      </Link>

      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold">{t('instructor.review.reviewTitle')}</h1>
          <p className="text-[12px] text-ink-mute">
            {data.lesson?.title} · {data.course?.title}
          </p>
        </div>
        <Badge tone={decided ? (data.status === 'passed' ? 'success' : 'warning') : 'brand'}>
          {statusLabelFor(data.status, t)}
        </Badge>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          <section className="card p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <Avatar name={data.student?.userName ?? ''} src={data.student?.avatar ?? undefined} size={34} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-ink">{data.student?.userName ?? '—'}</p>
                <p className="num text-[11px] text-ink-faint">
                  {t('instructor.review.versionOf', { n: shown.attempt })} · {formatDateTime(shown.createdAt, locale)}
                </p>
              </div>
              {shown.id !== data.id ? <Badge tone="neutral">{t('instructor.review.oldVersion')}</Badge> : null}
            </div>
            <WorkBlock submission={shown} />
            {shown.score != null || shown.feedback ? (
              <div className="mt-3 rounded-xl border border-surface-line bg-surface/40 px-3 py-2.5">
                {shown.score != null ? (
                  <p className="num text-[12px] font-medium text-ink">
                    {t('instructor.review.grade')}: {shown.score}/100
                  </p>
                ) : null}
                {shown.feedback ? <p className="bidi-plain mt-1 text-[12px] text-ink-soft">{shown.feedback}</p> : null}
              </div>
            ) : null}
          </section>

          {versions.length > 1 ? (
            <section className="card p-4">
              <h2 className="mb-2 text-[13.5px] font-semibold">{t('instructor.review.versions')}</h2>
              <ul className="divide-y divide-surface-line">
                {versions.map((version) => (
                  <li key={version.id} className="flex items-center gap-2 py-2">
                    <span className="num text-[12px] font-medium text-ink">#{version.attempt}</span>
                    <span className="num text-[11px] text-ink-faint">{formatDateTime(version.createdAt, locale)}</span>
                    <Badge tone={version.status === 'passed' ? 'success' : version.status === 'needs_revision' ? 'warning' : 'brand'}>
                      {statusLabelFor(version.status, t)}
                    </Badge>
                    {version.id === data.id ? (
                      <span className="ms-auto text-[11px] text-ink-faint">{t('instructor.review.current')}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setVersionId(version.id === shown.id ? null : version.id)}
                        className="ms-auto text-[11.5px] font-medium text-brand hover:underline"
                      >
                        {version.id === shown.id ? t('instructor.review.backToCurrent') : t('instructor.review.viewVersion')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="space-y-3">
          <section className="card p-4">
            <h2 className="mb-2 text-[13.5px] font-semibold">{t('instructor.review.panel')}</h2>
            {decided ? (
              <p className="rounded-xl bg-surface/60 px-3 py-2.5 text-[12px] text-ink-soft">
                {data.status === 'passed' ? t('instructor.review.alreadyPassed') : t('instructor.review.alreadyRevision')}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setVerdict('passed')}
                    className={cx(
                      'flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-start transition',
                      verdict === 'passed' ? 'border-success/40 bg-success-soft' : 'border-surface-line bg-white hover:border-success/30',
                    )}
                  >
                    <span
                      className={cx(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                        verdict === 'passed' ? 'border-success bg-success text-white' : 'border-surface-line',
                      )}
                    >
                      {verdict === 'passed' ? <CheckCircle2 size={10} /> : null}
                    </span>
                    <span>
                      <span className="block text-[12.5px] font-medium text-ink">{t('instructor.review.approveOption')}</span>
                      <span className="block text-[11px] text-ink-mute">{t('instructor.review.approveHint')}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVerdict('needs_revision')}
                    className={cx(
                      'flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-start transition',
                      verdict === 'needs_revision' ? 'border-warning/40 bg-warning-soft' : 'border-surface-line bg-white hover:border-warning/30',
                    )}
                  >
                    <span
                      className={cx(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                        verdict === 'needs_revision' ? 'border-warning bg-warning text-white' : 'border-surface-line',
                      )}
                    >
                      {verdict === 'needs_revision' ? <RotateCcw size={10} /> : null}
                    </span>
                    <span>
                      <span className="block text-[12.5px] font-medium text-ink">{t('instructor.review.revisionOption')}</span>
                      <span className="block text-[11px] text-ink-mute">{t('instructor.review.revisionHint')}</span>
                    </span>
                  </button>
                </div>

                <Field label={t('instructor.review.score')} hint={t('instructor.review.scoreHint')}>
                  <Input
                    className="num w-[120px]"
                    dir="ltr"
                    inputMode="numeric"
                    placeholder="0–100"
                    value={score}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/[^\d]/g, '').slice(0, 3);
                      setScore(digits && Number(digits) > 100 ? '100' : digits);
                    }}
                  />
                </Field>

                <Field
                  label={t('review.feedback')}
                  hint={verdict === 'needs_revision' ? t('instructor.review.feedbackRequired') : t('instructor.review.feedbackOptional')}
                  error={needsFeedback ? t('instructor.review.feedbackError') : undefined}
                >
                  <Textarea
                    rows={5}
                    className="leading-relaxed"
                    placeholder={t('review.feedbackPlaceholder')}
                    value={feedback}
                    onChange={(event) => setFeedback(event.target.value)}
                  />
                </Field>

                <Button className="w-full" loading={review.isPending} disabled={needsFeedback} onClick={() => review.mutate()}>
                  {t('review.send')}
                </Button>
              </div>
            )}
          </section>

          <section className="card p-4">
            <h2 className="mb-2 text-[13.5px] font-semibold">{t('instructor.review.studentCard')}</h2>
            <p className="text-[12px] text-ink-soft">{data.student?.userName ?? '—'}</p>
            <p className="num mt-0.5 text-[11px] text-ink-faint">{t('instructor.review.attempts', { n: versions.length })}</p>
            <Link to={`/instructor/courses/${data.courseId}/curriculum`} className="mt-2 inline-block text-[11.5px] font-medium text-brand hover:underline">
              {t('instructor.checklist.backToCurriculum')}
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
