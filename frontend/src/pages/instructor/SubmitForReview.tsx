import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, CircleAlert, ListChecks, Lock, Send, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { teaching, type Course } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, ErrorState, Skeleton, useToast } from '../../components/ui';
import { arNoun } from '../../lib/plural';

export function SubmitForReviewPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const course = useQuery({ queryKey: ['course', 'edit', id], queryFn: () => teaching.course(id) });
  const checklist = useQuery({ queryKey: ['course', 'checklist', id], queryFn: () => teaching.checklist(id) });

  const submit = useMutation({
    mutationFn: () => teaching.submitCourse(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['course', 'checklist', id] });
      void queryClient.invalidateQueries({ queryKey: ['course', 'edit', id] });
      void queryClient.invalidateQueries({ queryKey: ['courses', 'mine'] });
      toast(t('instructor.checklist.submitted'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  if (course.isLoading || checklist.isLoading) return <Skeleton className="h-80 w-full" />;
  if (course.isError || checklist.isError || !course.data) {
    return (
      <ErrorState
        message={t('common.error')}
        onRetry={() => {
          void course.refetch();
          void checklist.refetch();
        }}
        retryLabel={t('common.retry')}
      />
    );
  }

  const data: Course = course.data;
  const items = checklist.data?.items ?? [];
  const missing = items.filter((item) => !item.ok);
  const passed = items.filter((item) => item.ok);
  const canSubmit = checklist.data?.canSubmit ?? false;
  const submittable = data.status === 'draft' || data.status === 'rejected';

  return (
    <div className="animate-fade-up mx-auto max-w-[880px]">
      <Link to={`/instructor/courses/${id}/curriculum`} className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.curriculum.title')}
      </Link>

      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold">{t('instructor.checklist.pageTitle')}</h1>
          <p dir="auto" className="text-[12px] text-ink-mute">{data.title}</p>
        </div>
        <Badge tone={data.status === 'published' ? 'success' : data.status === 'rejected' ? 'danger' : data.status === 'pending_review' ? 'warning' : 'neutral'}>
          {t(`instructor.courses.tabs.${data.status}` as 'instructor.courses.tabs.draft')}
        </Badge>
      </div>

      <section className="card mt-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-[14px] font-semibold">
            <ListChecks size={15} /> {t('instructor.checklist.title')}
          </h2>
          <p className="num text-[12px] text-ink-mute">
            {t('instructor.checklist.progress', { done: passed.length, total: items.length })}
          </p>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-line">
          <div
            className={missing.length === 0 ? 'h-full rounded-full bg-success' : 'h-full rounded-full bg-brand'}
            style={{ width: `${items.length ? Math.round((passed.length / items.length) * 100) : 0}%` }}
          />
        </div>

        {items.length === 0 ? (
          <p className="mt-3 text-[12px] text-ink-mute">{t('instructor.checklist.loading')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-surface-line">
            {items.map((item) => (
              <li key={item.key} className="flex items-start gap-2 py-2.5">
                <span
                  className={
                    item.ok
                      ? 'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success/10 text-success'
                      : 'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger'
                  }
                >
                  {item.ok ? <Check size={11} /> : <X size={11} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={item.ok ? 'text-[12.5px] text-ink-soft' : 'text-[12.5px] font-medium text-danger'}>
                    {item.message}
                    {item.ok ? null : (
                      <Link
                        to={`/instructor/courses/${id}/curriculum`}
                        className="ms-2 inline-flex items-center gap-0.5 rounded-lg bg-brand/8 px-1.5 py-0.5 align-middle text-[11px] font-medium text-brand hover:bg-brand/15"
                      >
                        {t('instructor.checklist.fix')}
                      </Link>
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {submittable ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-surface-line pt-3">
            <Button loading={submit.isPending} disabled={!canSubmit} onClick={() => submit.mutate()}>
              <Send size={14} /> {t('instructor.courses.submitForReview')}
            </Button>
            <p className="text-[11.5px] text-ink-mute">
              {canSubmit ? t('instructor.checklist.ready') : t('instructor.checklist.blocked', { count: missing.length, noun: arNoun(missing.length, 'task') })}
            </p>
          </div>
        ) : data.status === 'pending_review' ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2.5 text-[12px] text-ink-soft">
            <Lock size={14} className="mt-0.5 shrink-0 text-warning" />
            <p>{t('instructor.checklist.inReview')}</p>
          </div>
        ) : data.status === 'published' ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-success/30 bg-success/5 px-3 py-2.5 text-[12px] text-ink-soft">
            <Check size={14} className="mt-0.5 shrink-0 text-success" />
            <p>{t('instructor.checklist.published')}</p>
          </div>
        ) : null}
      </section>

      <div className="mt-3 flex items-start gap-2 rounded-xl border border-surface-line bg-white px-3.5 py-3 text-[12px] leading-relaxed text-ink-soft">
        <CircleAlert size={15} className="mt-0.5 shrink-0 text-ink-faint" />
        <p>{t('instructor.checklist.lockedNote')}</p>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => navigate(`/instructor/courses/${id}/curriculum`)}>
          {t('instructor.checklist.backToCurriculum')}
        </Button>
        <Link to={`/instructor/courses/${id}/edit`} className="text-[12px] font-medium text-brand hover:underline">
          {t('instructor.curriculum.backToDetails')}
        </Link>
      </div>
    </div>
  );
}
