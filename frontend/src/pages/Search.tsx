import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Filter, Search as SearchIcon, SlidersHorizontal, Star, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { catalog } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, Chip, EmptyState, ErrorState, Field, Input, Select, Sheet, Skeleton, Switch, Tabs, cx } from '../components/ui';
import { CourseRow, assignCovers } from '../components/CourseCard';
import { arNoun } from '../lib/plural';
import { categoryLabel } from '../lib/format';

const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
const SORTS = ['relevance', 'newest', 'popular', 'rating', 'price_asc', 'price_desc'] as const;
const LANGUAGES = [
  { code: 'ar', label: 'العربية' },
  { code: 'en', label: 'English' },
];
const RECENT_KEY = 'academy.recentSearches';

type Filters = {
  search: string;
  categoryId: string;
  level: string;
  language: string;
  price: string;
  minRating: string;
  includedInSubscription: string;
  sort: string;
};

export function SearchPage() {
  const { t, locale } = useI18n();
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const [term, setTerm] = useState(params.get('search') ?? '');
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });

  const filters: Filters = useMemo(
    () => ({
      search: params.get('search') ?? '',
      categoryId: params.get('categoryId') ?? '',
      level: params.get('level') ?? '',
      language: params.get('language') ?? '',
      price: params.get('price') ?? '',
      minRating: params.get('minRating') ?? '',
      includedInSubscription: params.get('includedInSubscription') ?? '',
      sort: params.get('sort') ?? 'relevance',
    }),
    [params],
  );
  const page = Number(params.get('page') ?? 1);

  const categories = useQuery({ queryKey: ['categories'], queryFn: catalog.categories });
  const courses = useQuery({
    queryKey: ['courses', filters, page],
    queryFn: () =>
      catalog.search({
        search: filters.search || undefined,
        categoryId: filters.categoryId || undefined,
        level: filters.level || undefined,
        language: filters.language || undefined,
        price: filters.price || undefined,
        minRating: filters.minRating || undefined,
        includedInSubscription: filters.includedInSubscription || undefined,
        sort: filters.sort,
        page,
        limit: 12,
      }),
  });

  const apply = (patch: Partial<Filters>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === 'sort' && value === 'relevance')) next.delete(key);
      else next.set(key, String(value));
    }
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    setTerm(filters.search);
  }, [filters.search]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const clean = term.trim();
    apply({ search: clean });
    if (clean) {
      const next = [clean, ...recent.filter((item) => item !== clean)].slice(0, 6);
      setRecent(next);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    }
  };

  const activeChips: { key: keyof Filters; label: string }[] = [];
  if (filters.categoryId) {
    const category = categories.data?.find((item) => item.id === filters.categoryId);
    activeChips.push({ key: 'categoryId', label: category ? categoryLabel(category, locale) : filters.categoryId });
  }
  if (filters.level) activeChips.push({ key: 'level', label: t(`level.${filters.level}` as 'level.beginner') });
  if (filters.language) activeChips.push({ key: 'language', label: LANGUAGES.find((l) => l.code === filters.language)?.label ?? filters.language });
  if (filters.price) activeChips.push({ key: 'price', label: t(`price.${filters.price}` as 'price.free') });
  if (filters.minRating) activeChips.push({ key: 'minRating', label: t('rating.up', { n: filters.minRating }) });
  if (filters.includedInSubscription) activeChips.push({ key: 'includedInSubscription', label: t('search.filters.subscription') });

  const filtersBody = (
    <div className="space-y-5">
      <Field label={t('search.filters.category')}>
        <Select value={filters.categoryId} onChange={(event) => apply({ categoryId: event.target.value })}>
          <option value="">{t('common.all')}</option>
          {categories.data?.map((category) => (
            <option key={category.id} value={category.id}>
              {categoryLabel(category, locale)} ({category.coursesCount})
            </option>
          ))}
        </Select>
      </Field>

      <div>
        <p className="label">{t('search.filters.level')}</p>
        <div className="flex flex-wrap gap-1.5">
          {LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => apply({ level: filters.level === level ? '' : level })}
              className={cx(
                'rounded-pill px-3 py-1.5 text-[12.5px] font-medium transition',
                filters.level === level ? 'bg-brand text-white' : 'bg-white text-ink-soft ring-1 ring-inset ring-surface-line hover:text-ink',
              )}
            >
              {t(`level.${level}` as 'level.beginner')}
            </button>
          ))}
        </div>
      </div>

      <Field label={t('search.filters.language')}>
        <Select value={filters.language} onChange={(event) => apply({ language: event.target.value })}>
          <option value="">{t('common.all')}</option>
          {LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </Select>
      </Field>

      <div>
        <p className="label">{t('search.filters.price')}</p>
        <div className="flex gap-1.5">
          {[
            ['', t('price.all')],
            ['free', t('price.free')],
            ['paid', t('price.paid')],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => apply({ price: value })}
              className={cx(
                'flex-1 rounded-lg px-2 py-2 text-[12.5px] font-medium transition',
                filters.price === value ? 'bg-brand text-white' : 'bg-white text-ink-soft ring-1 ring-inset ring-surface-line hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="label">{t('search.filters.rating')}</p>
        <div className="flex flex-wrap gap-1.5">
          {['', '4', '4.5'].map((value) => (
            <button
              key={value || 'any'}
              type="button"
              onClick={() => apply({ minRating: value })}
              className={cx(
                'inline-flex items-center gap-1 rounded-pill px-3 py-1.5 text-[12.5px] font-medium transition',
                filters.minRating === value ? 'bg-brand text-white' : 'bg-white text-ink-soft ring-1 ring-inset ring-surface-line hover:text-ink',
              )}
            >
              {value ? (
                <>
                  <Star size={12} className={filters.minRating === value ? 'fill-white' : 'fill-accent text-accent'} /> {value}+
                </>
              ) : (
                t('rating.any')
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-3">
        <span className="text-[13px] font-medium text-ink-soft">{t('search.filters.subscription')}</span>
        <Switch
          checked={filters.includedInSubscription === 'true'}
          onChange={(next) => apply({ includedInSubscription: next ? 'true' : '' })}
          label={t('search.filters.subscription')}
        />
      </div>

      <Field label={t('search.filters.sort')}>
        <Select value={filters.sort} onChange={(event) => apply({ sort: event.target.value })}>
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`sort.${sort === 'price_asc' ? 'priceAsc' : sort === 'price_desc' ? 'priceDesc' : sort === 'relevance' ? 'relevant' : sort}` as 'sort.relevant')}
            </option>
          ))}
        </Select>
      </Field>

      {activeChips.length ? (
        <Button variant="ghost" size="sm" fullWidth onClick={() => setParams(new URLSearchParams(filters.search ? { search: filters.search } : {}), { replace: true })}>
          {t('search.clearAll')}
        </Button>
      ) : null}
    </div>
  );

  const total = courses.data?.meta.total ?? 0;
  const photoMap = useMemo(
    () =>
      assignCovers(
        (courses.data?.data ?? []).map((course) => ({ id: course.id, title: course.title, categoryName: course.category?.name })),
      ),
    [courses.data],
  );

  return (
    <div className="animate-fade-up">
      <form onSubmit={submitSearch} className="flex items-center gap-2">
        <div className="relative flex-1">
          <SearchIcon size={17} className="absolute inset-y-0 start-3.5 my-auto text-ink-faint" />
          <Input
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder={t('search.placeholder')}
            className="ps-10"
            aria-label={t('search.placeholder')}
          />
        </div>
        <Button type="button" variant="secondary" size="md" className="lg:hidden" onClick={() => setSheet(true)}>
          <SlidersHorizontal size={16} />
          {t('common.filters')}
          {activeChips.length ? <span className="num ms-1 rounded-full bg-brand px-1.5 text-[10.5px] text-white">{activeChips.length}</span> : null}
        </Button>
      </form>

      {!filters.search && recent.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] text-ink-faint">{t('search.title')}:</span>
          {recent.map((item) => (
            <Chip key={item} onRemove={() => {
              const next = recent.filter((value) => value !== item);
              setRecent(next);
              localStorage.setItem(RECENT_KEY, JSON.stringify(next));
            }}>
              <button type="button" onClick={() => apply({ search: item })} className="hover:text-brand">
                {item}
              </button>
            </Chip>
          ))}
        </div>
      ) : null}

      <div className="mt-5 flex gap-6">
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="card sticky top-20 p-4">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-ink">
              <Filter size={15} /> {t('common.filters')}
            </div>
            {filtersBody}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-[17px] font-bold">
                {filters.search ? t('search.resultsFor', { q: filters.search }) : t('search.title')}
              </h1>
              <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: total, noun: arNoun(total, 'result') })}</p>
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <Select value={filters.sort} onChange={(event) => apply({ sort: event.target.value })} className="!w-auto !py-2 !text-[12.5px]">
                {SORTS.map((sort) => (
                  <option key={sort} value={sort}>
                    {t(`sort.${sort === 'price_asc' ? 'priceAsc' : sort === 'price_desc' ? 'priceDesc' : sort === 'relevance' ? 'relevant' : sort}` as 'sort.relevant')}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {activeChips.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {activeChips.map((chip) => (
                <Chip key={chip.key} onRemove={() => apply({ [chip.key]: '' } as Partial<Filters>)}>
                  {chip.label}
                </Chip>
              ))}
            </div>
          ) : null}

          <div className="mt-4 space-y-3">
            {courses.isLoading ? (
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-[118px] w-full" />)
            ) : courses.isError ? (
              <ErrorState message={t('common.error')} onRetry={() => courses.refetch()} retryLabel={t('common.retry')} />
            ) : courses.data?.data.length ? (
              courses.data.data.map((course) => (
                <CourseRow key={course.id} course={course} photo={photoMap.get(course.id)} />
              ))
            ) : (
              <EmptyState
                icon={<X />}
                title={t('search.empty')}
                body={t('search.emptyHint')}
                action={
                  activeChips.length ? (
                    <Button variant="secondary" size="sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                      {t('search.clearAll')}
                    </Button>
                  ) : null
                }
              />
            )}
          </div>

          {courses.data && courses.data.meta.totalPages > 1 ? (
            <div className="mt-5">
              <Tabs
                items={Array.from({ length: Math.min(courses.data.meta.totalPages, 8) }, (_, index) => ({
                  value: String(index + 1),
                  label: String(index + 1),
                }))}
                value={String(page)}
                onChange={(value) => {
                  const next = new URLSearchParams(params);
                  next.set('page', value);
                  setParams(next, { replace: true });
                }}
              />
            </div>
          ) : null}
        </div>
      </div>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title={t('common.filters')}
        footer={
          <Button fullWidth onClick={() => setSheet(false)}>
            {t('search.show', { count: total, noun: arNoun(total, 'result') })}
          </Button>
        }
      >
        {filtersBody}
      </Sheet>
    </div>
  );
}
