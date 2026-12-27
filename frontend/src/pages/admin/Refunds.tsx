import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Gift, RotateCcw, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { administration, type AdminRefundRequest } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,

  Modal,
  Progress,
  Skeleton,
  Table,
  Tabs,
  Td,
  Textarea,
  Th,
  useToast,
} from '../../components/ui';
import { formatDate, money } from '../../lib/format';

type QueueTab = 'pending' | 'approved' | 'rejected' | 'cancelled';

const DAY = 864e5;

function daysSince(iso: string | null) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));
}

function providerLabel(provider: string, t: (key: never) => string) {
  const key = `checkout.provider.${provider}.label`;
  const label = t(key as never);
  return label === key ? provider : label;
}

function reasonLabel(reason: string, t: (key: never) => string) {
  const key = `refund.reason.${reason}`;
  const label = t(key as never);
  return label === key ? reason : label;
}

const STATUS_TONE: Record<string, 'warning' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

export function AdminRefundsPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [tab, setTab] = useState<QueueTab>('pending');

  const list = useQuery({
    queryKey: ['admin-refunds', tab],
    queryFn: () => administration.refundRequests({ status: tab, limit: 50 }),
  });

  const rows = useMemo(
    () =>
      [...(list.data?.data ?? [])].sort((a, b) => {
        const paid = (row: AdminRefundRequest) => new Date(row.order?.paidAt ?? row.createdAt).getTime();
        return paid(a) - paid(b) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }),
    [list.data],
  );

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-ink sm:text-[24px]">{t('adminRefunds.title')}</h1>
          <p className="mt-1 text-[12.5px] text-ink-soft">{t('adminRefunds.subtitle')}</p>
        </div>
      </div>

      <div className="mt-3">
        <Tabs<QueueTab>
          value={tab}
          onChange={setTab}
          items={[
            { value: 'pending', label: t('adminRefunds.tab.pending') },
            { value: 'approved', label: t('adminRefunds.tab.approved') },
            { value: 'rejected', label: t('adminRefunds.tab.rejected') },
            { value: 'cancelled', label: t('adminRefunds.tab.cancelled') },
          ]}
        />
      </div>

      {list.isLoading ? (
        <Skeleton className="mt-4 h-64 w-full" />
      ) : list.isError ? (
        <ErrorState message={t('error.generic')} onRetry={() => void list.refetch()} />
      ) : rows.length ? (
        <div className="mt-4">
          <Table>
            <thead>
              <tr>
                <Th>{t('adminRefunds.col.buyer')}</Th>
                <Th>{t('adminRefunds.col.order')}</Th>
                <Th className="text-end">{t('adminRefunds.col.total')}</Th>
                <Th>{t('adminRefunds.col.provider')}</Th>
                <Th>{t('adminRefunds.col.paidOn')}</Th>
                <Th>{t('adminRefunds.col.days')}</Th>
                <Th>{t('adminRefunds.col.reason')}</Th>
                <Th>{t('adminRefunds.col.progress')}</Th>
                <Th>{t('adminRefunds.col.certificate')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const days = daysSince(row.order?.paidAt ?? null);
                const certificate = (row.progress ?? []).some((entry) => entry.certificateIssued);
                const percent = row.progress?.length
                  ? Math.round(row.progress.reduce((sum, entry) => sum + (entry.progressPercent ?? 0), 0) / row.progress.length)
                  : 0;
                return (
                  <tr
                    key={row.id}
                    className="cursor-pointer hover:bg-surface-soft"
                    onClick={() => navigate(`/admin/refunds/${row.id}`)}
                  >
                    <Td>
                      <span className="flex items-center gap-2">
                        <Avatar name={row.user?.userName ?? '?'} src={row.user?.avatar ?? null} size={28} />
                        <span className="min-w-0">
                          <span dir="auto" className="block truncate text-[12.5px] font-medium text-ink">{row.user?.userName}</span>
                          <span dir="ltr" className="block truncate text-[11px] text-ink-faint">{row.user?.email}</span>
                        </span>
                      </span>
                    </Td>
                    <Td dir="ltr">
                      <span className="num text-[12px]">#{row.orderId.slice(0, 8).toUpperCase()}</span>
                    </Td>
                    <Td>
                      <span dir="ltr" className="num text-[12.5px] font-medium">{money(row.order?.total ?? 0, row.order?.currency ?? 'EGP')}</span>
                    </Td>
                    <Td>{providerLabel(row.order?.provider ?? '', t as never)}</Td>
                    <Td>{row.order?.paidAt ? formatDate(row.order.paidAt, locale) : '—'}</Td>
                    <Td>
                      <span className="num">{days ?? '—'}</span>
                    </Td>
                    <Td>
                      <Badge tone="neutral">{reasonLabel(row.reason, t as never)}</Badge>
                    </Td>
                    <Td>
                      <span className="flex items-center gap-2">
                        <span className="w-16">
                          <Progress value={percent} />
                        </span>
                        <span className="num text-[11.5px] text-ink-mute">{percent}%</span>
                      </span>
                    </Td>
                    <Td>
                      {certificate ? (
                        <Badge tone="success">{t('adminRefunds.yes')}</Badge>
                      ) : (
                        <span className="text-[11.5px] text-ink-faint">{t('adminRefunds.no')}</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      ) : (
        <p className="mt-6 rounded-card border border-surface-line bg-white px-4 py-6 text-center text-[12.5px] text-ink-mute">
          {t(`adminRefunds.empty.${tab}` as 'adminRefunds.empty.pending')}
        </p>
      )}
    </div>
  );
}

export function AdminRefundDetailPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [approveOpen, setApproveOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [note, setNote] = useState('');
  const [manual, setManual] = useState(false);
  const [declineNote, setDeclineNote] = useState('');

  const request = useQuery({
    queryKey: ['admin-refund', id],
    queryFn: () => administration.refundRequest(id),
    enabled: Boolean(id),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-refund', id] });
    void queryClient.invalidateQueries({ queryKey: ['admin-refunds'] });
  };

  const approve = useMutation({
    mutationFn: () => administration.approveRefund(id, { note: note.trim() || undefined, manual }),
    onSuccess: () => {
      setApproveOpen(false);
      setNote('');
      toast(t('adminRefunds.approvedToast'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const decline = useMutation({
    mutationFn: () => administration.rejectRefund(id, { note: declineNote.trim() }),
    onSuccess: () => {
      setDeclineOpen(false);
      setDeclineNote('');
      toast(t('adminRefunds.declinedToast'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  if (request.isLoading) return <Skeleton className="h-64 w-full" />;
  if (request.isError || !request.data) return <ErrorState message={t('error.generic')} />;

  const row: AdminRefundRequest = request.data;
  const order = row.order;
  const decided = row.status !== 'pending';

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/admin/refunds" className="text-[12px] font-medium text-brand hover:underline">
            ← {t('adminRefunds.title')}
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-[20px] font-bold text-ink sm:text-[24px]">
            {t('adminRefunds.detailTitle')}
            <Badge tone={STATUS_TONE[row.status] ?? 'neutral'}>{t(`adminRefunds.status.${row.status}` as 'adminRefunds.status.pending')}</Badge>
          </h1>
        </div>
        {!decided ? (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeclineOpen(true)}>
              <X size={14} /> {t('adminRefunds.decline')}
            </Button>
            <Button size="sm" onClick={() => setApproveOpen(true)}>
              <Check size={14} /> {t('adminRefunds.approve')}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <section className="card p-4">
            <h2 className="text-[14px] font-semibold text-ink">{t('adminRefunds.reasonTitle')}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{reasonLabel(row.reason, t as never)}</Badge>
              <span className="text-[11.5px] text-ink-faint">{formatDate(row.createdAt, locale)}</span>
            </div>
            {row.details ? (
              <p className="mt-2 rounded-xl bg-surface-soft px-3 py-2 text-[12.5px] leading-6 text-ink-soft">{row.details}</p>
            ) : null}
          </section>

          <section className="card p-4">
            <h2 className="text-[14px] font-semibold text-ink">{t('adminRefunds.progressTitle')}</h2>
            <ul className="mt-3 space-y-3">
              {(row.progress ?? []).map((entry) => (
                <li key={entry.courseId}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[12.5px] text-ink">{entry.courseTitle}</span>
                    <span className="flex items-center gap-2">
                      {entry.certificateIssued ? <Badge tone="success">{t('adminRefunds.certificate')}</Badge> : null}
                      <span className="num text-[11.5px] text-ink-mute">{entry.progressPercent ?? 0}%</span>
                    </span>
                  </div>
                  <div className="mt-1.5">
                    <Progress value={entry.progressPercent ?? 0} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {decided ? (
            <section className="card p-4">
              <h2 className="text-[14px] font-semibold text-ink">{t('adminRefunds.decisionTitle')}</h2>
              <p className="mt-2 text-[12.5px] leading-6 text-ink-soft">
                {row.decidedBy?.userName ?? '—'}
                {row.decidedAt ? ` · ${formatDate(row.decidedAt, locale)}` : ''}
              </p>
              {row.adminNote ? (
                <p className="mt-2 rounded-xl bg-surface-soft px-3 py-2 text-[12.5px] leading-6 text-ink">{row.adminNote}</p>
              ) : null}
            </section>
          ) : null}
        </div>

        <div className="space-y-4">
          <section className="card p-4">
            <h2 className="text-[14px] font-semibold text-ink">{t('adminRefunds.buyerTitle')}</h2>
            <div className="mt-2 flex items-center gap-2">
              <Avatar name={row.user?.userName ?? '?'} src={row.user?.avatar ?? null} size={36} />
              <div className="min-w-0">
                <p dir="auto" className="truncate text-[13px] font-medium text-ink">{row.user?.userName}</p>
                <p dir="ltr" className="truncate text-[11.5px] text-ink-mute">{row.user?.email}</p>
              </div>
            </div>
            {row.user?.id ? (
              <Link to={`/admin/users/${row.user.id}`} className="mt-2 inline-block text-[12px] text-brand hover:underline">
                {t('adminRefunds.openUser')}
              </Link>
            ) : null}
          </section>

          <section className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-ink">{t('adminRefunds.orderTitle')}</h2>
              {order?.isGift ? (
                <Badge tone="brand">
                  <Gift size={11} /> {t('adminRefunds.gift')}
                </Badge>
              ) : null}
            </div>
            {(order?.items ?? []).length > 1 ? (
              <div className="mt-2 flex items-center justify-between gap-2 border-b border-surface-line pb-1 text-[11px] text-ink-faint">
                <span>{t('adminRefunds.itemColumn')}</span>
                <span>{t('orders.priceColumn')}</span>
              </div>
            ) : null}
            <ul className="mt-1 space-y-1.5">
              {(order?.items ?? []).map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="min-w-0 truncate text-ink">{item.courseTitle}</span>
                  {(order?.items ?? []).length > 1 ? (
                    <span dir="ltr" className="num text-ink-mute">{money(item.finalPrice, order?.currency ?? 'EGP')}</span>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-center justify-between border-t border-surface-line pt-2 text-[13px] font-semibold text-ink">
              <span>{t('checkout.total')}</span>
              <span dir="ltr" className="num">{money(order?.total ?? 0, order?.currency ?? 'EGP')}</span>
            </div>
            <dl className="mt-2 space-y-1 text-[12px]">
              <div className="flex justify-between">
                <dt className="text-ink-mute">{t('adminRefunds.col.provider')}</dt>
                <dd className="text-ink">{providerLabel(order?.provider ?? '', t as never)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-mute">{t('adminRefunds.col.paidOn')}</dt>
                <dd className="text-ink">{order?.paidAt ? formatDate(order.paidAt, locale) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-ink-mute">{t('adminRefunds.transaction')}</dt>
                <dd dir="ltr" className="min-w-0 truncate text-ink">{order?.providerTransactionId ?? '—'}</dd>
              </div>
            </dl>
            {order?.id ? (
              <Link to={`/admin/orders/${order.id}`} className="mt-2 inline-block text-[12px] text-brand hover:underline">
                {t('adminRefunds.openOrder')}
              </Link>
            ) : null}
          </section>
        </div>
      </div>

      <Modal
        open={approveOpen}
        onClose={() => setApproveOpen(false)}
        title={t('adminRefunds.approve')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setApproveOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate()}>
              {t('adminRefunds.approve')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label={t('adminRefunds.noteToBuyer')} hint={t('adminRefunds.noteHint')}>
            <Textarea value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} className="min-h-24" />
          </Field>
          <label className="flex items-start gap-2 text-[12px] leading-6 text-ink-soft">
            <input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} className="mt-1" />
            {t('adminRefunds.manual')}
          </label>
          <p className="flex items-start gap-2 rounded-xl bg-accent-soft px-3 py-2 text-[12px] leading-6 text-ink">
            <AlertTriangle size={14} className="mt-1 shrink-0" />
            {t('adminRefunds.approveWarning', { provider: providerLabel(order?.provider ?? '', t as never) })}
          </p>
        </div>
      </Modal>

      <Modal
        open={declineOpen}
        onClose={() => setDeclineOpen(false)}
        title={t('adminRefunds.decline')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDeclineOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" size="sm" loading={decline.isPending} disabled={!declineNote.trim()} onClick={() => decline.mutate()}>
              {t('adminRefunds.decline')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label={t('adminRefunds.declineReason')} hint={t('adminRefunds.declineHint')}>
            <Textarea value={declineNote} maxLength={1000} onChange={(event) => setDeclineNote(event.target.value)} className="min-h-24" />
          </Field>
          <p className="flex items-start gap-2 rounded-xl bg-surface-soft px-3 py-2 text-[12px] leading-6 text-ink-soft">
            <RotateCcw size={14} className="mt-1 shrink-0" />
            {t('adminRefunds.declineEmailed')}
          </p>
        </div>
      </Modal>
    </div>
  );
}
