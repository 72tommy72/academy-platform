import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, BookOpen, PlayCircle, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { learning, type Enrollment } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Progress, Skeleton, Tabs, cx } from '../components/ui';
import { CourseCover, assignCovers } from '../components/CourseCard';
import { formatDate } from '../lib/format';
import { arNounGenitive } from '../lib/plural';

function EnrollmentCard({ enrollment, photo }: { enrollment: Enrollment; photo?: string }) {
  const { t, locale } = useI18n();
  const cover = {
    title: enrollment.course.title,
    thumbnail: enrollment.course.thumbnail,
    category: enrollment.course.category ?? null,
    id: enrollment.courseId,
  };
  return (
    <div className={cx('card overflow-hidden', enrollment.accessPaused && 'opacity-70')}>
      <div className="flex flex-col sm:flex-row sm:items-stretch">
        <CourseCover course={cover} photo={photo} rounded="rounded-none" className="h-40 sm:h-auto sm:w-[210px] sm:shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <Link to={`/courses/${enrollment.course.slug}`} className="line-clamp-2 text-[15px] font-semibold text-ink hover:text-brand">
              {enrollment.course.title}
            </Link>
            {enrollment.completed ? <Badge tone="success">{t('learning.completed')}</Badge> : null}
          </div>

          {enrollment.lastLesson ? (
            <p className="line-clamp-1 text-[12.5px] text-ink-mute">{t('learning.lastLesson', { title: enrollment.lastLesson.title })}</p>
          ) : null}

          <div className="mt-1 flex items-center gap-2">
            <Progress value={enrollment.progressPercent} className="max-w-[220px] flex-1" tone={enrollment.completed ? 'success' : 'brand'} />
            <span className="num text-[11.5px] font-semibold text-ink-soft">{t('learning.progress', { percent: enrollment.progressPercent })}</span>
          </div>
          <p className="num text-[11.5px] text-ink-faint">
            {t('learning.lessonsDone', { done: enrollment.completedLessonsCount, total: enrollment.course.lessonsCount, noun: arNounGenitive(enrollment.course.lessonsCount, 'lesson') })}
          </p>

          {enrollment.accessPaused ? (
            <div className="mt-1 flex items-start gap-2 rounded-xl bg-warning-soft/70 p-2.5 text-[11.5px] text-warning">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                <strong className="block">{t('learning.paused')}</strong>
                {t('learning.pausedBody')}
              </span>
            </div>
          ) : null}

          <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
            {enrollment.completed && enrollment.certificate ? (
              <Button size="sm" variant="secondary">
                <Award size={14} /> {t('learning.certificate')}
              </Button>
            ) : (
              <Link to={`/learn/${enrollment.course.slug}`}>
                <Button size="sm">
                  <PlayCircle size={14} /> {t('learning.continue')}
                </Button>
              </Link>
            )}
            <span className="text-[11px] text-ink-faint">{formatDate(enrollment.enrolledAt, locale)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MyLearningPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [tab, setTab] = useState<'in_progress' | 'completed'>('in_progress');

  const enrollments = useQuery({
    queryKey: ['enrollments', tab],
    queryFn: () => learning.myEnrollments({ status: tab, limit: 20 }),
    enabled: !!user,
  });

  return (
    <div className="animate-fade-up">
      <h1 className="text-[20px] sm:text-[24px]">{t('learning.title')}</h1>
      <div className="mt-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'in_progress', label: t('learning.inProgress') },
            { value: 'completed', label: t('learning.completed') },
          ]}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
        {enrollments.isLoading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40 w-full" />)
        ) : enrollments.isError ? (
          <ErrorState message={t('common.error')} onRetry={() => enrollments.refetch()} retryLabel={t('common.retry')} />
        ) : enrollments.data?.data.length ? (
          (() => {
            const covers = assignCovers(
              enrollments.data.data.map((e) => ({
                id: e.courseId,
                title: e.course.title,
                categoryName: e.course.category?.name,
              })),
            );
            return enrollments.data.data.map((enrollment) => (
              <EnrollmentCard key={enrollment.id} enrollment={enrollment} photo={covers.get(enrollment.courseId)} />
            ));
          })()
        ) : (
          <EmptyState
            icon={<BookOpen />}
            title={t('learning.empty')}
            body={t('learning.emptyHint')}
            action={
              <Link to="/search">
                <Button size="sm">{t('checkout.browse')}</Button>
              </Link>
            }
          />
        )}
      </div>
    </div>
  );
}
