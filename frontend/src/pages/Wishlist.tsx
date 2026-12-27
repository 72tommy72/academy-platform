import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, ShoppingCart, Star, Trash2 } from 'lucide-react';
import { commerce, wishlist, type WishlistEntry } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, EmptyState, ErrorState, Skeleton, useToast } from '../components/ui';
import { CourseCover } from '../components/CourseCard';
import { duration, money } from '../lib/format';
import { arCount } from '../lib/plural';

export function WishlistPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [busyAll, setBusyAll] = useState(false);

  const list = useQuery({ queryKey: ['wishlist'], queryFn: () => wishlist.list({ limit: 50 }) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    void queryClient.invalidateQueries({ queryKey: ['cart'] });
  };

  const remove = useMutation({
    mutationFn: (courseId: string) => wishlist.remove(courseId),
    onSuccess: () => {
      refresh();
      toast(t('wishlist.removed'), 'success');
    },
    onError: () => toast(t('error.generic'), 'danger'),
  });

  const addToCart = useMutation({
    mutationFn: (courseId: string) => commerce.addToCart({ courseId }),
    onSuccess: () => {
      refresh();
      toast(t('wishlist.added'), 'success');
    },
    onError: () => toast(t('error.generic'), 'danger'),
  });

  const items = list.data?.data ?? [];
  const paid = useMemo(() => items.filter((item) => item.course.price > 0), [items]);
  const total = paid.reduce((sum, item) => sum + item.course.price, 0);

  const addAll = async () => {
    setBusyAll(true);
    try {
      for (const item of paid) await commerce.addToCart({ courseId: item.course.id });
      refresh();
      toast(t('wishlist.addedAll'), 'success');
    } catch {
      toast(t('error.generic'), 'danger');
    } finally {
      setBusyAll(false);
    }
  };

  if (list.isLoading) return <Skeleton className="h-72 w-full" />;
  if (list.isError) return <ErrorState message={t('common.error')} onRetry={() => list.refetch()} retryLabel={t('common.retry')} />;

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-ink sm:text-[24px]">{t('wishlist.title')}</h1>
          <p className="mt-1 text-[12.5px] text-ink-soft">
            {items.length ? arCount(items.length, 'course') : t('wishlist.subtitleEmpty')}
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="mx-auto mt-6 max-w-xl">
          <EmptyState
            icon={<Heart />}
            title={t('wishlist.empty.title')}
            body={t('wishlist.empty.body')}
            action={
              <Link to="/search">
                <Button size="sm">{t('wishlist.empty.action')}</Button>
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <WishlistCard
                key={item.id}
                item={item}
                onRemove={() => remove.mutate(item.course.id)}
                onAdd={() => addToCart.mutate(item.course.id)}
                adding={addToCart.isPending && addToCart.variables === item.course.id}
              />
            ))}
          </div>

          <div className="card mt-5 flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="text-[11.5px] text-ink-faint">{t('wishlist.estimate')}</p>
              <p className="num mt-0.5 text-[18px] font-bold text-ink">{money(total)}</p>
            </div>
            <Button onClick={() => void addAll()} loading={busyAll} disabled={!paid.length}>
              <ShoppingCart size={15} /> {t('wishlist.addAll')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function WishlistCard({
  item,
  onRemove,
  onAdd,
  adding,
}: {
  item: WishlistEntry;
  onRemove: () => void;
  onAdd: () => void;
  adding: boolean;
}) {
  const { t } = useI18n();
  const course = item.course;
  const off = course.compareAtPrice && course.compareAtPrice > course.price
    ? Math.round(((course.compareAtPrice - course.price) / course.compareAtPrice) * 100)
    : 0;

  return (
    <article className="card flex flex-col overflow-hidden">
      <div className="relative">
        <Link to={`/courses/${course.slug}`} aria-label={course.title}>
          <CourseCover course={course} rounded="rounded-none" />
        </Link>
        {off > 0 ? (
          <span className="num absolute start-2 top-2 rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-bold text-white">
            −{off}%
          </span>
        ) : null}
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('wishlist.remove')}
          className="absolute end-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-ink-mute shadow-card transition hover:text-danger"
        >
          <Trash2 size={15} />
        </button>
      </div>

      <div className="flex min-w-0 flex-1 flex-col p-3.5">
        <div className="flex items-center gap-1.5 text-[11px] text-ink-mute">
          {course.ratingCount ? (
            <>
              <Star size={12} className="text-accent" fill="currentColor" />
              <span className="num font-semibold text-ink">{course.ratingAverage.toFixed(1)}</span>
              <span className="num text-ink-faint">({course.ratingCount})</span>
              <span className="mx-1 text-ink-faint">·</span>
            </>
          ) : null}
          <span>{t(`level.${course.level}` as 'level.beginner')}</span>
        </div>

        <Link to={`/courses/${course.slug}`} className="mt-1.5 line-clamp-2 text-[13.5px] font-semibold leading-5 text-ink hover:text-brand">
          {course.title}
        </Link>
        <p dir="auto" className="mt-1 truncate text-[11.5px] text-ink-mute">{course.teacher?.userName}</p>
        <p className="mt-0.5 text-[11px] text-ink-faint">
          {arCount(course.lessonsCount, 'lesson')} · {duration(course.totalDurationSeconds, t)}
        </p>

        <div className="mt-auto pt-3">
          <div className="flex items-end justify-between gap-2">
            <span className="num text-[15px] font-bold text-ink">
              {course.price > 0 ? money(course.price, course.currency) : t('common.free')}
            </span>
            {off > 0 && course.compareAtPrice ? (
              <span className="num text-[11.5px] text-ink-faint line-through">{money(course.compareAtPrice, course.currency)}</span>
            ) : null}
          </div>
          <Button size="sm" fullWidth className="mt-2.5" onClick={onAdd} loading={adding}>
            <ShoppingCart size={14} /> {t('wishlist.addToCart')}
          </Button>
        </div>
      </div>
    </article>
  );
}
