import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Gift, Lock, ShieldCheck, Tag, Trash2, Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api, commerce, type Cart, type Quote } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Skeleton, Switch, cx, useToast } from '../components/ui';
import { CourseCover } from '../components/CourseCard';
import { money } from '../lib/format';

const providerMeta: Record<string, { label: string; icon: typeof CreditCard; note: string }> = {
  paymob: { label: 'Paymob', icon: Wallet, note: 'checkout.provider.paymob.note' },
  stripe: { label: 'Stripe', icon: CreditCard, note: 'checkout.provider.stripe.note' },
  fake: { label: 'checkout.provider.fake.label', icon: ShieldCheck, note: 'checkout.provider.fake.note' },
};

export function CheckoutPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const cart = useQuery({ queryKey: ['cart'], queryFn: commerce.cart, enabled: !!user });
  const providers = useQuery({ queryKey: ['providers'], queryFn: commerce.providers });

  const [coupon, setCoupon] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [provider, setProvider] = useState<string>('');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [gift, setGift] = useState(false);
  const [giftForm, setGiftForm] = useState({ recipientEmail: '', recipientName: '', message: '' });
  const [busy, setBusy] = useState(false);

  const data: Cart | undefined = cart.data;
  const activeQuote = quote ?? data?.quote ?? null;
  const activeProvider = provider || providers.data?.default || 'fake';
  const singleCourse = data?.items.length === 1 && data.items[0].kind === 'course';

  const totals = useMemo(() => {
    if (!activeQuote) return null;
    return { currency: activeQuote.currency, subtotal: activeQuote.subtotal, discount: activeQuote.discount, total: activeQuote.total };
  }, [activeQuote]);

  const applyCoupon = async () => {
    if (!data) return;
    setCouponError(null);
    try {
      const next = await api.post<Quote>('/orders/quote', {
        courseIds: data.checkout.courseIds.length ? data.checkout.courseIds : undefined,
        bundleIds: data.checkout.bundleIds.length ? data.checkout.bundleIds : undefined,
        couponCode: coupon.trim().toUpperCase(),
      });
      setQuote(next);
      toast(t('checkout.coupon.applied', { code: coupon.trim().toUpperCase() }), 'success');
    } catch (error) {
      setCouponError(error instanceof ApiError ? error.message : t('error.generic'));
    }
  };

  const removeItem = useMutation({
    mutationFn: (id: string) => commerce.removeFromCart(id),
    onSuccess: () => {
      setQuote(null);
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  const pay = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const { order, checkoutUrl } = await commerce.checkout({
        courseIds: data.checkout.courseIds,
        bundleIds: data.checkout.bundleIds.length ? data.checkout.bundleIds : undefined,
        couponCode: activeQuote?.coupon?.code,
        provider: activeProvider,
        phone: phone.trim() || undefined,
        ...(gift && singleCourse
          ? {
              gift: {
                recipientEmail: giftForm.recipientEmail.trim(),
                recipientName: giftForm.recipientName.trim() || undefined,
                message: giftForm.message.trim() || undefined,
              },
            }
          : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ['cart'] });

      if (activeProvider === 'fake') {
        // Development provider: its "hosted page" is a local endpoint, so complete it in place.
        await fetch(checkoutUrl).catch(() => undefined);
        navigate(`/checkout/result?orderId=${order.id}`, { replace: true });
      } else if (checkoutUrl) {
        window.location.href = checkoutUrl;
      } else {
        navigate(`/checkout/result?orderId=${order.id}`, { replace: true });
      }
    } catch (error) {
      toast(error instanceof ApiError ? error.message : t('error.generic'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (cart.isLoading) return <Skeleton className="h-72 w-full" />;
  if (cart.isError) return <ErrorState message={t('common.error')} onRetry={() => cart.refetch()} retryLabel={t('common.retry')} />;

  if (!data || data.count === 0) {
    return (
      <div className="animate-fade-up">
        <h1 className="text-[20px]">{t('checkout.title')}</h1>
        <div className="mt-4">
          <EmptyState
            icon={<CreditCard />}
            title={t('checkout.empty.title')}
            body={t('checkout.empty.body')}
            action={
              <Link to="/search">
                <Button size="sm">{t('checkout.browse')}</Button>
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="animate-fade-up">
      <h1 className="text-[20px] sm:text-[24px]">{t('checkout.title')}</h1>

      <div className="mt-4 grid gap-5 pb-40 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:pb-0">
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
          {singleCourse ? (
            <div className="card p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Gift size={16} className="text-brand" />
                  <span className="text-[13.5px] font-semibold text-ink">{t('checkout.gift')}</span>
                </div>
                <Switch checked={gift} onChange={setGift} label={t('checkout.gift')} />
              </div>
              {gift ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label={t('checkout.gift.email')}>
                    <Input
                      type="email"
                      dir="ltr"
                      value={giftForm.recipientEmail}
                      onChange={(event) => setGiftForm((prev) => ({ ...prev, recipientEmail: event.target.value }))}
                      placeholder="friend@example.com"
                    />
                  </Field>
                  <Field label={t('checkout.gift.name')} optional={t('common.optional')}>
                    <Input
                      value={giftForm.recipientName}
                      onChange={(event) => setGiftForm((prev) => ({ ...prev, recipientName: event.target.value }))}
                    />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label={t('checkout.gift.message')} optional={t('common.optional')}>
                      <Input
                        value={giftForm.message}
                        onChange={(event) => setGiftForm((prev) => ({ ...prev, message: event.target.value }))}
                      />
                    </Field>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="card divide-y divide-surface-line">
            <div className="flex items-center justify-between px-4 py-3">
              <h2 className="text-[14px] font-semibold">{t('checkout.summary')}</h2>
              <span className="num text-[12px] text-ink-mute">{data.count}</span>
            </div>
            {data.items.map((item) => (
              <div key={item.id} className="flex items-center gap-3 px-4 py-3">
                {item.course ? (
                  <CourseCover
                    course={{ title: item.course.title, thumbnail: item.course.thumbnail, category: { name: '' }, id: item.course.id }}
                    className="w-[76px] shrink-0"
                  />
                ) : (
                  <div className="flex h-11 w-[76px] items-center justify-center rounded-lg bg-surface text-ink-faint">
                    <Gift size={18} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink" dir="auto">{item.course?.title ?? item.bundle?.title}</p>
                  <p dir="ltr" className="num text-[12px] text-ink-mute">{money(item.course?.price ?? item.bundle?.price ?? 0, item.course?.currency ?? 'EGP')}</p>
                  {!item.available && item.problem ? <p className="text-[11.5px] text-danger">{item.problem}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={() => removeItem.mutate(item.id)}
                  className="rounded-lg p-2 text-ink-faint transition hover:bg-danger-soft hover:text-danger"
                  aria-label="remove"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>

        </div>

        <aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-20">
          <div className="card p-4">
            <div className="flex gap-2">
              <Input
                value={coupon}
                onChange={(event) => setCoupon(event.target.value)}
                placeholder={t('checkout.coupon')}
                dir="ltr"
                className="uppercase"
              />
              <Button variant="secondary" onClick={() => void applyCoupon()} disabled={!coupon.trim()}>
                <Tag size={14} /> {t('common.apply')}
              </Button>
            </div>
            {couponError ? <p className="mt-1.5 text-[11.5px] text-danger">{couponError}</p> : null}
            {activeQuote?.coupon ? (
              <Badge tone="success" className="mt-2">
                {t('checkout.coupon.applied', { code: activeQuote.coupon.code })}
              </Badge>
            ) : null}

            <dl className="mt-4 space-y-2 border-t border-surface-line pt-3 text-[13px]">
              <div className="flex items-center justify-between">
                <dt className="text-ink-mute">{t('checkout.subtotal')}</dt>
                <dd dir="ltr" className="num font-medium text-ink">{money(totals?.subtotal ?? 0, totals?.currency)}</dd>
              </div>
              {totals && totals.discount > 0 ? (
                <div className="flex items-center justify-between">
                  <dt className="text-ink-mute">{t('checkout.discount')}</dt>
                  <dd dir="ltr" className="num font-medium text-success">−{money(totals.discount, totals.currency)}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-surface-line pt-2">
                <dt className="font-semibold text-ink">{t('checkout.total')}</dt>
                <dd dir="ltr" className="num text-[17px] font-bold text-ink">{money(totals?.total ?? 0, totals?.currency)}</dd>
              </div>
            </dl>

            <div className="mt-4 hidden lg:block">
              <Button
                size="lg"
                fullWidth
                loading={busy}
                onClick={() => void pay()}
                disabled={gift && singleCourse && !giftForm.recipientEmail.trim()}
              >
                {t('checkout.payShort')}
              </Button>
            </div>
            <p className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-faint">
              <Lock size={12} className="mt-0.5 shrink-0" /> {t('checkout.secure')}
            </p>
          </div>
        </aside>
        <div className="space-y-4 lg:col-start-1 lg:row-start-2">
          <div className="card p-4">
            <h2 className="text-[14px] font-semibold">{t('checkout.payment')}</h2>
            <div className="mt-3 space-y-2">
              {(providers.data?.providers ?? ['fake']).map((code) => {
                const meta = providerMeta[code] ?? { label: code, icon: CreditCard, note: '' };
                const active = activeProvider === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setProvider(code)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-start transition',
                      active ? 'border-brand bg-brand-soft/60' : 'border-surface-line bg-white hover:border-brand/40',
                    )}
                  >
                    <span className={cx('flex h-9 w-9 items-center justify-center rounded-lg', active ? 'bg-brand text-white' : 'bg-surface text-ink-mute')}>
                      <meta.icon size={16} />
                    </span>
                    <span className="flex-1">
                      <span className="block text-[13px] font-semibold text-ink">
                        {meta.label.includes('.') ? t(meta.label as 'checkout.provider.fake.label') : meta.label}
                      </span>
                      <span className="block text-[11.5px] text-ink-mute">
                        {meta.note.includes('.') ? t(meta.note as 'checkout.provider.fake.note') : meta.note}
                      </span>
                    </span>
                    <span className={cx('h-4 w-4 rounded-full border-2', active ? 'border-brand bg-brand' : 'border-surface-line')} />
                  </button>
                );
              })}
            </div>

            <div className="mt-4">
              <Field label={t('checkout.phone')} hint={t(`checkout.phoneHint.${activeProvider}` as 'checkout.phoneHint.fake')}>
                <Input type="tel" dir="ltr" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+20 100 123 4567" />
              </Field>
            </div>
          </div>
        </div>

      </div>
    </div>

      <div className="fixed inset-x-0 bottom-14 z-50 border-t border-surface-line bg-white px-4 py-3 shadow-[0_-6px_16px_rgba(15,23,42,0.08)] lg:hidden">
        <div className="mx-auto flex max-w-[560px] items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-ink-mute">{t('checkout.total')}</p>
            <p dir="ltr" className="num text-[15px] font-bold text-ink">
              {money(totals?.total ?? 0, totals?.currency)}
            </p>
          </div>
          <Button
            size="lg"
            loading={busy}
            onClick={() => void pay()}
            disabled={gift && singleCourse && !giftForm.recipientEmail.trim()}
          >
            {t('checkout.payShort')}
          </Button>
        </div>
      </div>
    </>
  );
}
