import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Receipt, Undo2, X, TriangleAlert } from 'lucide-react';
import { administration, type Order, type OrderStatus } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  MixedValue,
  Modal,
  Pagination,
  Skeleton,
  Table,
  Tabs,
  Td,
  Textarea,
  Th,
  useToast,
} from '../../components/ui';
import { formatDateTime, money } from '../../lib/format';
import { arNoun } from '../../lib/plural';

type Tab = 'all' | OrderStatus | 'attention';

export function AdminOrdersPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('all');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Order | null>(null);
  const [refunding, setRefunding] = useState<Order | null>(null);
  const [reason, setReason] = useState('');
  const [manual, setManual] = useState(false);

  const orders = useQuery({
    queryKey: ['admin', 'orders', tab, page],
    queryFn: () =>
      administration.orders({
        status: tab !== 'all' && tab !== 'attention' ? tab : undefined,
        needsAttention: tab === 'attention' ? true : undefined,
        page,
        limit: 15,
      }),
  });

  const refund = useMutation({
    mutationFn: ({ id }: { id: string }) => administration.refundOrder(id, { reason: reason.trim(), manual }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      void queryClient.invalidateQueries({ queryKey: ['dash', 'admin'] });
      setRefunding(null);
      setReason('');
      setManual(false);
      toast(t('admin.orders.refunded'), 'success');
    },
  });

  const rows = orders.data?.data ?? [];
  const statusTone = (status: OrderStatus) =>
    status === 'paid'
      ? 'success'
      : status === 'pending' || status === 'refunded'
        ? 'warning'
        : status === 'failed'
          ? 'danger'
          : 'neutral';

  return (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.orders.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: orders.data?.meta.total ?? 0, noun: arNoun(orders.data?.meta.total ?? 0, 'result') })}</p>
        </div>
        <Tabs
          value={tab}
          onChange={(next) => {
            setTab(next as Tab);
            setPage(1);
          }}
          items={[
            { value: 'all', label: t('admin.orders.tab.all') },
            { value: 'paid', label: t('admin.orders.tab.paid') },
            { value: 'pending', label: t('admin.orders.tab.pending') },
            { value: 'failed', label: t('admin.orders.tab.failed') },
            { value: 'cancelled', label: t('admin.orders.tab.cancelled') },
            { value: 'refunded', label: t('admin.orders.tab.refunded') },
            { value: 'attention', label: t('admin.orders.tab.attention') },
          ]}
        />
      </div>

      <div className="card overflow-hidden">
        {orders.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : orders.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => orders.refetch()} />
          </div>
        ) : rows.length ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('admin.orders.number')}</Th>
                  <Th>{t('admin.orders.buyer')}</Th>
                  {tab === 'attention' ? null : <Th>{t('admin.orders.items')}</Th>}
                  <Th>{t('admin.orders.total')}</Th>
                  <Th>{t('admin.orders.provider')}</Th>
                  <Th>{t('admin.orders.status')}</Th>
                  <Th>{t('admin.orders.paidAt')}</Th>
                  {tab === 'attention' ? <Th>{t('admin.orders.flaggedAt')}</Th> : null}
                  {tab === 'attention' ? <Th>{t('admin.orders.reason')}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((order) => (
                  <tr key={order.id} className="row-hover cursor-pointer" onClick={() => setOpen(order)}>
                    <Td className="num text-[12px] text-ink-soft">
                      <span dir="ltr">#{order.id.slice(0, 8)}</span>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Avatar name={order.user?.userName ?? '—'} size={24} />
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] text-ink">
                            <MixedValue text={order.user?.userName ?? '—'} />
                          </p>
                          <p dir="ltr" className="truncate text-[10.5px] text-ink-faint">
                            {order.user?.email}
                          </p>
                        </div>
                      </div>
                    </Td>
                    {tab === 'attention' ? null : (
                      <Td>
                        <p className="max-w-[220px] truncate text-[12px] text-ink-soft">
                          <MixedValue text={order.items.map((item) => item.courseTitle).join(' · ')} />
                        </p>
                      </Td>
                    )}
                    <Td className="num text-[12.5px] font-medium">{money(order.total, order.currency)}</Td>
                    <Td>
                      <Badge tone="neutral">
                        {order.provider === 'fake' ? t('admin.orders.provider.sandbox') : order.provider === 'paymob' ? 'Paymob' : order.provider === 'stripe' ? 'Stripe' : order.provider}
                      </Badge>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={statusTone(order.status)}>{t(`admin.orders.state.${order.status}` as 'admin.orders.state.paid')}</Badge>
                        {order.refundedAt ? <Badge tone="warning">{t('admin.orders.refundedFlag')}</Badge> : null}
                      </div>
                    </Td>
                    <Td className="num whitespace-nowrap text-[12px] text-ink-soft">{order.paidAt ? formatDateTime(order.paidAt, locale) : '—'}</Td>
                    {tab === 'attention' ? (
                      <Td className="num whitespace-nowrap text-[12px] text-ink-soft">{order.attentionAt ? formatDateTime(order.attentionAt, locale) : '—'}</Td>
                    ) : null}
                    {tab === 'attention' ? (
                      <Td>
                        <div className="flex items-start gap-2">
                          <TriangleAlert size={14} className="mt-0.5 shrink-0 text-warning" />
                          <p className="line-clamp-2 max-w-[280px] text-[11.5px] leading-5 text-ink-soft">
                            <MixedValue text={order.attentionReason ?? '—'} />
                          </p>
                        </div>
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="px-4 pb-3">
              <Pagination
                page={page}
                totalPages={orders.data?.meta.totalPages ?? 1}
                onChange={setPage}
                labels={{
                  page: (current, total) => t('common.page', { page: current, pages: total }),
                  previous: t('common.previous'),
                  next: t('common.next'),
                }}
              />
            </div>
          </>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={<Receipt />}
              title={t('admin.orders.empty')}
              body={tab === 'attention' ? t('admin.orders.emptyAttention') : t('admin.orders.emptyHint')}
            />
          </div>
        )}
      </div>

      {open ? (
        <div className="fixed inset-0 z-[70] flex justify-start bg-ink/20" onClick={() => setOpen(null)}>
          <aside
            className="h-full w-full max-w-[420px] overflow-y-auto bg-white p-5 shadow-pop"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] text-ink-faint">{t('admin.orders.number')}</p>
                <h2 className="num text-[15px] font-bold">#{open.id.slice(0, 8)}</h2>
              </div>
              <button type="button" onClick={() => setOpen(null)} className="rounded-lg p-1 text-ink-mute hover:bg-surface">
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {open.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">
                    <MixedValue text={item.courseTitle} />
                  </span>
                  <span className="num shrink-0 text-[12px] text-ink-soft">{money(item.finalPrice, open.currency)}</span>
                </div>
              ))}
            </div>

            <dl className="mt-4 space-y-1.5 text-[12px]">
              {[
                [t('admin.orders.subtotal'), money(open.subtotal, open.currency)],
                [t('admin.orders.discount'), money(open.discount, open.currency)],
                [t('admin.orders.total'), money(open.total, open.currency)],
                [t('admin.orders.provider'), open.provider === 'fake' ? t('admin.orders.provider.sandbox') : open.provider],
                [t('admin.orders.transaction'), open.providerTransactionId ?? '—'],
                [t('admin.orders.status'), t(`admin.orders.state.${open.status}` as 'admin.orders.state.paid')],
                [t('admin.orders.createdAt'), formatDateTime(open.createdAt, locale)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <dt className="text-ink-mute">{label}</dt>
                  <dd className="num truncate text-ink">{value}</dd>
                </div>
              ))}
            </dl>

            {open.refundReason ? (
              <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-[12px] text-ink-soft">
                <MixedValue text={open.refundReason} />
              </p>
            ) : null}

            {open.status === 'paid' ? (
              <Button
                variant="danger"
                className="mt-4 w-full"
                onClick={() => {
                  setRefunding(open);
                  setReason('');
                  setManual(false);
                }}
              >
                <Undo2 size={14} /> {t('admin.orders.refund')}
              </Button>
            ) : null}
          </aside>
        </div>
      ) : null}

      <Modal
        open={!!refunding}
        onClose={() => setRefunding(null)}
        title={t('admin.orders.refund')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefunding(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={refund.isPending}
              onClick={() => refunding && refund.mutate({ id: refunding.id })}
            >
              {t('admin.orders.refund')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-ink-soft">
            {t('admin.orders.refundFor', { amount: money(refunding?.total ?? 0, refunding?.currency ?? 'EGP') })}
          </p>
          <Field label={t('admin.orders.refundReason')}>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
          </Field>
          <label className="flex items-start gap-2 rounded-xl bg-surface px-3 py-2 text-[12px] text-ink-soft">
            <input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} className="mt-0.5" />
            <span>{t('admin.orders.manualRefund')}</span>
          </label>
          <p className="flex items-start gap-1.5 text-[11.5px] text-ink-mute">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" />
            {t('admin.orders.refundWarning')}
          </p>
        </div>
      </Modal>
    </div>
  );
}
