import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardCheck, X } from 'lucide-react';
import { administration, catalog, type Course } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, Modal, Skeleton, Textarea, cx, useToast } from '../../components/ui';
import { CourseCover, PriceTag } from '../../components/CourseCard';
import { categoryLabel, duration, formatDate } from '../../lib/format';
import { arNoun } from '../../lib/plural';

export function AdminReviewPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [selected, setSelected] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Course | null>(null);
  const [reason, setReason] = useState('');

  const queue = useQuery({
    queryKey: ['courses', 'pending_review'],
    queryFn: () => catalog.search({ status: 'pending_review', sort: 'submitted', limit: 20 }),
  });

  const items = queue.data?.data ?? [];
  // Open the oldest waiting course straight away: an empty preview panel makes
  // the reviewer click once to see anything at all.
  const activeId = selected ?? items[0]?.id ?? null;

  const detail = useQuery({
    queryKey: ['course', 'review', activeId],
    queryFn: () => catalog.course(activeId!),
    enabled: !!activeId,
  });

  const approve = useMutation({
    mutationFn: (id: string) => administration.approveCourse(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      void queryClient.invalidateQueries({ queryKey: ['dash', 'admin'] });
      setSelected(null);
      toast(t('admin.review.approved'), 'success');
    },
  });

  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => administration.rejectCourse(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      setRejecting(null);
      setSelected(null);
      setReason('');
      toast(t('admin.review.rejected'), 'success');
    },
  });

  const active = detail.data;

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.review.title')}</h1>
          <p className="text-[12.5px] text-ink-mute">{t('admin.review.subtitle')}</p>
        </div>
        <Badge tone="warning">{t('common.results', { count: queue.data?.meta.total ?? 0, noun: arNoun(queue.data?.meta.total ?? 0, 'result') })}</Badge>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[380px_1fr]">
        <div className="space-y-2">
          {queue.isLoading ? (
            [0, 1].map((i) => <Skeleton key={i} className="h-24 w-full" />)
          ) : queue.isError ? (
            <ErrorState message={t('common.error')} onRetry={() => queue.refetch()} />
          ) : items.length ? (
            items.map((course) => (
              <button
                key={course.id}
                type="button"
                onClick={() => setSelected(course.id)}
                className={cx(
                  'card flex w-full items-start gap-3 p-3 text-start transition',
                  activeId === course.id ? 'border-brand ring-1 ring-brand/30' : 'hover:shadow-pop',
                )}
              >
                <CourseCover course={course} className="w-[84px] shrink-0" rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="line-clamp-2 text-[13px] font-semibold text-ink">{course.title}</p>
                  <p dir="auto" className="truncate text-[11.5px] text-ink-mute">{course.teacher?.userName}</p>
                  <p className="num mt-0.5 text-[11px] text-ink-faint">
                    {t('admin.review.submitted', { date: formatDate(course.submittedAt, locale) })}
                  </p>
                </div>
              </button>
            ))
          ) : (
            <EmptyState icon={<ClipboardCheck />} title={t('admin.review.empty')} />
          )}
        </div>

        <div className="card min-h-[320px] p-4">
          {!activeId ? (
            <div className="flex h-full min-h-[280px] items-center justify-center text-center text-[13px] text-ink-mute">
              {t('admin.review.preview')}
            </div>
          ) : detail.isLoading || !active ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div>
              <CourseCover course={active} className="w-full" />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge tone="brand">{categoryLabel(active.category, locale)}</Badge>
                <Badge tone="neutral">{t(`level.${active.level}` as 'level.beginner')}</Badge>
                <Badge tone="neutral">{active.language === 'ar' ? 'العربية' : 'English'}</Badge>
                <PriceTag course={active} />
              </div>
              <h2 dir="auto" className="mt-2 text-[17px]">{active.title}</h2>
              {active.subtitle ? <p dir="auto" className="text-[13px] text-ink-soft">{active.subtitle}</p> : null}

              <div className="mt-2 flex items-center gap-2">
                <Avatar name={active.teacher.userName} src={active.teacher.avatar} size={26} />
                <span dir="auto" className="text-[12.5px] text-ink-soft">{active.teacher.userName}</span>
                <span className="text-[11.5px] text-ink-faint">
                  · {t('admin.review.lessons', { count: active.curriculum.reduce((sum, section) => sum + section.lessons.length, 0), noun: arNoun(active.curriculum.reduce((sum, section) => sum + section.lessons.length, 0), 'lesson') })} ·{' '}
                  {duration(
                    active.curriculum.reduce(
                      (sum, section) => sum + section.lessons.reduce((inner, lesson) => inner + (lesson.durationSeconds ?? 0), 0),
                      0,
                    ) || active.totalDurationSeconds,
                    t,
                  )}
                </span>
              </div>

              {active.description ? (
                <p dir="auto" className="mt-3 line-clamp-4 text-[12.5px] leading-relaxed text-ink-soft">{active.description}</p>
              ) : null}

              <div className="mt-3 space-y-1.5">
                {active.curriculum.map((section) => (
                  <div key={section.id} className="rounded-xl bg-surface px-3 py-2">
                    <p dir="auto" className="text-[12px] font-semibold text-ink">{section.title}</p>
                    <p className="text-[11.5px] text-ink-mute">
                      {section.lessons.map((lesson) => lesson.title).join(' · ')}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-surface-line pt-3">
                <Button loading={approve.isPending} onClick={() => approve.mutate(active.id)}>
                  <Check size={15} /> {t('admin.review.approve')}
                </Button>
                <Button variant="secondary" onClick={() => setRejecting(active)}>
                  <X size={15} /> {t('admin.review.reject')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={t('admin.review.reject')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={reject.isPending}
              onClick={() => rejecting && reject.mutate({ id: rejecting.id, reason: reason.trim() })}
            >
              {t('admin.review.reject')}
            </Button>
          </>
        }
      >
        <p dir="auto" className="mb-3 text-[13px] text-ink-soft">{rejecting?.title}</p>
        <Field label={t('admin.review.reason')} hint={t('admin.review.reasonRequired')}>
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={4} />
        </Field>
      </Modal>
    </div>
  );
}
