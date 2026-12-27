import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Image as ImageIcon, ListChecks, Plus, Send, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PromoVideoCard } from './PromoVideo';
import { catalog, teaching, type CourseLevel, type CourseDraft } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Button, ErrorState, Field, Input, Select, Skeleton, Switch, Textarea, useToast } from '../../components/ui';
import { CourseCover } from '../../components/CourseCard';
import { money } from '../../lib/format';
import { arNoun } from '../../lib/plural';

const LEVELS: CourseLevel[] = ['beginner', 'intermediate', 'advanced'];
const LANGUAGES = ['ar', 'en'];

export function CourseEditorPage() {
  const { id = 'new' } = useParams();
  const creating = id === 'new';
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const course = useQuery({
    queryKey: ['course', 'edit', id],
    queryFn: () => teaching.course(id),
    enabled: !creating,
  });
  const categories = useQuery({ queryKey: ['categories'], queryFn: catalog.categories });

  const [form, setForm] = useState<CourseDraft>({
    title: '',
    titleEn: '',
    subtitle: '',
    description: '',
    categoryId: '',
    level: 'beginner',
    language: 'ar',
    price: 0,
    compareAtPrice: null,
    outcomes: [],
    requirements: [],
    includedInSubscription: false,
    thumbnail: null,
    promoLessonId: null,
  });
  const [outcomeDraft, setOutcomeDraft] = useState('');

  useEffect(() => {
    const data = course.data;
    if (!data) return;
    setForm({
      title: data.title,
      titleEn: data.titleEn ?? '',
      subtitle: data.subtitle ?? '',
      description: data.description ?? '',
      categoryId: data.categoryId,
      level: data.level,
      language: data.language,
      price: data.price,
      compareAtPrice: data.compareAtPrice,
      outcomes: data.outcomes ?? [],
      requirements: data.requirements ?? [],
      includedInSubscription: data.includedInSubscription,
      thumbnail: data.thumbnail,
      promoLessonId: data.promoLessonId,
    });
  }, [course.data]);

  const videoLessons = useMemo(
    () =>
      (course.data?.curriculum ?? []).flatMap((section) =>
        section.lessons.filter((lesson) => lesson.type === 'video').map((lesson) => ({ ...lesson, section: section.title })),
      ),
    [course.data],
  );

  const save = useMutation({
    mutationFn: async (submitAfter: boolean) => {
      const body: CourseDraft = {
        ...form,
        titleEn: form.titleEn?.trim() || undefined,
        subtitle: form.subtitle?.trim() || undefined,
        description: form.description?.trim() || undefined,
        compareAtPrice: form.compareAtPrice && form.compareAtPrice > 0 ? form.compareAtPrice : null,
      };
      const saved = creating ? await teaching.createCourse(body) : await teaching.updateCourse(id, body);
      if (submitAfter) await teaching.submitCourse(saved.id);
      return { saved, submitAfter };
    },
    onSuccess: ({ saved, submitAfter }) => {
      void queryClient.invalidateQueries({ queryKey: ['courses', 'mine'] });
      void queryClient.invalidateQueries({ queryKey: ['course', 'edit', saved.id] });
      toast(submitAfter ? t('instructor.editor.submitted') : t('instructor.editor.saved'), 'success');
      if (creating) navigate(`/instructor/courses/${saved.id}/edit`, { replace: true });
    },
    onError: (error) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const checklist = useQuery({
    queryKey: ['course', 'checklist', id],
    queryFn: () => teaching.checklist(id),
    enabled: !creating,
  });

  const descriptionLength = (form.description ?? '').trim().length;
  const priceValid = !form.compareAtPrice || form.compareAtPrice > (form.price ?? 0);
  const titleIsArabic = /[\u0600-\u06FF]/.test(form.title);
  const needsEnglishTitle = titleIsArabic && (form.titleEn ?? '').trim().length < 3;
  const canSave = form.title.trim().length >= 3 && !!form.categoryId && priceValid && !needsEnglishTitle;
  // ready = the checklist passes; canSubmit = it also may be sent now (not published or in review)
  const ready = checklist.data?.ready ?? false;
  const canSubmit = checklist.data?.canSubmit ?? false;

  if (!creating && course.isLoading) return <Skeleton className="h-72 w-full" />;
  if (!creating && (course.isError || !course.data)) {
    return <ErrorState message={t('common.error')} onRetry={() => course.refetch()} retryLabel={t('common.retry')} />;
  }

  const locked = course.data?.status === 'pending_review';

  return (
    <div className="animate-fade-up mx-auto max-w-[1080px]">
      <Link to="/instructor/courses" className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.courses.title')}
      </Link>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[20px] font-bold">{creating ? t('instructor.editor.newTitle') : t('instructor.editor.title')}</h1>
        <div className="flex items-center gap-2">
          {course.data ? (
            <Link to={`/instructor/courses/${id}/curriculum`} className="text-[12.5px] font-medium text-brand hover:underline">
              {t('instructor.curriculum.open')}
            </Link>
          ) : null}
          <Button variant="secondary" size="sm" loading={save.isPending} disabled={!canSave || locked} onClick={() => save.mutate(false)}>
            {t('instructor.editor.saveDraft')}
          </Button>
          <Button size="sm" loading={save.isPending} disabled={!canSave || !canSubmit || locked} onClick={() => save.mutate(true)}>
            <Send size={14} /> {t('instructor.courses.submitForReview')}
          </Button>
        </div>
      </div>

      {locked ? (
        <p className="mt-3 rounded-card border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[12px] text-ink-soft">
          {t('instructor.editor.locked')}
        </p>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <section className="card p-4">
            <h2 className="mb-3 text-[14px] font-semibold">{t('instructor.editor.basics')}</h2>
            <div className="space-y-3">
              <Field label={t('instructor.editor.courseTitle')}>
                <Input
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                  placeholder={t('instructor.editor.courseTitlePlaceholder')}
                />
              </Field>
              <Field
                label={t('instructor.editor.titleEn')}
                hint={t('instructor.editor.titleEnHint')}
                error={needsEnglishTitle ? t('instructor.editor.titleEnRequired') : undefined}
              >
                <Input
                  dir="ltr"
                  value={form.titleEn ?? ''}
                  onChange={(event) => setForm({ ...form, titleEn: event.target.value })}
                  placeholder="Introduction to Programming with Python"
                />
              </Field>
              <Field label={t('instructor.editor.subtitle')} hint={t('instructor.editor.subtitleHint')}>
                <Input value={form.subtitle ?? ''} onChange={(event) => setForm({ ...form, subtitle: event.target.value })} />
              </Field>
              <Field
                label={t('instructor.editor.description')}
                hint={t('instructor.editor.descriptionCounter', { count: descriptionLength, noun: arNoun(descriptionLength, 'char') })}
                error={descriptionLength > 0 && descriptionLength < 50 ? t('instructor.editor.descriptionShort') : undefined}
              >
                <Textarea
                  rows={6}
                  value={form.description ?? ''}
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                  placeholder={t('instructor.editor.descriptionPlaceholder')}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t('instructor.editor.category')}>
                  <Select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
                    <option value="">{t('instructor.editor.chooseCategory')}</option>
                    {(categories.data ?? []).map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('instructor.editor.level')}>
                  <Select
                    value={form.level ?? 'beginner'}
                    onChange={(event) => setForm({ ...form, level: event.target.value as CourseLevel })}
                  >
                    {LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {t(`level.${level}` as 'level.beginner')}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('instructor.editor.language')}>
                  <Select value={form.language ?? 'ar'} onChange={(event) => setForm({ ...form, language: event.target.value })}>
                    {LANGUAGES.map((code) => (
                      <option key={code} value={code}>
                        {code === 'ar' ? 'العربية' : 'English'}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          </section>

          <section className="card p-4">
            <h2 className="mb-3 text-[14px] font-semibold">{t('instructor.editor.pricing')}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('instructor.editor.price')} hint={t('instructor.editor.priceHint')}>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  dir="ltr"
                  value={form.price ?? 0}
                  onChange={(event) => setForm({ ...form, price: Number(event.target.value) })}
                />
              </Field>
              <Field
                label={t('instructor.editor.compareAt')}
                hint={t('instructor.editor.compareAtHint')}
                error={priceValid ? undefined : t('instructor.editor.compareAtError')}
              >
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  dir="ltr"
                  value={form.compareAtPrice ?? ''}
                  onChange={(event) =>
                    setForm({ ...form, compareAtPrice: event.target.value === '' ? null : Number(event.target.value) })
                  }
                />
              </Field>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-card border border-surface-line bg-surface/60 px-3.5 py-3">
              <div>
                <p className="text-[11px] text-ink-mute">{t('instructor.editor.pricePreview')}</p>
                <p className="mt-0.5 flex items-baseline gap-2">
                  <span className="num text-[20px] font-bold text-ink" dir="ltr">
                    {(form.price ?? 0) === 0 ? t('common.free') : money(form.price ?? 0, 'EGP')}
                  </span>
                  {priceValid && form.compareAtPrice ? (
                    <span className="num text-[12.5px] text-ink-faint line-through" dir="ltr">
                      {money(form.compareAtPrice, 'EGP')}
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] text-ink-soft">{t('instructor.editor.inSubscription')}</span>
                <Switch
                  checked={!!form.includedInSubscription}
                  onChange={(next) => setForm({ ...form, includedInSubscription: next })}
                  label={t('instructor.editor.inSubscription')}
                />
              </div>
            </div>
          </section>

          <section className="card p-4">
            <h2 className="mb-1 text-[14px] font-semibold">{t('instructor.editor.outcomes')}</h2>
            <p className="mb-3 text-[11.5px] text-ink-mute">{t('instructor.editor.outcomesHint')}</p>
            <div className="space-y-2">
              {(form.outcomes ?? []).map((outcome, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Check size={14} className="shrink-0 text-success" />
                  <Input
                    value={outcome}
                    onChange={(event) => {
                      const next = [...(form.outcomes ?? [])];
                      next[index] = event.target.value;
                      setForm({ ...form, outcomes: next });
                    }}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setForm({ ...form, outcomes: (form.outcomes ?? []).filter((_, i) => i !== index) })}
                    aria-label={t('instructor.editor.removeOutcome')}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Input
                value={outcomeDraft}
                onChange={(event) => setOutcomeDraft(event.target.value)}
                placeholder={t('instructor.editor.outcomePlaceholder')}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={outcomeDraft.trim().length < 3 || (form.outcomes ?? []).length >= 20}
                onClick={() => {
                  setForm({ ...form, outcomes: [...(form.outcomes ?? []), outcomeDraft.trim()] });
                  setOutcomeDraft('');
                }}
              >
                <Plus size={14} /> {t('instructor.editor.addOutcome')}
              </Button>
            </div>
          </section>
        </div>

        <div className="space-y-4">
          <section className="card p-4">
            <h2 className="mb-3 flex items-center gap-1.5 text-[14px] font-semibold">
              <ImageIcon size={15} /> {t('instructor.editor.thumbnail')}
            </h2>
            {form.thumbnail ? (
              <CourseCover
                course={{ id: id, title: form.title || t('instructor.editor.courseTitle'), thumbnail: form.thumbnail, category: null }}
                className="w-full"
                rounded="rounded-xl"
              />
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-surface-line bg-surface text-ink-faint">
                <ImageIcon size={22} />
                <span className="text-[11px]">{t('instructor.editor.noCover')}</span>
              </div>
            )}
            <div className="mt-2.5">
              <Input
                dir="ltr"
                value={form.thumbnail ?? ''}
                onChange={(event) => setForm({ ...form, thumbnail: event.target.value || null })}
                placeholder="https://…"
              />
              <p className="mt-1.5 text-[11px] text-ink-mute">{t('instructor.editor.thumbnailHint')}</p>
            </div>
          </section>

          <PromoVideoCard
            lessons={videoLessons}
            selected={form.promoLessonId ?? null}
            onChange={(id) => setForm({ ...form, promoLessonId: id })}
          />

          {!creating ? (
            <section className="card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold">
                <ListChecks size={15} /> {t('instructor.checklist.title')}
              </h2>
              {checklist.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : (
                <ul className="space-y-1.5">
                  {(checklist.data?.items ?? []).map((item) => (
                    <li key={item.key} className="flex items-start gap-1.5 text-[11.5px]">
                      <span className={item.ok ? 'text-success' : 'text-danger'}>{item.ok ? '✓' : '✕'}</span>
                      <span className={item.ok ? 'text-ink-soft' : 'text-danger'}>{item.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-card border border-surface-line bg-white px-4 py-3">
        <p className="text-[11.5px] text-ink-mute">{ready ? t('instructor.editor.ready') : t('instructor.editor.notReady')}</p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" loading={save.isPending} disabled={!canSave || locked} onClick={() => save.mutate(false)}>
            {t('instructor.editor.saveDraft')}
          </Button>
          <Button size="sm" loading={save.isPending} disabled={!canSave || !ready || locked} onClick={() => save.mutate(true)}>
            <Send size={14} /> {t('instructor.courses.submitForReview')}
          </Button>
        </div>
      </div>
    </div>
  );
}
