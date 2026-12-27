import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GripVertical, Image as ImageIcon, Plus, Save, Trash2, Upload } from 'lucide-react';
import { administration, catalog, type Course } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Link } from 'react-router-dom';
import { formatDate } from '../../lib/format';
import { arNoun } from '../../lib/plural';
import { Badge, Button, Field, Input, Select, Skeleton, Switch, useToast } from '../../components/ui';
import { CourseCover } from '../../components/CourseCard';

function HomeTabs({ active }: { active: 'banners' | 'featured' }) {
  const items = [
    { key: 'banners', to: '/admin/home/banners', label: 'adminHome.bannersTitle' },
    { key: 'featured', to: '/admin/home/featured', label: 'adminHome.featuredTitle' },
  ] as const;
  return <div className="mt-3 flex gap-2">{items.map((item) => <HomeTab key={item.key} to={item.to} label={item.label} active={active === item.key} />)}</div>;
}

function HomeTab({ to, label, active }: { to: string; label: 'adminHome.bannersTitle' | 'adminHome.featuredTitle'; active: boolean }) {
  const { t } = useI18n();
  return (
    <Link to={to} className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium ${active ? 'bg-brand text-white' : 'bg-white text-ink-soft hover:bg-surface-soft'}`}>
      {t(label)}
    </Link>
  );
}

export interface HomeBanner {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  linkType: 'course' | 'bundle' | 'category' | 'subscription' | 'url' | 'none';
  linkTarget: string | null;
  locale: 'all' | 'ar' | 'en';
  position: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
}

export interface FeaturedEntry {
  course: Course;
  courseId: string;
  position: number;
  shown: boolean;
}

const LINK_TYPES = ['none', 'course', 'bundle', 'category', 'subscription', 'url'] as const;
const LOCALES = ['all', 'ar', 'en'] as const;

export function AdminHomeBannersPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const home = useQuery({ queryKey: ['admin-home'], queryFn: () => administration.home() });
  const banners = useMemo(
    () => [...(home.data?.banners ?? [])].sort((a, b) => a.position - b.position),
    [home.data],
  );

  const live = useMemo(() => banners.filter((banner) => banner.isActive), [banners]);
  const hero = live[0] ?? banners[0];

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    subtitle: '',
    imageUrl: '',
    linkType: 'course' as (typeof LINK_TYPES)[number],
    linkTarget: '',
    locale: 'all' as (typeof LOCALES)[number],
    startsAt: '',
    endsAt: '',
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin-home'] });

  const upload = useMutation({
    mutationFn: (file: File) => administration.uploadImage(file),
    onSuccess: (result) => setForm((prev) => ({ ...prev, imageUrl: result.url })),
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const create = useMutation({
    mutationFn: () =>
      administration.createBanner({
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || undefined,
        imageUrl: form.imageUrl,
        linkType: form.linkType,
        linkTarget: form.linkType === 'none' ? undefined : form.linkTarget.trim() || undefined,
        locale: form.locale,
        position: banners.length,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setForm({ title: '', subtitle: '', imageUrl: '', linkType: 'course', linkTarget: '', locale: 'all', startsAt: '', endsAt: '' });
      toast(t('adminHome.bannerCreated'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<HomeBanner> }) => administration.updateBanner(id, body),
    onSuccess: refresh,
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => administration.deleteBanner(id),
    onSuccess: () => {
      toast(t('adminHome.bannerDeleted'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-ink sm:text-[24px]">{t('adminHome.bannersTitle')}</h1>
          <p className="mt-1 text-[12.5px] text-ink-soft">{t('adminHome.bannersSubtitle')}</p>
        </div>
        <Button size="sm" onClick={() => setOpen((prev) => !prev)}>
          <Plus size={14} /> {t('adminHome.newBanner')}
        </Button>
      </div>

      <HomeTabs active="banners" />

      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="card p-3">
          <p className="mb-2 text-[11.5px] font-semibold text-ink-mute">{t('adminHome.preview')}</p>
          <div className="rounded-[26px] border border-surface-line bg-surface p-2">
            <div className="overflow-hidden rounded-[20px] bg-white">
              <div className="relative h-32 bg-ink/5">
                {hero?.imageUrl ? (
                  <img src={hero.imageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="grid h-full place-items-center text-ink-faint">
                    <ImageIcon size={22} />
                  </span>
                )}
                <span className="absolute inset-x-2 bottom-2 rounded-lg bg-white/90 px-2 py-1">
                  <span className="block truncate text-[11px] font-semibold text-ink">
                    {hero?.title ?? t('adminHome.previewEmpty')}
                  </span>
                  {hero?.subtitle ? (
                    <span dir="auto" className="block truncate text-[9.5px] text-ink-mute">{hero.subtitle}</span>
                  ) : null}
                </span>
              </div>
              {live.length ? (
                <div className="flex items-center justify-center gap-1 py-1.5">
                  {live.map((banner, i) => (
                    <span
                      key={banner.id}
                      className={i === 0 ? 'h-1.5 w-4 rounded-full bg-brand' : 'h-1.5 w-1.5 rounded-full bg-ink/25'}
                    />
                  ))}
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-2 p-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-14 rounded-lg bg-surface-soft" />
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          {open ? (
            <section className="card p-4">
              <h2 className="text-[14px] font-semibold text-ink">{t('adminHome.newBanner')}</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label={t('adminHome.title')}>
                  <Input value={form.title} maxLength={120} onChange={(event) => setForm({ ...form, title: event.target.value })} />
                </Field>
                <Field label={t('adminHome.subtitle')}>
                  <Input value={form.subtitle} maxLength={160} onChange={(event) => setForm({ ...form, subtitle: event.target.value })} />
                </Field>
                <Field label={t('adminHome.image')} hint={t('adminHome.imageHint')}>
                  <span className="flex gap-2">
                    <Input dir="ltr" value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} />
                    <Button variant="secondary" size="sm" loading={upload.isPending} onClick={() => fileRef.current?.click()}>
                      <Upload size={14} />
                    </Button>
                  </span>
                </Field>
                <Field label={t('adminHome.linkType')}>
                  <Select value={form.linkType} onChange={(event) => setForm({ ...form, linkType: event.target.value as (typeof LINK_TYPES)[number] })}>
                    {LINK_TYPES.map((value) => (
                      <option key={value} value={value}>
                        {t(`adminHome.link.${value}` as 'adminHome.link.none')}
                      </option>
                    ))}
                  </Select>
                </Field>
                {form.linkType !== 'none' ? (
                  <Field label={t('adminHome.linkTarget')}>
                    <Input dir="ltr" value={form.linkTarget} onChange={(event) => setForm({ ...form, linkTarget: event.target.value })} />
                  </Field>
                ) : null}
                <Field label={t('adminHome.language')}>
                  <Select value={form.locale} onChange={(event) => setForm({ ...form, locale: event.target.value as (typeof LOCALES)[number] })}>
                    {LOCALES.map((value) => (
                      <option key={value} value={value}>
                        {t(`adminHome.locale.${value}` as 'adminHome.locale.all')}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('adminHome.startsAt')}>
                  <Input type="date" dir="ltr" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
                </Field>
                <Field label={t('adminHome.endsAt')}>
                  <Input type="date" dir="ltr" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} />
                </Field>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload.mutate(file);
                }}
              />
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button size="sm" loading={create.isPending} disabled={!form.title.trim() || !form.imageUrl} onClick={() => create.mutate()}>
                  {t('adminHome.createBanner')}
                </Button>
              </div>
            </section>
          ) : null}

          {home.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : banners.length ? (
            <ul className="space-y-2">
              {banners.map((banner, index) => (
                <li key={banner.id} className="card flex items-center gap-3 p-3">
                  <GripVertical size={16} className="shrink-0 text-ink-faint" />
                  <img src={banner.imageUrl} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate text-[12.5px] font-medium text-ink">{banner.title}</p>
                    <p dir="auto" className="truncate text-[11px] text-ink-mute">{banner.subtitle}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">{t(`adminHome.link.${banner.linkType}` as 'adminHome.link.none')}</Badge>
                      <Badge tone="neutral">{t(`adminHome.locale.${banner.locale}` as 'adminHome.locale.all')}</Badge>
                      <span className="text-[10.5px] text-ink-faint">
                        {banner.startsAt ? formatDate(banner.startsAt, locale) : '—'} →{' '}
                        {banner.endsAt ? formatDate(banner.endsAt, locale) : '—'}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Switch
                      checked={banner.isActive}
                      onChange={(next) => update.mutate({ id: banner.id, body: { isActive: next } })}
                      label={t('adminHome.active')}
                    />
                    <button
                      type="button"
                      className="rounded-full p-1.5 text-ink-faint hover:bg-surface-soft"
                      onClick={() => remove.mutate(banner.id)}
                      aria-label={t('adminHome.delete')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <span className="sr-only">{index}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card px-4 py-6 text-center text-[12.5px] text-ink-mute">{t('adminHome.noBanners')}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function AdminFeaturedPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const home = useQuery({ queryKey: ['admin-home'], queryFn: () => administration.home() });
  const [query, setQuery] = useState('');
  const search = useQuery({
    queryKey: ['course-search', query],
    queryFn: () => catalog.search({ q: query, limit: 8, status: 'published' }),
    enabled: query.trim().length > 1,
  });

  const [order, setOrder] = useState<string[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    if (home.data) setOrder(home.data.featured.map((entry) => entry.courseId));
  }, [home.data]);

  const byId = useMemo(() => {
    const map = new Map<string, FeaturedEntry>();
    for (const entry of home.data?.featured ?? []) map.set(entry.courseId, entry);
    return map;
  }, [home.data]);

  const save = useMutation({
    mutationFn: () => administration.setFeatured(order),
    onSuccess: () => {
      toast(t('adminHome.orderSaved'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin-home'] });
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const move = (from: number, to: number) => {
    setOrder((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-ink sm:text-[24px]">{t('adminHome.featuredTitle')}</h1>
          <p className="mt-1 text-[12.5px] text-ink-soft">{t('adminHome.featuredSubtitle', { count: order.length })}</p>
        </div>
        <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>
          <Save size={14} /> {t('adminHome.saveOrder')}
        </Button>
      </div>

      <HomeTabs active="featured" />

      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          <div className="card p-3">
            <Field label={t('adminHome.addCourse')}>
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('adminHome.searchPlaceholder')} />
            </Field>
            {search.data?.data.length ? (
              <ul className="mt-2 space-y-1">
                {search.data.data
                  .filter((course) => !order.includes(course.id))
                  .slice(0, 6)
                  .map((course) => (
                    <li key={course.id}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-surface-soft"
                        onClick={() => setOrder((prev) => (prev.length >= 20 ? prev : [...prev, course.id]))}
                      >
                        <span dir="auto" className="min-w-0 truncate text-[12.5px] text-ink">{course.title}</span>
                        <Plus size={14} className="shrink-0 text-brand" />
                      </button>
                    </li>
                  ))}
              </ul>
            ) : null}
          </div>

          {home.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <ul className="space-y-2">
              {order.map((id, index) => {
                const entry = byId.get(id);
                const shown = entry?.shown ?? true;
                return (
                  <li
                    key={id}
                    draggable
                    onDragStart={() => setDragIndex(index)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null && dragIndex !== index) move(dragIndex, index);
                      setDragIndex(null);
                    }}
                    className={`card flex items-center gap-3 p-3 ${shown ? '' : 'opacity-60'}`}
                  >
                    <GripVertical size={16} className="shrink-0 cursor-grab text-ink-faint" />
                    <span className="num w-5 shrink-0 text-[11.5px] text-ink-faint">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-ink">{entry?.course.title ?? id}</p>
                      <p className="truncate text-[11px] text-ink-mute">
                        {entry?.course.teacher?.userName}
                        {entry?.course.ratingAverage ? ` · ${entry.course.ratingAverage.toFixed(1)}` : ''}
                        {entry?.course.studentsCount
                          ? ` · ${t('adminHome.studentsCount', {
                              count: entry.course.studentsCount,
                              noun: arNoun(entry.course.studentsCount, 'student'),
                            })}`
                          : ''}
                      </p>
                      {!shown ? <Badge tone="warning">{t('adminHome.notShown')}</Badge> : null}
                    </div>
                    <button
                      type="button"
                      className="shrink-0 rounded-full p-1.5 text-ink-faint hover:bg-surface-soft"
                      onClick={() => setOrder((prev) => prev.filter((item) => item !== id))}
                      aria-label={t('adminHome.delete')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card p-3">
          <p className="mb-2 text-[11.5px] font-semibold text-ink-mute">{t('adminHome.featuredPreview')}</p>
          <div className="rounded-xl border border-surface-line p-2">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-ink">{t('home.featured')}</span>
              <span className="text-[10px] font-semibold text-brand">{t('common.seeAll')}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {order.slice(0, 4).map((id) => {
                const entry = byId.get(id);
                return (
                  <div key={id} className="min-w-0">
                    <CourseCover course={entry?.course ?? { id, title: '?', category: null, thumbnail: null }} className="rounded-lg" />
                    <p className="mt-1 line-clamp-2 text-[10.5px] font-semibold leading-4 text-ink">
                      {entry?.course.title ?? id}
                    </p>
                    <p className="mt-0.5 truncate text-[9.5px] text-ink-mute">{entry?.course.teacher?.userName ?? ''}</p>
                    <p className="mt-0.5 text-[9.5px] font-semibold text-amber-600">
                      ★ {entry?.course.ratingAverage ? entry.course.ratingAverage.toFixed(1) : '—'}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
          <p className="mt-3 text-[10.5px] text-ink-faint">{t('adminHome.limit')}</p>
        </div>
      </div>
    </div>
  );
}
