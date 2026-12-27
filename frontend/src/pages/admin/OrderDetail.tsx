import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Copy, Download, Receipt, TriangleAlert } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { account, administration, downloadFile, type Order } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,
  MixedValue,
  Modal,
  Skeleton,
  Textarea,
  useToast,
} from '../../components/ui';
import { formatDateTime, money } from '../../lib/format';

function statusTone(status: Order['status']) {
  if (status === 'paid') return 'success' as const;
  if (status === 'pending') return 'warning' as const;
  if (status === 'refunded') return 'brand' as const;
  return 'danger' as const;
}

export function AdminOrderDetailPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [refundOpen, setRefundOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [manual, setManual] = useState(false);

  const order = useQuery({
    queryKey: ['admin', 'order', id],
    queryFn: () => administration.order(id),
    enabled: !!id,
  });

  const buyer = useQuery({
    queryKey: ['admin', 'user', order.data?.userId],
    queryFn: () => administration.user(order.data!.userId),
    enabled: !!order.data?.userId,
  });

  const teacherIds = useMemo(
    () => [...new Set((order.data?.items ?? []).map((item) => item.teacherId).filter(Boolean))] as string[],
    [order.data],
  );

  const teachers = useQuery({
    queryKey: ['admin', 'order-teachers', teacherIds.join(',')],
    queryFn: async () => {
      const rows = await Promise.all(teacherIds.map((teacherId) => account.instructor(teacherId).catch(() => null)));
      return rows.filter(Boolean) as { id: string; userName: string }[];
    },
    enabled: teacherIds.length > 0,
  });

  const teacherName = (teacherId: string | null) =>
    (teachers.data ?? []).find((row) => row.id === teacherId)?.userName ?? '—';

  const resolve = useMutation({
    mutationFn: () => administration.resolveAttention(id, note.trim()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'order', id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      setNote('');
      toast(t('admin.order.resolved'), 'success');
    },
  });

  const refund = useMutation({
    mutationFn: () => administration.refundOrder(id, { reason: reason.trim(), manual }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'order', id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      setRefundOpen(false);
      setReason('');
      setManual(false);
      toast(t('admin.orders.refunded'), 'success');
    },
  });

  if (order.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (order.isError || !order.data) {
    return <ErrorState message={t('admin.order.notFound')} onRetry={() => order.refetch()} retryLabel={t('common.retry')} />;
  }

  const data = order.data;
  const timeline = [
    { label: t('admin.order.created'), at: data.createdAt },
    { label: t('admin.order.paid'), at: data.paidAt },
    { label: t('admin.order.flagged'), at: data.attentionAt },
    { label: t('admin.order.refunded'), at: data.refundedAt },
  ].filter((row) => !!row.at);

  return (
    <div className="mx-auto max-w-[1180px] space-y-4">
      <div>
        <button
          type="button"
          onClick={() => navigate('/admin/orders')}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
        >
          <ArrowRight size={13} /> {t('admin.order.back')}
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="num text-[22px] font-bold text-ink" dir="ltr">
            {data.orderNumber ? `#${data.orderNumber}` : `#${data.id.slice(0, 8)}`}
          </h1>
          <Badge tone={statusTone(data.status)}>{t(`admin.orders.state.${data.status}` as 'admin.orders.state.paid')}</Badge>
          <Badge tone="neutral">
            {data.provider === 'fake' ? t('admin.orders.provider.sandbox') : data.provider === 'paymob' ? 'Paymob' : data.provider === 'stripe' ? 'Stripe' : data.provider}
          </Badge>
          {data.isGift ? <Badge tone="brand">{t('admin.orders.gift')}</Badge> : null}
        </div>
        {data.providerTransactionId ? (
          <div className="mt-1 flex items-center gap-2 text-[12px] text-ink-soft">
            <span className="num" dir="ltr">
              {data.providerTransactionId}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(data.providerTransactionId ?? '');
                toast(t('admin.order.copied'), 'success');
              }}
              className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] text-brand hover:bg-brand-soft"
            >
              <Copy size={12} /> {t('admin.order.copyTx')}
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
        <section className="card p-4">
          <p className="text-[11px] font-semibold text-ink-faint">{t('admin.order.buyer')}</p>
          <div className="mt-2 flex items-center gap-2.5">
            <Avatar name={buyer.data?.userName ?? '—'} size={36} />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-ink">
                <MixedValue text={buyer.data?.userName ?? '—'} />
              </p>
              <p dir="ltr" className="truncate text-[11px] text-ink-faint">
                {buyer.data?.email ?? '—'}
              </p>
            </div>
          </div>
          <Link
            to={`/admin/users/${data.userId}`}
            className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-medium text-brand hover:underline"
          >
            {t('admin.order.openUser')} <ArrowRight size={12} className="rotate-180" />
          </Link>
          <dl className="mt-3 space-y-1 border-t border-surface-line pt-3 text-[11.5px]">
            {[
              [t('admin.orders.subtotal'), money(data.subtotal, data.currency)],
              [t('admin.orders.discount'), money(data.discount, data.currency)],
              [t('admin.orders.total'), money(data.total, data.currency)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-2">
                <dt className="text-ink-mute">{label}</dt>
                <dd className="num font-medium text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
          <div className="space-y-4">
            <section className="card p-4">
              <h2 className="text-[13px] font-bold text-ink">{t('admin.order.timeline')}</h2>
              <ol className="mt-3 space-y-2.5">
                {timeline.map((row) => (
                  <li key={row.label} className="flex items-start gap-2.5">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand" />
                    <div>
                      <p className="text-[12px] text-ink">{row.label}</p>
                      <p className="num text-[11px] text-ink-faint">{formatDateTime(row.at as string, locale)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="card space-y-2 p-4">
              <Button variant="secondary" fullWidth onClick={() => setRefundOpen(true)} disabled={data.status === 'refunded'}>
                <Receipt size={14} /> {t('admin.order.refundTitle')}
              </Button>
              <Button
                variant="ghost"
                fullWidth
                onClick={() =>
                  void downloadFile(
                    `/orders/${data.id}/receipt?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`,
                    `receipt-${data.receiptNumber ?? data.id.slice(0, 8)}.pdf`,
                  )
                }
              >
                <Download size={14} /> {t('admin.order.receipt')}
              </Button>
              <Link
                to={`/admin/audit?q=${data.id.slice(0, 8)}`}
                className="block rounded-xl border border-surface-line px-3 py-2 text-center text-[12px] font-medium text-brand hover:bg-brand-soft"
              >
                {t('admin.order.audit')}
              </Link>
            </section>
          </div>
        </div>

        <div className="space-y-4">
          <section className="card overflow-hidden">
            <div className="border-b border-surface-line px-4 py-3">
              <h2 className="text-[13px] font-bold text-ink">{t('admin.order.items')}</h2>
            </div>
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-ink-mute">
                  <th className="px-4 py-2 text-start font-medium">{t('admin.order.course')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('admin.order.instructor')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('admin.order.price')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('admin.order.discount')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('admin.order.commission')}</th>
                  <th className="px-4 py-2 text-start font-medium">{t('admin.order.final')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-line">
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 text-ink">
                      <MixedValue text={item.courseTitle} />
                    </td>
                    <td className="px-3 py-2.5 text-ink-soft">
                      <MixedValue text={teacherName(item.teacherId)} />
                    </td>
                    <td className="num px-3 py-2.5 text-ink-soft">{money(item.price, data.currency)}</td>
                    <td className="num px-3 py-2.5 text-ink-soft">
                      {item.discount ? `−${money(item.discount, data.currency)}` : '—'}
                    </td>
                    <td className="num px-3 py-2.5 text-ink-soft">
                      {item.affiliateCommission ? money(item.affiliateCommission, data.currency) : '—'}
                    </td>
                    <td className="num px-4 py-2.5 font-medium text-ink">{money(item.finalPrice, data.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {data.attentionReason ? (
            <section className="card border-warning/40 bg-warning-soft/40 p-4">
              <div className="flex items-start gap-2">
                <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warning" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[13px] font-bold text-ink">{t('admin.order.attention')}</h2>
                  <p className="mt-1 text-[12px] leading-6 text-ink-soft">
                    <MixedValue text={data.attentionReason} />
                  </p>
                  {data.attentionAt ? (
                    <p className="num mt-1 text-[11px] text-ink-faint">{formatDateTime(data.attentionAt, locale)}</p>
                  ) : null}
                  <div className="mt-3 max-w-[520px]">
                    <Field label={t('admin.order.attentionNote')}>
                      <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={500} />
                    </Field>
                    <Button
                      className="mt-2"
                      size="sm"
                      loading={resolve.isPending}
                      disabled={note.trim().length === 0}
                      onClick={() => resolve.mutate()}
                    >
                      {t('admin.order.resolve')}
                    </Button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

        </div>
      </div>

      <Modal
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        title={t('admin.order.refundTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefundOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={refund.isPending} disabled={reason.trim().length < 4} onClick={() => refund.mutate()}>
              {t('admin.order.refundTitle')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-ink-soft">{t('admin.orders.refundFor', { amount: money(data.total, data.currency) })}</p>
          <Field label={t('admin.orders.refundReason')}>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={500} />
          </Field>
          <label className="flex items-start gap-2 text-[12px] text-ink-soft">
            <input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} className="mt-0.5" />
            {t('admin.order.manual')}
          </label>
        </div>
      </Modal>
    </div>
  );
}
