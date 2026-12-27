import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Receipt, RefreshCw, ShoppingBag } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { commerce, downloadFile, type Order } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton, Table, Td, Th, Tabs, useToast } from '../components/ui';
import { formatDate, formatDateTime, money } from '../lib/format';
import { RefundCard } from './RefundRequest';

/** The order's own number, with the old id tail only for orders placed before the series. */
export const orderNumber = (order: { orderNumber?: string | null; id: string }) =>
  order.orderNumber ?? order.id.slice(0, 8).toUpperCase();

const STATUS_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  paid: 'success',
  pending: 'warning',
  failed: 'danger',
  cancelled: 'neutral',
  // Money went back: that is not the same thing as an order that never was.
  refunded: 'warning',
};

function StatusChip({ status }: { status: string }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{t(`orders.status.${status}` as 'orders.status.paid')}</Badge>;
}

export function OrdersPage() {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<string>('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const orders = useQuery({
    queryKey: ['orders', status],
    queryFn: () => commerce.orders({ limit: 20, status: status || undefined }),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => commerce.cancelOrder(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast(t('orders.cancel'), 'success');
    },
  });

  return (
    <div className="animate-fade-up">
      <h1 className="text-[20px] sm:text-[24px]">{t('orders.title')}</h1>

      <div className="mt-3">
        <Tabs
          value={status}
          onChange={setStatus}
          items={[
            { value: '', label: t('common.all') },
            ...(['pending', 'paid', 'failed', 'cancelled', 'refunded'] as const).map((value) => ({
              value,
              label: t(`orders.status.${value}` as 'orders.status.paid'),
            })),
          ]}
        />
      </div>

      <div className="mt-4 space-y-3">
        {orders.isLoading ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-24 w-full" />)
        ) : orders.isError ? (
          <ErrorState message={t('common.error')} onRetry={() => orders.refetch()} retryLabel={t('common.retry')} />
        ) : orders.data?.data.length ? (
          orders.data.data.map((order: Order) => (
            <div key={order.id} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="num text-[13.5px] font-semibold text-ink">{t('orders.number', { id: orderNumber(order) })}</p>
                  <p className="text-[11.5px] text-ink-mute">{formatDateTime(order.createdAt, locale)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusChip status={order.status} />
                  <span dir="ltr" className="num text-[14px] font-bold text-ink">{money(order.total, order.currency)}</span>
                </div>
              </div>

              <p className="mt-2 text-[12.5px] text-ink-soft">
                {order.items.map((item) => item.courseTitle).join(' · ')}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link to={`/orders/${order.id}`}>
                  <Button variant="secondary" size="sm">
                    {t('orders.details')}
                  </Button>
                </Link>
                {order.status === 'pending' ? (
                  <>
                    <Button size="sm" onClick={() => navigate(`/checkout/result?orderId=${order.id}`)}>
                      {t('orders.complete')}
                    </Button>
                    <Button variant="ghost" size="sm" loading={cancel.isPending} onClick={() => cancel.mutate(order.id)}>
                      {t('orders.cancel')}
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          ))
        ) : (
          <EmptyState
            icon={<ShoppingBag />}
            title={t('orders.empty')}
            body={t('orders.emptyHint')}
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

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);

  const order = useQuery({ queryKey: ['order', id], queryFn: () => commerce.order(id), enabled: !!id });

  const download = async () => {
    setDownloading(true);
    try {
      await downloadFile(
        `/orders/${id}/receipt?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`,
        `receipt-${order.data?.receiptNumber ?? id.slice(0, 8)}.pdf`,
      );
    } catch {
      toast(t('error.generic'), 'danger');
    } finally {
      setDownloading(false);
    }
  };

  if (order.isLoading) return <Skeleton className="h-64 w-full" />;
  if (order.isError || !order.data) return <ErrorState message={t('orders.notFound')} />;

  const data = order.data;

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/orders" className="text-[12px] font-medium text-brand hover:underline">
            ← {t('orders.title')}
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-[20px] sm:text-[24px]">
            <Receipt size={20} className="text-brand" />
            {t('orders.number', { id: orderNumber(data) })}
          </h1>
          <p className="text-[12.5px] text-ink-mute">{formatDateTime(data.createdAt, locale)}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusChip status={data.status} />
          <Button variant="secondary" size="sm" loading={downloading} onClick={() => void download()}>
            <Download size={14} /> {t('orders.downloadReceipt')}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="card overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>{t('checkout.summary')}</Th>
                <Th className="text-end">{t('orders.priceColumn')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <Td>
                    <span className="font-medium text-ink">{item.courseTitle}</span>
                    {item.discount > 0 ? (
                      <span className="num ms-2 text-[11.5px] text-success">−{money(item.discount, data.currency)}</span>
                    ) : null}
                  </Td>
                  <Td dir="ltr" className="num text-end">{money(item.finalPrice, data.currency)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>

          <dl className="space-y-2 border-t border-surface-line px-4 py-3 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-ink-mute">{t('checkout.subtotal')}</dt>
              <dd dir="ltr" className="num">{money(data.subtotal, data.currency)}</dd>
            </div>
            {data.discount > 0 ? (
              <div className="flex justify-between">
                <dt className="text-ink-mute">{t('checkout.discount')}</dt>
                <dd dir="ltr" className="num text-success">−{money(data.discount, data.currency)}</dd>
              </div>
            ) : null}
            {data.couponCode ? (
              <div className="flex justify-between">
                <dt className="text-ink-mute">{t('orders.coupon')}</dt>
                <dd className="font-medium text-ink" dir="ltr">
                  {data.couponCode}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-surface-line pt-2 text-[15px] font-bold text-ink">
              <dt>{t('checkout.total')}</dt>
              <dd dir="ltr" className="num">{money(data.total, data.currency)}</dd>
            </div>
          </dl>
        </div>

        <div className="space-y-4">
          <div className="card p-4 text-[12.5px]">
            <div className="flex justify-between py-1">
              <span className="text-ink-mute">{t('orders.method')}</span>
              <span className="font-medium text-ink">
                {(() => {
                  const key = `checkout.provider.${data.provider}.label`;
                  const label = t(key as 'checkout.provider.fake.label');
                  return label === key ? data.provider : label;
                })()}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-ink-mute">{t('orders.createdAt')}</span>
              <span className="text-ink">{formatDate(data.createdAt, locale)}</span>
            </div>
            {data.paidAt ? (
              <div className="flex justify-between py-1">
                <span className="text-ink-mute">{t('orders.paidAt')}</span>
                <span className="text-ink">{formatDate(data.paidAt, locale)}</span>
              </div>
            ) : null}
          </div>

          {data.isGift ? (
            <div className="card flex items-center gap-2 p-4 text-[12.5px] text-ink-soft">
              <RefreshCw size={14} className="text-brand" /> {t('orders.giftNoEmail')}
            </div>
          ) : null}

          {data.status === 'paid' || data.refund?.request ? <RefundCard order={data} /> : null}
        </div>
      </div>
    </div>
  );
}
