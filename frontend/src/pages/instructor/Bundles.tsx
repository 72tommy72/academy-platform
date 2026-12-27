import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Layers, Plus, Tag, Trash2, TriangleAlert, X } from 'lucide-react';
import { bundles as bundlesApi, catalog, coupons as couponsApi, type Bundle, type CouponType } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  MixedValue,
  Modal,
  Select,
  Skeleton,
  Switch,
  Table,
  Td,
  Th,
  cx,
  useToast,
} from '../../components/ui';
import { formatDate, money, num } from '../../lib/format';

export function BundlesPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);

  const courses = useQuery({ queryKey: ['courses', 'mine', 'all'], queryFn: () => catalog.mine({ limit: 50 }) });
  const list = useQuery({ queryKey: ['bundles', 'mine'], queryFn: () => bundlesApi.mine() });
  const couponList = useQuery({ queryKey: ['coupons'], queryFn: () => couponsApi.list() });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['bundles'] });
    void queryClient.invalidateQueries({ queryKey: ['coupons'] });
  };

  const toggleBundle = useMutation({
    mutationFn: ({ id, isPublished }: { id: string; isPublished: boolean }) => bundlesApi.update(id, { isPublished }),
    onSuccess: refresh,
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const removeBundle = useMutation({
    mutationFn: (id: string) => bundlesApi.remove(id),
    onSuccess: refresh,
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const toggleCoupon = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => couponsApi.update(id, { isActive }),
    onSuccess: refresh,
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const removeCoupon = useMutation({
    mutationFn: (id: string) => couponsApi.remove(id),
    onSuccess: refresh,
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const bundleRows = list.data?.data ?? [];
  const couponRows = couponList.data?.data ?? [];

  return (
    <div className="animate-fade-up mx-auto max-w-[1440px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold sm:text-[22px]">{t('instructor.bundles.title')}</h1>
          <p className="text-[12px] text-ink-mute">{t('instructor.bundles.subtitle')}</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus size={15} /> {t('instructor.bundles.new')}
        </Button>
      </div>

      <div className="mt-4 grid gap-3 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <Layers size={15} /> {t('instructor.bundles.list')}
            </h2>
            <span className="num text-[11.5px] text-ink-faint">
              {bundleRows.length} {t('instructor.bundles.countBundles')}
            </span>
          </div>
          {list.isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          ) : list.isError ? (
            <div className="p-4">
              <ErrorState message={t('common.error')} onRetry={() => list.refetch()} retryLabel={t('common.retry')} />
            </div>
          ) : bundleRows.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={<Layers size={22} />} title={t('instructor.bundles.empty')} body={t('instructor.bundles.emptyHint')} />
            </div>
          ) : (
            <ul className="divide-y divide-surface-line">
              {bundleRows.map((bundle: Bundle) => (
                <li key={bundle.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-ink"><MixedValue text={bundle.title} /></p>
                      <p className="num text-[11.5px] text-ink-mute">
                        {num(bundle.courses.length)} {t('common.courses')} · {money(bundle.price, bundle.currency)}
                        <span className="ms-1.5 text-ink-faint line-through">{num(bundle.listPrice)}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={bundle.savingsPercent > 0 ? 'success' : 'neutral'}>
                        <span dir="ltr">{`-${num(bundle.savingsPercent)}%`}</span>
                      </Badge>
                      <Switch
                        checked={!!bundle.isPublished}
                        onChange={(next) => toggleBundle.mutate({ id: bundle.id, isPublished: next })}
                        label={t('instructor.bundles.published')}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('instructor.bundles.delete')}
                        loading={removeBundle.isPending && removeBundle.variables === bundle.id}
                        onClick={() => removeBundle.mutate(bundle.id)}
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  </div>
                  {bundle.available === false ? (
                    <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warning/8 px-2.5 py-1.5 text-[11px] text-warning">
                      <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                      {t('instructor.bundles.offSale')}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {bundle.courses.slice(0, 4).map((course) => (
                      <span key={course.id} className="max-w-[180px] truncate rounded-md bg-surface px-1.5 py-0.5 text-[10.5px] text-ink-soft">
                        {course.title}
                      </span>
                    ))}
                    {bundle.courses.length > 4 ? (
                      <span className="num rounded-md bg-surface px-1.5 py-0.5 text-[10.5px] text-ink-faint">
                        +{bundle.courses.length - 4}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <Tag size={15} /> {t('instructor.bundles.coupons')}
            </h2>
            <span className="num text-[11.5px] text-ink-faint">
              {couponRows.length} {t('instructor.bundles.countCoupons')}
            </span>
          </div>
          {couponList.isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : couponRows.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={<Tag size={22} />} title={t('instructor.bundles.noCoupons')} body={t('instructor.bundles.noCouponsHint')} />
            </div>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t('instructor.bundles.code')}</Th>
                  <Th className="w-[90px]">{t('instructor.bundles.value')}</Th>
                  <Th>{t('instructor.bundles.scope')}</Th>
                  <Th className="w-[90px]">{t('instructor.bundles.uses')}</Th>
                  <Th className="w-[110px]">{t('instructor.bundles.expires')}</Th>
                  <Th className="w-[70px]">{t('instructor.bundles.active')}</Th>
                </tr>
              </thead>
              <tbody>
                {couponRows.map((coupon) => (
                  <tr key={coupon.id}>
                    <Td>
                      <span className="num rounded-md bg-surface px-1.5 py-0.5 text-[11.5px] font-semibold tracking-wide text-ink" dir="ltr">
                        {coupon.code}
                      </span>
                    </Td>
                    <Td>
                      <span className="num text-[12px]">
                        {coupon.type === 'percentage' ? `${coupon.value}%` : money(coupon.value, coupon.currency ?? 'EGP')}
                      </span>
                    </Td>
                    <Td>
                      <span className="block max-w-[140px] truncate text-[11.5px] text-ink-soft">
                        {coupon.course?.title ?? t('instructor.bundles.allCourses')}
                      </span>
                    </Td>
                    <Td>
                      <span dir="ltr" className="num inline-block text-[11.5px] text-ink-soft">
                        {coupon.maxRedemptions
                          ? `${num(coupon.redemptionsCount)} / ${num(coupon.maxRedemptions)}`
                          : num(coupon.redemptionsCount)}
                      </span>
                    </Td>
                    <Td>
                      <span className="num text-[11px] text-ink-soft">{coupon.expiresAt ? formatDate(coupon.expiresAt, locale) : t('instructor.bundles.never')}</span>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-1">
                        <Switch
                          checked={coupon.isActive}
                          onChange={(next) => toggleCoupon.mutate({ id: coupon.id, isActive: next })}
                          label={t('instructor.bundles.active')}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('instructor.bundles.delete')}
                          loading={removeCoupon.isPending && removeCoupon.variables === coupon.id}
                          onClick={() => removeCoupon.mutate(coupon.id)}
                        >
                          <X size={13} />
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <div className="border-t border-surface-line px-4 py-2.5">
            <NewCouponForm courses={courses.data?.data ?? []} onSaved={refresh} />
          </div>
        </section>
      </div>

      <NewBundleDrawer
        open={creating}
        courses={courses.data?.data ?? []}
        onClose={() => setCreating(false)}
        onSaved={() => {
          refresh();
          setCreating(false);
        }}
      />
    </div>
  );
}

function NewBundleDrawer({
  open,
  courses,
  onClose,
  onSaved,
}: {
  open: boolean;
  courses: { id: string; title: string; price: number; currency?: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  const total = useMemo(
    () => courses.filter((course) => picked.includes(course.id)).reduce((sum, course) => sum + course.price, 0),
    [courses, picked],
  );
  const priceNumber = Number(price) || 0;
  const savings = Math.max(total - priceNumber, 0);
  const savingsPercent = total ? Math.round((savings / total) * 100) : 0;
  const currency = courses.find((course) => picked.includes(course.id))?.currency ?? 'EGP';
  const valid = title.trim().length >= 3 && picked.length >= 2 && priceNumber > 0 && priceNumber < total;

  const save = useMutation({
    mutationFn: () => bundlesApi.create({ title: title.trim(), description: description.trim() || undefined, price: priceNumber, courseIds: picked }),
    onSuccess: () => {
      toast(t('instructor.bundles.created'), 'success');
      setTitle('');
      setDescription('');
      setPrice('');
      setPicked([]);
      onSaved();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('instructor.bundles.newTitle')}
      footer={
        <div className="flex items-center justify-between gap-2">
          <p className="num text-[11.5px] text-ink-mute">
            {picked.length} {t('common.courses')} · {money(total, currency)}
            {savings > 0 ? ` → ${money(priceNumber, currency)} (-${savingsPercent}%)` : ''}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
              {t('instructor.bundles.create')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label={t('instructor.bundles.bundleTitle')}>
          <Input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label={t('instructor.bundles.description')}>
          <Input value={description} maxLength={200} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        <Field
          label={t('instructor.bundles.price')}
          hint={total ? t('instructor.bundles.priceHint', { total: money(total, currency) }) : t('instructor.bundles.pickFirst')}
          error={priceNumber >= total && total > 0 ? t('instructor.bundles.priceTooHigh') : undefined}
        >
          <Input className="num w-[160px]" inputMode="decimal" dir="ltr" value={price} onChange={(event) => setPrice(event.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <div>
          <p className="label mb-1.5">{t('instructor.bundles.pickCourses')}</p>
          <div className="max-h-[220px] space-y-1 overflow-y-auto rounded-xl border border-surface-line p-1.5">
            {courses.length === 0 ? (
              <p className="p-2 text-[12px] text-ink-mute">{t('instructor.bundles.noCourses')}</p>
            ) : (
              courses.map((course) => {
                const on = picked.includes(course.id);
                return (
                  <button
                    key={course.id}
                    type="button"
                    onClick={() => setPicked((current) => (on ? current.filter((id) => id !== course.id) : [...current, course.id]))}
                    className={cx(
                      'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start transition',
                      on ? 'bg-brand/8' : 'hover:bg-surface',
                    )}
                  >
                    <span
                      className={cx(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        on ? 'border-brand bg-brand text-white' : 'border-surface-line',
                      )}
                    >
                      {on ? <Check size={10} /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink"><MixedValue text={course.title} /></span>
                    <span className="num shrink-0 text-[11px] text-ink-faint">{money(course.price, course.currency ?? 'EGP')}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function NewCouponForm({ courses, onSaved }: { courses: { id: string; title: string }[]; onSaved: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [type, setType] = useState<CouponType>('percentage');
  const [value, setValue] = useState('');
  const [courseId, setCourseId] = useState('');
  const [max, setMax] = useState('');

  const save = useMutation({
    mutationFn: () =>
      couponsApi.create({
        code: code.trim().toUpperCase(),
        type,
        value: Number(value),
        ...(courseId ? { courseId } : {}),
        ...(max.trim() ? { maxRedemptions: Number(max) } : {}),
        ...(type === 'fixed' ? { currency: 'EGP' } : {}),
      }),
    onSuccess: () => {
      toast(t('instructor.bundles.couponCreated'), 'success');
      setCode('');
      setValue('');
      setMax('');
      setOpen(false);
      onSaved();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Plus size={14} /> {t('instructor.bundles.newCoupon')}
      </Button>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t('instructor.bundles.code')}>
          <Input className="num" dir="ltr" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="RAMADAN25" />
        </Field>
        <Field label={t('instructor.bundles.type')}>
          <Select value={type} onChange={(event) => setType(event.target.value as CouponType)}>
            <option value="percentage">{t('instructor.bundles.percent')}</option>
            <option value="fixed">{t('instructor.bundles.fixed')}</option>
          </Select>
        </Field>
        <Field label={t('instructor.bundles.value')}>
          <Input className="num" dir="ltr" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <Field label={t('instructor.bundles.maxUses')}>
          <Input className="num" dir="ltr" inputMode="numeric" value={max} onChange={(event) => setMax(event.target.value.replace(/[^\d]/g, ''))} />
        </Field>
      </div>
      <Field label={t('instructor.bundles.scope')}>
        <Select value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">{t('instructor.bundles.allCourses')}</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex items-center gap-2">
        <Button size="sm" loading={save.isPending} disabled={code.trim().length < 3 || !Number(value)} onClick={() => save.mutate()}>
          {t('instructor.bundles.create')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
