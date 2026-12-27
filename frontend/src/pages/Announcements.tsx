import { useQuery } from '@tanstack/react-query';
import { Megaphone } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { catalog, lessons } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, EmptyState, ErrorState, Skeleton } from '../components/ui';
import { NotificationText } from '../components/NotificationText';
import { relative } from '../lib/format';

export function CourseAnnouncementsPage() {
  const { slug = '' } = useParams();
  const { t, locale } = useI18n();

  const course = useQuery({ queryKey: ['course', slug], queryFn: () => catalog.course(slug) });
  const list = useQuery({
    queryKey: ['course-announcements', course.data?.id],
    queryFn: () => lessons.announcements(course.data!.id),
    enabled: !!course.data?.id,
  });

  const rows = list.data?.data ?? [];

  return (
    <div className="animate-fade-up space-y-3">
      <div>
        <p className="text-[11.5px] text-ink-mute">{course.data?.title ?? ''}</p>
        <h1 className="flex items-center gap-2 text-[20px]">
          <Megaphone size={18} className="text-brand" /> {t('announcements.title')}
        </h1>
      </div>

      {list.isLoading ? (
        <div className="space-y-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState message={t('common.error')} onRetry={() => list.refetch()} />
      ) : rows.length ? (
        <div className="space-y-2">
          {rows.map((item) => (
            <article key={item.id} className="card p-3.5">
              <div className="flex items-center gap-2">
                <Avatar
                  name={course.data?.teacher?.userName ?? t('announcements.badge')}
                  src={course.data?.teacher?.avatar ?? null}
                  size={26}
                />
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold text-ink">
                    {course.data?.teacher?.userName ?? t('announcements.badge')}
                  </p>
                  <p className="text-[10.5px] text-ink-faint">{relative(item.createdAt, locale)}</p>
                </div>
                <Badge tone="brand" className="ms-auto">
                  {t('announcements.badge')}
                </Badge>
              </div>
              <h2 className="mt-1.5 text-[14px] font-semibold text-ink">
                <NotificationText text={item.title} />
              </h2>
              <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">
                <NotificationText text={item.body} />
              </p>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState icon={<Megaphone />} title={t('announcements.empty')} body={t('announcements.emptyHint')} />
      )}

      <Link to={`/learn/${slug}`} className="block text-center text-[12px] font-medium text-brand hover:underline">
        {t('announcements.backToCourse')}
      </Link>
    </div>
  );
}
