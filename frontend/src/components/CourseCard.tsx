import { Link } from 'react-router-dom';
import { BookOpen, PlayCircle, Sparkles, Users } from 'lucide-react';
import type { Course } from '../lib/api';
import { categoryLabel, discountPercent, duration, hueFrom, initials, money, num } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Progress, Stars, cx } from './ui';
import { arNoun } from '../lib/plural';

type CoverCourse = { title: string; thumbnail: string | null; category?: { name: string; nameAr?: string | null } | null; id: string };

/** Real photos in `public/images`, one set per field, so a row reads as varied.
 *  Order matters: the first set whose pattern matches the category name wins. */
const COVER_SETS: { files: string[]; match: RegExp }[] = [
  {
    match: /(mobile|react native|flutter|موبايل|تطبيقات?)/i,
    files: ['/images/mobile-01.jpg', '/images/mobile-02.jpg', '/images/mobile-03.jpg'],
  },
  {
    match: /(data|analys|statistic|بيانات|تحليل)/i,
    files: [
      '/images/data-01.jpg',
      '/images/data-02.jpg',
      '/images/data-03.jpg',
      '/images/data-04.jpg',
      '/images/data-05.jpg',
    ],
  },
  {
    match: /(design|تصميم|ui|ux|figma)/i,
    files: [
      '/images/design-01.jpg',
      '/images/design-02.jpg',
      '/images/design-03.jpg',
      '/images/design-04.jpg',
      '/images/design-05.jpg',
      '/images/design-06.jpg',
    ],
  },
  {
    match: /(market|تسويق|content|seo|social)/i,
    files: ['/images/marketing-01.jpg', '/images/marketing-02.jpg', '/images/marketing-03.jpg'],
  },
  {
    match: /(business|finance|financial|account|محاسب|مالي|أعمال|اعمال)/i,
    files: ['/images/business-01.jpg', '/images/business-02.jpg', '/images/business-03.jpg'],
  },
  {
    match: /(language|english|german|langu|لغات|لغة|إنجليزي|انجليزي)/i,
    files: ['/images/lang-01.jpg', '/images/lang-02.jpg', '/images/lang-03.jpg', '/images/lang-04.jpg'],
  },
  {
    match: /(web|program|برمج|code|front|back|full ?stack|تطوير)/i,
    files: [
      '/images/web-01.jpg',
      '/images/web-02.jpg',
      '/images/web-03.jpg',
      '/images/web-04.jpg',
      '/images/web-05.jpg',
      '/images/web-06.jpg',
      '/images/web-07.jpg',
      '/images/web-08.jpg',
    ],
  },
];
const COVER_FALLBACK = ['/images/general-01.jpg', '/images/general-02.jpg'];
const ALL_COVERS = [...COVER_SETS.flatMap((set) => set.files), ...COVER_FALLBACK];

function coverSet(categoryName?: string | null) {
  return COVER_SETS.find((set) => set.match.test(categoryName ?? ''))?.files ?? COVER_FALLBACK;
}

/** One photo for a single card: stable per course, varied inside the category set. */
export function coverFor(course: { id: string; title: string; category?: { name: string } | null }, index = 0) {
  const set = coverSet(course.category?.name);
  return set[(hueFrom(course.id + course.title) + index) % set.length];
}

/** Photos for every card of one screen: never the same file twice while there are
 *  unused photos left, so a row or a page cannot repeat an image. */
export function assignCovers(items: { id: string; title: string; categoryName?: string | null }[]) {
  const used = new Set<string>();
  const pointers = new Map<string, number>();
  const out = new Map<string, string>();
  for (const item of items) {
    // the same course can appear in several rows: assign it once, first occurrence wins
    if (out.has(item.id)) continue;
    const set = coverSet(item.categoryName);
    const key = set.join('|');
    let pointer = pointers.get(key) ?? 0;
    let pick: string | undefined;
    for (let step = 0; step < set.length; step++) {
      const candidate = set[(pointer + step) % set.length];
      if (!used.has(candidate)) {
        pick = candidate;
        pointer = (pointer + step + 1) % set.length;
        break;
      }
    }
    if (!pick) pick = ALL_COVERS.find((file) => !used.has(file));
    if (!pick) pick = set[0];
    used.add(pick);
    pointers.set(key, pointer);
    out.set(item.id, pick);
  }
  return out;
}

/** 16:9 cover: an explicit photo when the page assigned one, else the uploaded
 *  thumbnail, else the category photo. A generated tile sits underneath in case
 *  the photo cannot load. */
export function CourseCover({
  course,
  className,
  rounded = 'rounded-xl',
  photo,
}: {
  course: CoverCourse;
  className?: string;
  rounded?: string;
  photo?: string;
}) {
  const { locale } = useI18n();
  const hue = hueFrom(course.title + course.id);
  const src = photo ?? course.thumbnail ?? coverFor(course);
  return (
    <div
      className={cx('relative overflow-hidden bg-surface-line/50', rounded, className)}
      style={{ aspectRatio: '16 / 9' }}
    >
      <div
        className="absolute inset-0 flex flex-col justify-between p-3"
        style={{
          background: `linear-gradient(135deg, hsl(${hue} 58% 46%), hsl(${(hue + 42) % 360} 62% 34%))`,
        }}
        aria-hidden
      >
        <span className="text-[10px] font-semibold uppercase tracking-[.14em] text-white/70">
          {categoryLabel(course.category, locale)}
        </span>
        <span className="text-[19px] font-bold leading-none text-white/85">{initials(course.title)}</span>
      </div>
      <img
        src={src}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
        onError={(event) => {
          event.currentTarget.style.display = 'none';
        }}
      />
    </div>
  );
}

export function PriceTag({ course, size = 'md' }: { course: Pick<Course, 'price' | 'compareAtPrice' | 'currency'>; size?: 'sm' | 'md' | 'lg' }) {
  const { t } = useI18n();
  const off = discountPercent(course.price, course.compareAtPrice);
  if (course.price === 0) {
    return <span className={cx('font-bold text-success', size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-[13px]' : 'text-sm')}>{t('common.free')}</span>;
  }
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span dir="ltr" className={cx('num font-bold text-ink', size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-[13px]' : 'text-[15px]')}>
        {money(course.price, course.currency)}
      </span>
      {course.compareAtPrice ? (
        <span dir="ltr" className={cx('num text-ink-faint line-through', size === 'lg' ? 'text-sm' : 'text-[12px]')}>
          {money(course.compareAtPrice, course.currency)}
        </span>
      ) : null}
      {off ? (
        <Badge tone="danger" className="!px-1.5 !py-0.5 !text-[10.5px]">
          {t('course.sale', { percent: off })}
        </Badge>
      ) : null}
    </span>
  );
}

export function CourseCard({ course, width = 'fixed', photo }: { course: Course; width?: 'fixed' | 'fluid'; photo?: string }) {
  const { t } = useI18n();
  return (
    <Link
      to={`/courses/${course.slug}`}
      className={cx(
        'group card flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-pop',
        width === 'fixed' ? 'w-[248px] shrink-0 snap-start sm:w-[264px] lg:w-auto lg:shrink' : 'w-full',
      )}
    >
      <div className="relative">
        <CourseCover course={course} rounded="rounded-none" photo={photo} />
        {course.includedInSubscription ? (
          <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-pill bg-white/95 px-2 py-1 text-[10.5px] font-semibold text-brand shadow-sm">
            <Sparkles size={11} /> {t('course.included')}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3.5">
        <h3 dir="auto" className="line-clamp-2 text-[14.5px] font-semibold leading-snug text-ink group-hover:text-brand">{course.title}</h3>
        <p dir="auto" className="truncate text-[12.5px] text-ink-mute">{course.teacher?.userName}</p>
        <div className="flex items-center gap-2">
          {course.ratingCount > 0 ? <Stars value={course.ratingAverage} count={course.ratingCount} /> : <span className="text-[12px] text-ink-faint">—</span>}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-1">
          <PriceTag course={course} size="sm" />
          <span className="flex items-center gap-1 text-[11.5px] text-ink-faint">
            <Users size={12} /> <span className="num">{num(course.studentsCount)}</span>
          </span>
        </div>
        <span className="text-[11px] text-ink-faint">
          {t('course.lessonsCount', { count: course.lessonsCount, noun: arNoun(course.lessonsCount, 'lesson') })} · {duration(course.totalDurationSeconds, t)}
        </span>
      </div>
    </Link>
  );
}

/** Horizontal list row: search results, my-learning, admin tables. */
export function CourseRow({ course, progress, photo, children }: { course: Course; progress?: number; photo?: string; children?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <Link to={`/courses/${course.slug}`} className="card group flex gap-3.5 p-3 transition hover:shadow-pop sm:p-4">
      <CourseCover course={course} className="w-[132px] shrink-0 sm:w-[188px]" photo={photo} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <h3 dir="auto" className="line-clamp-2 text-[14.5px] font-semibold leading-snug text-ink group-hover:text-brand">{course.title}</h3>
          {course.price !== undefined ? <PriceTag course={course} size="sm" /> : null}
        </div>
        <p dir="auto" className="truncate text-[12.5px] text-ink-mute">{course.teacher?.userName}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-mute">
          {course.ratingCount > 0 ? <Stars value={course.ratingAverage} count={course.ratingCount} /> : null}
          <span>{t('course.lessonsCount', { count: course.lessonsCount, noun: arNoun(course.lessonsCount, 'lesson') })}</span>
          <span>{duration(course.totalDurationSeconds, t)}</span>
          <Badge tone="neutral">{t(`level.${course.level}` as 'level.beginner')}</Badge>
        </div>
        {progress !== undefined ? (
          <div className="mt-1 flex items-center gap-2">
            <Progress value={progress} className="max-w-[180px]" />
            <span className="num text-[11.5px] text-ink-mute">{progress}%</span>
          </div>
        ) : null}
        {children}
      </div>
    </Link>
  );
}

/** Column count for a `.row-cards` row. A row with more cards than the design's own
 *  column count keeps them, but a row holding the full set fills the width with the
 *  cards it has, so the grid keeps the same two edges as the section title above it
 *  instead of leaving an empty track. A short row (one or two cards) keeps the design's
 *  columns rather than stretching a lone card across the page. */
export function rowCols(count: number, max = 5): React.CSSProperties {
  const cols = Math.min(Math.max(count, 4), max);
  return { '--row-cols': Math.min(cols, 4), '--row-cols-xl': cols } as React.CSSProperties;
}

export function SectionHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 dir="auto" className="text-[17px] font-bold sm:text-[19px]">{title}</h2>
      {action}
    </div>
  );
}

export function LessonTypeIcon({ type }: { type: 'video' | 'article' | 'quiz' | 'assignment' }) {
  if (type === 'video') return <PlayCircle size={15} className="text-brand" />;
  if (type === 'quiz') return <Sparkles size={15} className="text-accent" />;
  if (type === 'assignment') return <BookOpen size={15} className="text-warning" />;
  return <BookOpen size={15} className="text-ink-mute" />;
}
