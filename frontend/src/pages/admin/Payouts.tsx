import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Play, Send, Wallet, X } from 'lucide-react';
import { administration, type AdminPayout } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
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

const STATUSES = ['', 'requested', 'processing', 'paid', 'rejected', 'cancelled'] as const;

export function AdminPayoutsPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<string>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminPayout | null>(null);
  const [paying, setPaying] = useState<AdminPayout | null>(null);
  const [rejecting, setRejecting] = useState<AdminPayout | null>(null);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');

  const queue = useQuery({
    queryKey: ['admin', 'payouts', status, page],
    queryFn: () => administration.payoutQueue({ status: status || undefined, page, limit: 20 }),
  });

  const refresh = (message: string) => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'payouts'] });
    setPaying(null);
    setRejecting(null);
    setSelected(null);
    setReference('');
    setNote('');
    setReason('');
    toast(message, 'success');
  };

  const start = useMutation({
    mutationFn: (id: string) => administration.startPayout(id),
    onSuccess: () => refresh(t('admin.payouts.started')),
  });
  const pay = useMutation({
    mutationFn: (id: string) => administration.payPayout(id, { reference: reference.trim(), note: note.trim() || undefined }),
    onSuccess: () => refresh(t('admin.payouts.paid')),
  });
  const reject = useMutation({
    mutationFn: (id: string) => administration.rejectPayout(id, { reason: reason.trim() }),
    onSuccess: () => refresh(t('admin.payouts.rejected')),
  });

  const rows = queue.data?.data ?? [];
  const tone = (value: AdminPayout['status']) =>
    value === 'paid' ? 'success' : value === 'processing' ? 'warning' : value === 'rejected' ? 'danger' : 'neutral';

  return (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.payouts.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: queue.data?.meta.total ?? 0, noun: arNoun(queue.data?.meta.total ?? 0, 'result') })}</p>
        </div>
        <Tabs
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
          items={STATUSES.map((value) => ({
            value,
            label: value ? t(`admin.payouts.state.${value}` as 'admin.payouts.state.requested') : t('admin.orders.tab.all'),
          }))}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="card overflow-hidden">
          {queue.isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : queue.isError ? (
            <div className="p-4">
              <ErrorState message={t('common.error')} onRetry={() => queue.refetch()} />
            </div>
          ) : rows.length ? (
            <>
              <Table>
                <thead>
                  <tr>
                    <Th>{t('admin.payouts.earner')}</Th>
                    <Th>{t('admin.payouts.amount')}</Th>
                    <Th>{t('admin.payouts.method')}</Th>
                    <Th>{t('admin.payouts.requestedAt')}</Th>
                    <Th>{t('admin.orders.status')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((payout) => (
                    <tr key={payout.id} className="row-hover cursor-pointer" onClick={() => setSelected(payout)}>
                      <Td>
                        <div className="flex items-center gap-2">
                          <Avatar name={payout.user?.userName ?? '—'} size={24} />
                          <span className="truncate text-[12.5px] text-ink">
                            <MixedValue text={payout.user?.userName ?? '—'} />
                          </span>
                        </div>
                      </Td>
                      <Td className="num text-[12.5px] font-medium">{money(payout.amount, payout.currency)}</Td>
                      <Td className="text-[12px] text-ink-soft">{payout.method ?? '—'}</Td>
                      <Td className="num whitespace-nowrap text-[12px] text-ink-soft">{formatDateTime(payout.requestedAt, locale)}</Td>
                      <Td>
                        <Badge tone={tone(payout.status)}>
                          {t(`admin.payouts.state.${payout.status}` as 'admin.payouts.state.requested')}
                        </Badge>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <div className="px-4 pb-3">
                <Pagination
                  page={page}
                  totalPages={queue.data?.meta.totalPages ?? 1}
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
              <EmptyState icon={<Wallet />} title={t('admin.payouts.empty')} body={t('admin.payouts.emptyHint')} />
            </div>
          )}
        </div>

        <aside className="card h-fit p-4">
          {!selected ? (
            <p className="py-10 text-center text-[12.5px] text-ink-mute">
              {rows.length ? t('admin.payouts.pick') : t('admin.payouts.pickEmpty')}
            </p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] text-ink-faint">{t('admin.payouts.amount')}</p>
                  <p className="num text-[17px] font-bold">{money(selected.amount, selected.currency)}</p>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="rounded-lg p-1 text-ink-mute hover:bg-surface">
                  <X size={15} />
                </button>
              </div>
              <p className="mt-1 text-[12.5px] text-ink">
                <MixedValue text={selected.user?.userName ?? '—'} />
              </p>
              <p className="num text-[11.5px] text-ink-faint">{selected.requestedAt ? formatDateTime(selected.requestedAt, locale) : ''}</p>

              <div className="mt-3 rounded-xl bg-surface px-3 py-2 text-[11.5px] text-ink-soft">
                <p className="flex items-center gap-1.5 font-medium text-ink">
                  <Banknote size={13} /> {t('admin.payouts.destination')}
                </p>
                <p className="mt-1">{selected.method ?? t('admin.payouts.noDestination')}</p>
              </div>

              <div className="mt-3 space-y-2">
                {selected.status === 'requested' ? (
                  <Button className="w-full" loading={start.isPending} onClick={() => start.mutate(selected.id)}>
                    <Play size={14} /> {t('admin.payouts.start')}
                  </Button>
                ) : null}
                {selected.status === 'processing' ? (
                  <Button className="w-full" onClick={() => setPaying(selected)}>
                    <Send size={14} /> {t('admin.payouts.markPaid')}
                  </Button>
                ) : null}
                {selected.status === 'requested' || selected.status === 'processing' ? (
                  <Button variant="danger" className="w-full" onClick={() => setRejecting(selected)}>
                    {t('admin.payouts.reject')}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </aside>
      </div>

      <Modal
        open={!!paying}
        onClose={() => setPaying(null)}
        title={t('admin.payouts.markPaid')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaying(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={reference.trim().length < 3}
              loading={pay.isPending}
              onClick={() => paying && pay.mutate(paying.id)}
            >
              {t('admin.payouts.markPaid')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-ink-soft">
            {t('admin.payouts.sendExact', { amount: money(paying?.amount ?? 0, paying?.currency ?? 'EGP') })}
          </p>
          <Field label={t('admin.payouts.reference')}>
            <Input dir="ltr" value={reference} onChange={(event) => setReference(event.target.value)} />
          </Field>
          <Field label={t('admin.payouts.note')} hint={t('admin.payouts.noteHint')}>
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={t('admin.payouts.reject')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 5}
              loading={reject.isPending}
              onClick={() => rejecting && reject.mutate(rejecting.id)}
            >
              {t('admin.payouts.reject')}
            </Button>
          </>
        }
      >
        <Field label={t('admin.payouts.rejectReason')} hint={t('admin.payouts.rejectHint')}>
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
        </Field>
      </Modal>
    </div>
  );
}
