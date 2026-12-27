import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Pencil, Star, Trash2 } from 'lucide-react';
import { catalog, teaching, type Course, type Review } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, Select, Skeleton, Stars, Textarea, useToast } from '../../components/ui';
import { formatDate } from '../../lib/format';
import { arNoun } from '../../lib/plural';

const LIMIT = 2000;

export function InstructorReviewsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [params] = useSearchParams();
  const [courseId, setCourseId] = useState(params.get('course') ?? '');
  const [tab, setTab] = useState<'all' | 'waiting'>('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const mine = useQuery({
    queryKey: ['instructor-courses', 'reviews'],
    queryFn: () => catalog.mine({ limit: 100 }),
  });

  const courses = mine.data?.data ?? [];
  const active: Course | undefined = courses.find((course) => course.id === courseId) ?? courses[0];

  const reviews = useQuery({
    queryKey: ['course-reviews', active?.id],
    queryFn: () => catalog.reviews(active!.id, { limit: 100 }),
    enabled: !!active?.id,
  });

  const rows = reviews.data?.data ?? [];
  const waiting = useMemo(() => rows.filter((row) => !row.instructorReply), [rows]);

  const buckets = useMemo(() => {
    const counts = [0, 0, 0, 0, 0];
    for (const row of rows) counts[5 - row.rating] += 1;
    const average = rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : 0;
    return { counts, average };
  }, [rows]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['course-reviews', active?.id] });
  };

  const reply = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => teaching.replyToReview(id, body),
    onSuccess: () => {
      setEditing(null);
      setDraft('');
      toast(t('reviews.replied'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const removeReply = useMutation({
    mutationFn: (id: string) => teaching.deleteReviewReply(id),
    onSuccess: () => {
      toast(t('reviews.replyDeleted'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const shown = tab === 'all' ? rows : waiting;

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-ink sm:text-[24px]">{t('reviews.title')}</h1>
          <p className="mt-1 text-[12.5px] text-ink-soft">{t('reviews.subtitle')}</p>
        </div>
        {courses.length ? (
          <div className="w-full sm:w-[280px]">
            <Select value={active?.id ?? ''} onChange={(event) => setCourseId(event.target.value)}>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>

      {mine.isLoading ? (
        <Skeleton className="mt-4 h-40 w-full" />
      ) : !courses.length ? (
        <div className="mt-4">
          <EmptyState icon={<Star />} title={t('reviews.noCourses')} body={t('reviews.noCoursesBody')} />
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <div className="card p-4">
              <div className="flex items-center gap-2">
                <span className="text-[32px] font-bold text-ink">{buckets.average.toFixed(1)}</span>
                <span className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Star
                      key={i}
                      size={14}
                      className={i <= Math.round(buckets.average * 2) / 2 ? 'fill-accent text-accent' : 'text-surface-line'}
                      strokeWidth={1.5}
                    />
                  ))}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] text-ink-mute">
                {t('reviews.count', { count: rows.length, noun: arNoun(rows.length, 'review') })}
              </p>
              <ul className="mt-3 space-y-1.5">
                {buckets.counts.map((count, index) => {
                  const star = 5 - index;
                  const percent = rows.length ? Math.round((count / rows.length) * 100) : 0;
                  return (
                    <li key={star} className="flex items-center gap-2 text-[11.5px] text-ink-mute">
                      <span className="w-3 shrink-0">{star}</span>
                      <Star size={11} className="shrink-0 text-accent" />
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-line">
                        <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                      </span>
                      <span className="w-7 shrink-0 text-end num">{count}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['all', t('reviews.tabAll')],
                    ['waiting', t('reviews.tabWaiting', { count: waiting.length })],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTab(value)}
                    className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition ${
                      tab === value ? 'bg-brand text-white' : 'bg-white text-ink-soft hover:bg-surface-soft'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <p className="mt-3 text-[11.5px] text-ink-faint">{t('reviews.firstReplyNote')}</p>

              {reviews.isLoading ? (
                <Skeleton className="mt-3 h-40 w-full" />
              ) : reviews.isError ? (
                <ErrorState message={t('error.generic')} onRetry={() => void reviews.refetch()} />
              ) : shown.length ? (
                <ul className="mt-3 space-y-3">
                  {shown.map((review) => (
                    <ReviewCard
                      key={review.id}
                      review={review}
                      editing={editing === review.id}
                      draft={draft}
                      onDraft={setDraft}
                      onEdit={() => {
                        setEditing(review.id);
                        setDraft(review.instructorReply ?? '');
                      }}
                      onCancel={() => {
                        setEditing(null);
                        setDraft('');
                      }}
                      onSend={() => reply.mutate({ id: review.id, body: draft.trim() })}
                      onDelete={() => removeReply.mutate(review.id)}
                      saving={reply.isPending}
                      deleting={removeReply.isPending}
                      locale={locale as 'ar' | 'en'}
                    />
                  ))}
                </ul>
              ) : (
                <div className="mt-3">
                  <EmptyState
                    icon={<MessageSquare />}
                    title={tab === 'waiting' ? t('reviews.noneWaiting') : t('reviews.none')}
                    body={tab === 'waiting' ? t('reviews.noneWaitingBody') : t('reviews.noneBody')}
                  />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ReviewCard({
  review,
  editing,
  draft,
  onDraft,
  onEdit,
  onCancel,
  onSend,
  onDelete,
  saving,
  deleting,
  locale,
}: {
  review: Review;
  editing: boolean;
  draft: string;
  onDraft: (next: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSend: () => void;
  onDelete: () => void;
  saving: boolean;
  deleting: boolean;
  locale: 'ar' | 'en';
}) {
  const { t } = useI18n();
  const answered = Boolean(review.instructorReply);

  return (
    <li className="card p-4">
      <div className="flex items-start gap-3">
        <Avatar name={review.student.userName} src={review.student.avatar} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span dir="auto" className="text-[13px] font-semibold text-ink">{review.student.userName}</span>
            <Stars value={review.rating} size={12} />
            <span className="text-[11px] text-ink-faint">{formatDate(review.createdAt, locale)}</span>
            {answered ? null : <Badge tone="warning">{t('reviews.needsReply')}</Badge>}
          </div>
          {review.comment ? (
            <p dir="auto" className="mt-1.5 text-[12.5px] leading-6 text-ink-soft">{review.comment}</p>
          ) : null}

          {answered && !editing ? (
            <div className="mt-2.5 rounded-xl bg-surface-soft px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-ink">{t('reviews.myReply')}</span>
                <span className="flex items-center gap-1">
                  <button type="button" onClick={onEdit} className="rounded-full p-1 text-ink-faint hover:bg-white" aria-label={t('reviews.edit')}>
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={onDelete}
                    disabled={deleting}
                    className="rounded-full p-1 text-ink-faint hover:bg-white disabled:opacity-50"
                    aria-label={t('reviews.delete')}
                  >
                    <Trash2 size={13} />
                  </button>
                </span>
              </div>
              <p dir="auto" className="mt-1 text-[12px] leading-6 text-ink-soft">{review.instructorReply}</p>
              {review.instructorReplyAt ? (
                <p className="mt-1 text-[10.5px] text-ink-faint">{formatDate(review.instructorReplyAt, locale)}</p>
              ) : null}
            </div>
          ) : null}

          {editing || !answered ? (
            <div className="mt-2.5">
              <Field label={answered ? t('reviews.editReply') : t('reviews.replyPublicly')}>
                <Textarea
                  value={draft}
                  maxLength={LIMIT}
                  onChange={(event) => onDraft(event.target.value)}
                  className="min-h-20"
                  placeholder={t('reviews.replyPlaceholder')}
                />
              </Field>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-ink-faint num">{draft.length}/{LIMIT}</span>
                <span className="flex gap-2">
                  {editing ? (
                    <Button variant="ghost" size="sm" onClick={onCancel}>
                      {t('common.cancel')}
                    </Button>
                  ) : null}
                  <Button size="sm" loading={saving} disabled={!draft.trim()} onClick={onSend}>
                    {answered ? t('reviews.saveReply') : t('reviews.postReply')}
                  </Button>
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}
