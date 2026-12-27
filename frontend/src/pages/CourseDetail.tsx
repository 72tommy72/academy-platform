import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Flag,
  Globe,
  Heart,
  Lock,
  PlayCircle,
  ShoppingCart,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, catalog, commerce, learning, reviews as reviewsApi, wishlist, type Course, type Review } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, BidiText, Button, EmptyState, ErrorState, Progress, Skeleton, Stars, Textarea, cx, useToast } from '../components/ui';
import { CourseCard, CourseCover, LessonTypeIcon, PriceTag, SectionHeader, rowCols } from '../components/CourseCard';
import { categoryLabel, duration, formatDate } from '../lib/format';
import { arNoun } from '../lib/plural';

export function CourseDetailPage() {
  const { slug = '' } = useParams();
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [buying, setBuying] = useState(false);

  const course = useQuery({ queryKey: ['course', slug], queryFn: () => catalog.course(slug) });
  const reviews = useQuery({
    queryKey: ['reviews', course.data?.id],
    queryFn: () => catalog.reviews(course.data!.id, { limit: 6 }),
    enabled: !!course.data?.id,
  });
  // The viewer's own review form: one review per learner, editable by its
  // author, and only once the course is finished.
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const enrollments = useQuery({
    queryKey: ['enrollments', 'me', 'review'],
    queryFn: () => learning.myEnrollments({ limit: 100 }),
    enabled: !!user && !!course.data?.viewer.enrolled,
  });
  const enrolled = !!course.data?.viewer.enrolled;
  const enrollment = enrollments.data?.data.find((item) => item.courseId === course.data?.id) ?? null;
  const myReview = reviews.data?.mine ?? null;
  const canReview = enrolled && !!enrollment?.completed;

  useEffect(() => {
    if (!myReview) return;
    setRating(myReview.rating);
    setComment(myReview.comment ?? '');
  }, [myReview?.id, myReview?.rating, myReview?.comment]);

  const refreshReviews = () => {
    void queryClient.invalidateQueries({ queryKey: ['reviews', course.data?.id] });
    void queryClient.invalidateQueries({ queryKey: ['course', slug] });
  };

  const saveReview = useMutation({
    mutationFn: () =>
      myReview
        ? reviewsApi.update(myReview.id, { rating, comment: comment.trim() })
        : reviewsApi.create({ courseId: course.data!.id, rating, comment: comment.trim() || undefined }),
    onSuccess: () => {
      refreshReviews();
      setConfirmDelete(false);
      toast(myReview ? t('review.updated') : t('review.saved'), 'success');
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger'),
  });

  const removeReview = useMutation({
    mutationFn: () => reviewsApi.remove(myReview!.id),
    onSuccess: () => {
      setRating(0);
      setComment('');
      setConfirmDelete(false);
      refreshReviews();
      toast(t('review.deleted'), 'success');
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger'),
  });

  const related = useQuery({
    queryKey: ['related', course.data?.id],
    queryFn: () => catalog.related(course.data!.id, 8),
    enabled: !!course.data?.id,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['course', slug] });
    void queryClient.invalidateQueries({ queryKey: ['cart'] });
    void queryClient.invalidateQueries({ queryKey: ['enrollments'] });
  };

  const addToCart = useMutation({
    mutationFn: () => commerce.addToCart({ courseId: course.data!.id }),
    onSuccess: () => {
      invalidate();
      toast(t('course.inCart'), 'success');
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger'),
  });

  const enroll = useMutation({
    mutationFn: () => learning.enroll(course.data!.id),
    onSuccess: () => {
      invalidate();
      toast(t('course.enrolled'), 'success');
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger'),
  });

  const toggleWishlist = useMutation({
    mutationFn: async () => {
      if (course.data!.viewer.inWishlist) await wishlist.remove(course.data!.id);
      else await wishlist.add(course.data!.id);
    },
    onSuccess: invalidate,
    onError: (error) => toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger'),
  });

  const buyNow = async () => {
    if (!user) {
      navigate('/login', { state: { from: `/courses/${slug}` } });
      return;
    }
    setBuying(true);
    try {
      const { order, checkoutUrl } = await commerce.checkout({ courseIds: [course.data!.id], provider: 'fake' });
      // The fake gateway is a development provider: complete it in place, then show the result page.
      await fetch(checkoutUrl).catch(() => undefined);
      navigate(`/checkout/result?orderId=${order.id}`, { replace: true });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger');
    } finally {
      setBuying(false);
    }
  };

  if (course.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (course.isError || !course.data) {
    return <ErrorState message={t('common.error')} onRetry={() => course.refetch()} retryLabel={t('common.retry')} />;
  }

  const data = course.data;
  const viewer = data.viewer;
  const totalLessons = data.curriculum.reduce((sum, section) => sum + section.lessons.length, 0);
  const distribution = [5, 4, 3, 2, 1].map((star) => {
    const list = reviews.data?.data ?? [];
    const count = list.filter((review) => Math.round(review.rating) === star).length;
    return { star, count, ratio: list.length ? (count / list.length) * 100 : 0 };
  });

  const primaryAction = () => {
    if (!user) {
      return (
        <Button size="lg" fullWidth onClick={() => navigate('/login', { state: { from: `/courses/${slug}` } })}>
          {data.price === 0 ? t('course.enrollFree') : t('course.buy')}
        </Button>
      );
    }
    if (viewer.enrolled) {
      return (
        <Link to="/my-learning" className="block">
          <Button size="lg" fullWidth variant="soft">
            {t('course.continue', { percent: viewer.progressPercent })}
          </Button>
        </Link>
      );
    }
    if (data.price === 0) {
      return (
        <Button size="lg" fullWidth loading={enroll.isPending} onClick={() => enroll.mutate()}>
          {t('course.enrollFree')}
        </Button>
      );
    }
    return (
      <div className="space-y-2">
        <Button size="lg" fullWidth loading={buying} onClick={() => void buyNow()}>
          {t('course.buy')}
        </Button>
        <Button size="md" fullWidth variant="secondary" loading={addToCart.isPending} onClick={() => addToCart.mutate()}>
          <ShoppingCart size={16} /> {t('course.addToCart')}
        </Button>
      </div>
    );
  };

  return (
    <div className="pb-[168px] lg:pb-0">
      <div className="lg:flex lg:gap-8">
        <div className="min-w-0 flex-1">
          <div className="lg:hidden">
            <CourseCover course={data} rounded="rounded-card" />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <Badge tone="brand">{categoryLabel(data.category, locale)}</Badge>
            <Badge tone="neutral">{t(`level.${data.level}` as 'level.beginner')}</Badge>
            <Badge tone="neutral">
              <Globe size={11} /> {data.language === 'ar' ? 'العربية' : 'English'}
            </Badge>
            {data.includedInSubscription ? (
              <Badge tone="accent">
                <Sparkles size={11} /> {t('course.included')}
              </Badge>
            ) : null}
          </div>

          <h1 dir="auto" className="mt-2 text-[22px] leading-tight sm:text-[28px]">{data.title}</h1>
          {data.subtitle ? <p dir="auto" className="mt-1.5 text-[14px] text-ink-soft">{data.subtitle}</p> : null}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-ink-mute">
            {data.ratingCount > 0 ? <Stars value={data.ratingAverage} count={data.ratingCount} /> : <span>{t('course.reviewsEmpty')}</span>}
            <span className="flex items-center gap-1">
              <Users size={13} /> {t('course.studentsCount', { count: data.studentsCount, noun: arNoun(data.studentsCount, 'student') })}
            </span>
            <span className="flex items-center gap-1">
              <BookOpen size={13} /> {t('course.lessonsCount', { count: totalLessons, noun: arNoun(totalLessons, 'lesson') })}
            </span>
            <span className="flex items-center gap-1">
              <Clock size={13} /> {duration(data.totalDurationSeconds, t)}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-2.5 rounded-card border border-surface-line bg-white p-2.5">
            <Avatar name={data.teacher.userName} src={data.teacher.avatar} size={36} />
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-ink-faint">{t('course.teacher')}</p>
              <p dir="auto" className="truncate text-[13.5px] font-semibold text-ink">{data.teacher.userName}</p>
            </div>
            <span className="ms-auto text-[11.5px] text-ink-faint">{t('course.updated', { date: formatDate(data.updatedAt, locale) })}</span>
          </div>

          {data.promo ? (
            <div className="mt-5 overflow-hidden rounded-card border border-surface-line bg-ink">
              <div className="relative">
                {data.promo.thumbnail ? <img src={data.promo.thumbnail} alt="" className="h-44 w-full object-cover opacity-80 sm:h-60" /> : <div className="h-44 w-full bg-gradient-to-br from-brand to-ink-soft sm:h-60" />}
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-brand shadow-pop">
                    <PlayCircle size={28} />
                  </span>
                </div>
                <p dir="auto" className="absolute bottom-2 start-3 text-[12px] text-white/90">{data.promo.title}</p>
              </div>
            </div>
          ) : null}

          {data.outcomes.length ? (
            <section className="mt-6">
              <h2 className="text-[17px]">{t('course.whatYouLearn')}</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {data.outcomes.map((outcome) => (
                  <li key={outcome} className="flex items-start gap-2 rounded-xl bg-white p-3 text-[13px] text-ink-soft ring-1 ring-surface-line">
                    <Check size={15} className="mt-0.5 shrink-0 text-success" />
                    {outcome}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {data.curriculum.length ? (
            <section className="mt-6">
              <div className="flex items-end justify-between">
                <h2 className="text-[17px]">{t('course.curriculum')}</h2>
                <span className="text-[12px] text-ink-mute">
                  {t('course.sections', { count: data.curriculum.length, noun: arNoun(data.curriculum.length, 'section') })} · {t('course.lessonsCount', { count: totalLessons, noun: arNoun(totalLessons, 'lesson') })}
                </span>
              </div>
              <div className="mt-3 divide-y divide-surface-line overflow-hidden rounded-card border border-surface-line bg-white">
                {data.curriculum.map((section, index) => {
                  const open = openSections[section.id] ?? index === 0;
                  return (
                    <div key={section.id}>
                      <button
                        type="button"
                        onClick={() => setOpenSections((prev) => ({ ...prev, [section.id]: !open }))}
                        className="flex w-full items-center gap-2 px-4 py-3 text-start transition hover:bg-surface/60"
                      >
                        <ChevronDown size={16} className={cx('shrink-0 text-ink-faint transition', open ? 'rotate-0' : '-rotate-90 rtl:rotate-90')} />
                        <span dir="auto" className="text-[13.5px] font-semibold text-ink">{section.title}</span>
                        <span className="num ms-auto text-[11.5px] text-ink-faint">{section.lessons.length}</span>
                      </button>
                      {open ? (
                        <ul className="pb-1">
                          {section.lessons.map((lesson) => (
                            <li key={lesson.id} className="flex items-center gap-2.5 px-4 py-2 ps-9 text-[12.5px]">
                              <LessonTypeIcon type={lesson.type} />
                              <span dir="auto" className={cx('flex-1 truncate', lesson.locked ? 'text-ink-mute' : 'text-ink-soft')}>{lesson.title}</span>
                              {lesson.isFreePreview ? <Badge tone="success">{t('course.freePreview')}</Badge> : null}
                              <span className="num text-[11px] text-ink-faint">{duration(lesson.durationSeconds, t)}</span>
                              {lesson.locked ? <Lock size={12} className="text-ink-faint" /> : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {data.description ? (
            <section className="mt-6">
              <h2 className="text-[17px]">{t('course.about')}</h2>
              <div className="mt-2 space-y-2 text-[13.5px] leading-relaxed text-ink-soft">
                {data.description.split('\n').filter(Boolean).map((paragraph, index) => (
                  <p key={index}><BidiText text={paragraph} /></p>
                ))}
              </div>
            </section>
          ) : null}

          {data.requirements.length ? (
            <section className="mt-6">
              <h2 className="text-[17px]">{t('course.requirements')}</h2>
              <ul className="mt-2 space-y-1 text-[13px] text-ink-soft">
                {data.requirements.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink-faint" />
                    <span dir="auto" className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="mt-6">
            <div className="flex items-end justify-between">
              <h2 className="text-[17px]">{t('course.reviews')}</h2>
              {data.ratingCount > 0 ? <Stars value={data.ratingAverage} count={data.ratingCount} /> : null}
            </div>

            {canReview || myReview ? (
              <div className="card mt-3 p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[14px] font-semibold text-ink">{myReview ? t('review.edit') : t('review.write')}</h3>
                  {myReview ? <span className="text-[11.5px] text-ink-faint">{formatDate(myReview.createdAt, locale)}</span> : null}
                </div>
                <div className="mt-3">
                  <p className="text-[12px] font-medium text-ink-soft">{t('review.yourRating')}</p>
                  <div className="mt-1 flex items-center gap-0.5" role="radiogroup" aria-label={t('review.yourRating')}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={rating === n}
                        aria-label={t('review.stars', { count: n })}
                        onClick={() => setRating(n)}
                        className="rounded-md p-0.5 transition hover:bg-surface"
                      >
                        <Star
                          size={26}
                          strokeWidth={1.5}
                          className={n <= rating ? 'fill-accent text-accent' : 'text-surface-line'}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3">
                  <label htmlFor="review-comment" className="text-[12px] font-medium text-ink-soft">
                    {t('review.comment')}
                  </label>
                  <Textarea
                    id="review-comment"
                    value={comment}
                    maxLength={2000}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder={t('review.commentPlaceholder')}
                    className="mt-1"
                  />
                  <p className="num mt-1 text-[11px] text-ink-faint">{t('review.remaining', { count: 2000 - comment.length })}</p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" loading={saveReview.isPending} disabled={rating < 1} onClick={() => saveReview.mutate()}>
                    {myReview ? t('review.save') : t('review.submit')}
                  </Button>
                  {myReview ? (
                    confirmDelete ? (
                      <>
                        <Button size="sm" variant="danger" loading={removeReview.isPending} onClick={() => removeReview.mutate()}>
                          {t('review.deleteConfirm')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                          {t('common.cancel')}
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
                        {t('review.delete')}
                      </Button>
                    )
                  ) : null}
                </div>
              </div>
            ) : enrolled ? (
              <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-[12.5px] text-ink-mute">{t('review.afterComplete')}</p>
            ) : null}

            {reviews.data?.data.length ? (
              <div className="mt-3 grid gap-4 lg:grid-cols-[220px_1fr]">
                <div className="card h-fit p-4">
                  <p className="text-[11.5px] font-semibold uppercase tracking-wide text-ink-faint">{t('course.ratingDistribution')}</p>
                  <p className="num mt-1 text-3xl font-bold text-ink">{data.ratingAverage.toFixed(1)}</p>
                  <div className="mt-3 space-y-1.5">
                    {distribution.map((row) => (
                      <div key={row.star} className="flex items-center gap-2">
                        <span className="num w-3 text-[11px] text-ink-mute">{row.star}</span>
                        <Progress value={row.ratio} className="flex-1" />
                        <span className="num w-4 text-end text-[10.5px] text-ink-faint">{row.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <ul className="space-y-3">
                  {reviews.data.data.map((review: Review) => (
                    <li key={review.id} className="card p-4">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={review.student.userName} src={review.student.avatar} size={32} />
                        <div className="min-w-0">
                          <p dir="auto" className="truncate text-[13px] font-semibold text-ink">{review.student.userName}</p>
                          <Stars value={review.rating} size={12} />
                        </div>
                        <span className="ms-auto text-[11px] text-ink-faint">{formatDate(review.createdAt, locale)}</span>
                      </div>
                      {review.comment ? <p className="mt-2 text-[13px] leading-relaxed text-ink-soft"><BidiText text={review.comment} /></p> : null}
                      {review.instructorReply ? (
                        <div className="mt-3 rounded-xl bg-brand-soft/60 p-3">
                          <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-brand">
                            <Badge tone="brand">{t('course.instructorReply')}</Badge> {data.teacher.userName}
                          </p>
                          <p dir="auto" className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">{review.instructorReply}</p>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="mt-3">
                <EmptyState title={t('course.reviewsEmpty')} />
              </div>
            )}
          </section>

          {related.data?.length ? (
            <section className="mt-7">
              <SectionHeader title={t('course.alsoTook')} />
              <div className="row-cards" style={rowCols(related.data.length)}>
                {related.data.map((item: Course) => (
                  <CourseCard key={item.id} course={item} />
                ))}
              </div>
            </section>
          ) : null}

          <div className="mt-6 flex items-center gap-1.5 text-[12px] text-ink-faint">
            <Flag size={13} /> <span className="hover:text-ink-mute">{t('course.report')}</span>
          </div>
        </div>

        {/* Price panel: a card on desktop, a sticky bar on phones */}
        <aside className="hidden w-[320px] shrink-0 lg:block">
          <div className="sticky top-20 card p-4">
            <CourseCover course={data} />
            <div className="mt-3">
              <PriceTag course={data} size="lg" />
            </div>
            <div className="mt-3">{primaryAction()}</div>
            <button
              type="button"
              onClick={() => (user ? toggleWishlist.mutate() : navigate('/login'))}
              className={cx(
                'mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12.5px] font-medium transition',
                viewer.inWishlist ? 'border-danger/30 bg-danger-soft/50 text-danger' : 'border-surface-line text-ink-soft hover:bg-surface',
              )}
            >
              <Heart size={14} className={viewer.inWishlist ? 'fill-danger' : ''} />
              {viewer.inWishlist ? t('course.saved') : t('course.wishlist')}
            </button>
            <ul className="mt-4 space-y-2 text-[12px] text-ink-mute">
              <li className="flex items-center gap-2">
                <BookOpen size={13} /> {t('course.lessonsCount', { count: totalLessons, noun: arNoun(totalLessons, 'lesson') })}
              </li>
              <li className="flex items-center gap-2">
                <Clock size={13} /> {t('course.duration', { duration: duration(data.totalDurationSeconds, t) })}
              </li>
              <li className="flex items-center gap-2">
                <Globe size={13} /> {data.language === 'ar' ? 'العربية' : 'English'}
              </li>
              <li className="flex items-center gap-2">
                <Sparkles size={13} /> {t('course.lastUpdated', { date: formatDate(data.updatedAt, locale) })}
              </li>
            </ul>
          </div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-surface-line bg-white px-3 pt-3 pb-[84px] shadow-[0_-6px_20px_-8px_rgba(16,24,40,.28)] lg:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <PriceTag course={data} size="md" />
          </div>
          <div className="w-[58%] max-w-[240px]">{primaryAction()}</div>
        </div>
      </div>
    </div>
  );
}
