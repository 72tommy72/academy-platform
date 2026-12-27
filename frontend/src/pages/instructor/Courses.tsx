import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plus, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { catalog, teaching, type Course } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton, Table, Tabs, Td, Th, useToast } from '../../components/ui';
import { CourseCover } from '../../components/CourseCard';
import { formatDate, money, num } from '../../lib/format';
import { Stars } from '../../components/ui';
import { arNoun } from '../../lib/plural';

const TABS = ['all', 'draft', 'pending_review', 'published', 'rejected', 'archived'] as const;
type Tab = (typeof TABS)[number];

export function InstructorCoursesPage() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<Tab>('all');
  const queryClient = useQueryClient();
  const toast = useToast();

  const courses = useQuery({
    queryKey: ['courses', 'mine', tab],
    queryFn: () => catalog.mine({ status: tab === 'all' ? undefined : tab, limit: 30 }),
  });

  const submit = useMutation({
    mutationFn: (id: string) => teaching.submitCourse(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['courses', 'mine'] });
      toast(t('instructor.courses.submitted'), 'success');
    },
    onError: (error) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('instructor.courses.title')}</h1>
          <p className="text-[12.5px] text-ink-mute">{courses.data ? t('common.results', { count: courses.data.meta.total, noun: arNoun(courses.data.meta.total, 'result') }) : ''}</p>
        </div>
        <Link to="/instructor/courses/new">
          <Button size="sm">
            <Plus size={15} /> {t('instructor.courses.new')}
          </Button>
        </Link>
      </div>

      <div className="mt-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={TABS.map((value) => ({ value, label: t(`instructor.courses.tabs.${value}` as 'instructor.courses.tabs.all') }))}
        />
      </div>

      <div className="card mt-4 overflow-hidden">
        {courses.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : courses.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => courses.refetch()} />
          </div>
        ) : courses.data?.data.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{t('instructor.courses.course')}</Th>
                <Th>{t('instructor.courses.status')}</Th>
                <Th className="text-end">{t('instructor.courses.students')}</Th>
                <Th className="text-end">{t('instructor.courses.rating')}</Th>
                <Th className="text-end">{t('instructor.courses.price')}</Th>
                <Th className="text-end">{t('instructor.courses.updated')}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {courses.data.data.map((course: Course) => (
                <tr key={course.id} className="row-hover">
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <CourseCover
                        course={{ title: course.title, thumbnail: course.thumbnail, category: course.category, id: course.id }}
                        className="w-[72px] shrink-0"
                        rounded="rounded-md"
                      />
                      <div className="min-w-0">
                        <Link to={`/courses/${course.slug}`} className="line-clamp-1 max-w-[300px] text-[13px] font-medium text-ink hover:text-brand">
                          {course.title}
                        </Link>
                        <p className="text-[11px] text-ink-faint">{t('course.lessonsCount', { count: course.lessonsCount, noun: arNoun(course.lessonsCount, 'lesson') })}</p>
                        {course.reviewNote ? (
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-danger">{t('instructor.courses.reviewNote', { note: course.reviewNote })}</p>
                        ) : null}
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <Badge
                      tone={
                        course.status === 'published'
                          ? 'success'
                          : course.status === 'rejected'
                            ? 'danger'
                            : course.status === 'pending_review'
                              ? 'warning'
                              : 'neutral'
                      }
                    >
                      {t(`instructor.courses.tabs.${course.status}` as 'instructor.courses.tabs.draft')}
                    </Badge>
                  </Td>
                  <Td className="num text-end">{num(course.studentsCount)}</Td>
                  <Td className="text-end">{course.ratingCount ? <Stars value={course.ratingAverage} size={12} /> : <span className="text-ink-faint">—</span>}</Td>
                  <Td dir="ltr" className="num text-end">{course.price === 0 ? t('common.free') : money(course.price, course.currency)}</Td>
                  <Td className="text-end text-[12px]">{formatDate(course.updatedAt, locale)}</Td>
                  <Td>
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        to={`/instructor/courses/${course.id}/edit`}
                        className="rounded-lg px-2 py-1.5 text-[11.5px] font-medium text-brand transition hover:bg-surface"
                      >
                        {t('instructor.courses.edit')}
                      </Link>
                      <Link
                        to={`/instructor/courses/${course.id}/curriculum`}
                        className="rounded-lg px-2 py-1.5 text-[11.5px] font-medium text-ink-soft transition hover:bg-surface hover:text-ink"
                      >
                        {t('instructor.curriculum.title')}
                      </Link>
                      <Link to={`/courses/${course.slug}`} className="rounded-lg p-2 text-ink-faint transition hover:bg-surface hover:text-ink" title={t('common.seeAll')}>
                        <ExternalLink size={14} />
                      </Link>
                      {course.status === 'draft' || course.status === 'rejected' ? (
                        <Button variant="secondary" size="sm" loading={submit.isPending} onClick={() => submit.mutate(course.id)}>
                          <Send size={13} /> {t('instructor.courses.submitForReview')}
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="p-4">
            <EmptyState title={t('instructor.courses.empty')} />
          </div>
        )}
      </div>
    </div>
  );
}
