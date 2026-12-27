import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Bell, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { catalog, learning, notifications, type Course, type Enrollment } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { categoryLabel } from '../lib/format';
import { Button, EmptyState, ErrorState, Progress, Skeleton } from '../components/ui';
import { CourseCard, CourseCover, SectionHeader, assignCovers, coverFor, rowCols } from '../components/CourseCard';

function Carousel({ title, courses, seeAllTo, photos }: { title: string; courses: Course[]; seeAllTo: string; photos: Map<string, string> }) {
  const { t } = useI18n();
  if (!courses.length) return null;
  return (
    <section className="mt-7">
      <SectionHeader
        title={title}
        action={
          <Link to={seeAllTo} className="flex items-center gap-1 text-[12.5px] font-semibold text-brand hover:underline">
            {t('common.seeAll')}
            <ArrowRight size={13} className="rtl:hidden" />
            <ArrowLeft size={13} className="hidden rtl:block" />
          </Link>
        }
      />
      <div className="row-cards" style={rowCols(courses.length)}>
        {courses.map((course) => (
          <CourseCard key={course.id} course={course} photo={photos.get(course.id)} />
        ))}
      </div>
    </section>
  );
}

function ContinueCard({ enrollment, index }: { enrollment: Enrollment; index: number }) {
  const { t } = useI18n();
  // `/enrollments/me` returns the course without its category, so the card reads the
  // course itself to land on the same cover the catalog shows for it.
  const detail = useQuery({
    queryKey: ['course-cover', enrollment.course.slug],
    queryFn: () => catalog.course(enrollment.course.slug),
    staleTime: 10 * 60_000,
  });
  const cover = {
    title: enrollment.course.title,
    thumbnail: enrollment.course.thumbnail,
    category: detail.data?.category ?? null,
    id: enrollment.courseId,
  };
  const photo = coverFor(cover, index);
  return (
    <div className="card flex min-h-[148px] w-[300px] shrink-0 snap-start items-stretch gap-3 p-3 text-start sm:w-[340px] lg:w-auto">
      <CourseCover course={cover} className="w-[96px] shrink-0 self-start" photo={photo} />
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[10.5px] font-semibold uppercase tracking-wide text-brand">{t('home.continue')}</p>
          <h3 dir="auto" className="mt-0.5 line-clamp-2 text-[13.5px] font-semibold leading-snug text-ink">{enrollment.course.title}</h3>
          {enrollment.lastLesson ? (
            <p className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-mute">
              {t('home.continue.lesson', { title: enrollment.lastLesson.title })}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Progress value={enrollment.progressPercent} className="flex-1" />
            <span className="num w-8 shrink-0 text-end text-[11px] font-semibold text-ink-soft">
              {enrollment.progressPercent}%
            </span>
          </div>
          <Link to={`/courses/${enrollment.course.slug}`} className="block">
            <Button size="sm" variant="soft" fullWidth>
              {t('home.continue.cta')}
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export function HomePage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();

  const home = useQuery({ queryKey: ['home'], queryFn: catalog.home });
  const mine = useQuery({
    queryKey: ['enrollments', 'home'],
    queryFn: () => learning.myEnrollments({ limit: 4, status: 'in_progress' }),
    enabled: !!user,
  });
  const unread = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => notifications.list({ limit: 1 }),
    enabled: !!user,
  });

  const photos = useMemo(() => {
    const rows = home.data ? [home.data.popular, home.data.featured, home.data.topRated, home.data.newest] : [];
    return assignCovers(
      rows.flat().map((course) => ({ id: course.id, title: course.title, categoryName: course.category?.name })),
    );
  }, [home.data]);

  if (home.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-20 w-2/3" />
        <div className="flex gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56 w-[264px]" />
          ))}
        </div>
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (home.isError || !home.data) {
    return <ErrorState message={t('common.error')} onRetry={() => home.refetch()} retryLabel={t('common.retry')} />;
  }

  const data = home.data;
  const isEmpty = !data.popular.length && !data.featured.length && !data.newest.length;

  return (
    <div className="animate-fade-up">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[21px] leading-tight sm:text-[26px]">
            {user ? t('home.greeting', { name: user.userName }) : t('home.greetingGuest')}
          </h1>
          <p className="mt-1 text-[13px] text-ink-mute">{t('app.tagline')}</p>
        </div>
        {unread.data?.unreadCount ? (
          <Link
            to="/notifications"
            className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-ink-soft shadow-card sm:hidden"
            aria-label={t('nav.notifications')}
          >
            <Bell size={18} />
            <span className="absolute end-2 top-2 h-2 w-2 rounded-full bg-danger" />
          </Link>
        ) : null}
      </div>

      {data.banners.length ? (
        <div className="row-cards mt-4">
          {data.banners.map((banner) => (
            <a
              key={banner.id}
              href={banner.linkTarget ?? '#'}
              className="relative w-full shrink-0 snap-start overflow-hidden rounded-panel sm:w-[560px]"
            >
              <img src={banner.imageUrl} alt={banner.title} className="h-[150px] w-full object-cover sm:h-[180px]" />
              <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-ink/75 to-transparent p-4 text-white">
                <p dir="auto" className="text-[15px] font-bold">{banner.title}</p>
                {banner.subtitle ? <p dir="auto" className="text-[12.5px] text-white/85">{banner.subtitle}</p> : null}
              </div>
            </a>
          ))}
        </div>
      ) : null}

      {user && mine.data?.data.length ? (
        <section className="mt-5">
          <SectionHeader title={t('home.continue')} />
          <div className="row-cards" style={rowCols(mine.data.data.length, 4)}>
            {mine.data.data.map((enrollment, index) => (
              <ContinueCard key={enrollment.id} enrollment={enrollment} index={index} />
            ))}
          </div>
        </section>
      ) : null}

      {data.categories.length ? (
        <section className="mt-6">
          <SectionHeader title={t('home.categories')} />
          <div className="scroll-x lg:flex-wrap lg:overflow-visible">
            {data.categories.map((category) => (
              <Link
                key={category.id}
                to={`/search?categoryId=${category.id}`}
                className="flex shrink-0 snap-start items-center gap-2 rounded-pill border border-surface-line bg-white px-3.5 py-2 text-[12.5px] font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
              >
                <span className="h-2 w-2 rounded-full bg-brand/70" />
                {categoryLabel(category, locale)}
                <span className="num text-[11px] text-ink-faint">{category.coursesCount}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {isEmpty ? (
        <div className="mt-8">
          <EmptyState icon={<Sparkles />} title={t('home.empty.title')} body={t('home.empty.body')} />
        </div>
      ) : (
        <>
          <Carousel title={t('home.popular')} courses={data.popular} seeAllTo="/search?sort=popular" photos={photos} />
          {data.featured.length ? <Carousel title={t('home.featured')} courses={data.featured} seeAllTo="/search" photos={photos} /> : null}
          <Carousel title={t('home.topRated')} courses={data.topRated} seeAllTo="/search?sort=rating" photos={photos} />
          <Carousel title={t('home.newest')} courses={data.newest} seeAllTo="/search?sort=newest" photos={photos} />
        </>
      )}
    </div>
  );
}
