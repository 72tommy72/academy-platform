import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NotebookPen, Search } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { catalog, lessons } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { EmptyState, ErrorState, Input, MixedValue, Skeleton } from '../components/ui';
import { formatDate } from '../lib/format';

function clockLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

export function CourseNotesPage() {
  const { slug = '' } = useParams();
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');

  const course = useQuery({ queryKey: ['course', slug], queryFn: () => catalog.course(slug) });
  const notes = useQuery({
    queryKey: ['course-notes', course.data?.id],
    queryFn: () => lessons.courseNotes(course.data!.id),
    enabled: !!course.data?.id,
  });

  const all = notes.data?.data ?? [];
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((note) => note.body.toLowerCase().includes(needle) || (note.lesson?.title ?? '').toLowerCase().includes(needle));
  }, [all, query]);

  const groups = useMemo(() => {
    const map = new Map<string, { title: string; lessonId: string; notes: typeof all }>();
    for (const note of filtered) {
      const key = note.lesson?.id ?? 'unknown';
      const entry = map.get(key) ?? { title: note.lesson?.title ?? '', lessonId: key, notes: [] as typeof all };
      entry.notes.push(note);
      map.set(key, entry);
    }
    return Array.from(map.values());
  }, [filtered]);

  return (
    <div className="animate-fade-up space-y-3">
      <div>
        <p className="text-[11.5px] text-ink-mute">{course.data?.title ?? ''}</p>
        <h1 className="flex items-center gap-2 text-[20px]">
          <NotebookPen size={18} className="text-brand" /> {t('courseNotes.title')}{' '}
          <span className="num text-[13px] font-normal text-ink-faint">({all.length})</span>
        </h1>
      </div>

      <div className="relative">
        <Search size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-ink-faint" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('courseNotes.search')}
          className="pe-9"
        />
      </div>

      {notes.isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : notes.isError ? (
        <ErrorState message={t('common.error')} onRetry={() => notes.refetch()} />
      ) : !all.length ? (
        <EmptyState icon={<NotebookPen />} title={t('courseNotes.empty')} body={t('courseNotes.emptyHint')} />
      ) : !filtered.length ? (
        <EmptyState icon={<Search />} title={t('courseNotes.searchEmpty', { query: query.trim() })} body={t('courseNotes.searchEmptyHint')} />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.lessonId}>
              <div className="mb-1.5 flex items-center gap-2">
                <h2 dir="auto" className="text-[13px] font-semibold text-ink">{group.title}</h2>
                <Link
                  to={`/learn/${slug}/${group.lessonId}`}
                  className="ms-auto text-[11.5px] font-medium text-brand hover:underline"
                >
                  {t('courseNotes.openLesson')}
                </Link>
              </div>
              <ul className="space-y-2">
                {group.notes.map((note) => (
                  <li key={note.id}>
                    <Link
                      to={`/learn/${slug}/${group.lessonId}`}
                      className="card block p-3 transition hover:border-brand/40"
                    >
                      <div className="flex items-center gap-2">
                        {note.positionSeconds !== null ? (
                          <span className="num rounded-md bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-brand">
                            {clockLabel(note.positionSeconds ?? 0)}
                          </span>
                        ) : (
                          <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-mute">
                            {t('notes.general')}
                          </span>
                        )}
                        <span className="num text-[10.5px] text-ink-faint">{formatDate(note.createdAt, locale)}</span>
                      </div>
                      <p className="mt-1 line-clamp-3 text-[12.5px] leading-relaxed text-ink-soft">
                        <MixedValue text={note.body} />
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
