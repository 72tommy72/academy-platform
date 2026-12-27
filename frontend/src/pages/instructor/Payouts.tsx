import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Banknote, Clock, CreditCard, Info, Pencil, ShieldAlert, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { earnings as earningsApi, type Payout, type PayoutMethod } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Select, Skeleton, Table, Td, Th, useToast } from '../../components/ui';
import { formatDate, formatDateTime, money } from '../../lib/format';
import { arNoun } from '../../lib/plural';

const methodLabel: Record<PayoutMethod, string> = {
  bank_transfer: 'instructor.payouts.method.bank',
  instapay: 'instructor.payouts.method.instapay',
  mobile_wallet: 'instructor.payouts.method.wallet',
};

const mask = (value?: string | null) => (value ? `•••• ${value.slice(-4)}` : '—');

const statusTone = (status: string) =>
  status === 'paid' ? 'success' : status === 'requested' ? 'warning' : status === 'processing' ? 'brand' : status === 'rejected' ? 'danger' : 'neutral';

export function InstructorPayoutsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [page] = useState(1);

  const summary = useQuery({ queryKey: ['earnings', 'summary'], queryFn: () => earningsApi.summary() });
  const account = useQuery({
    queryKey: ['payouts', 'account'],
    queryFn: () => earningsApi.account(),
    retry: false,
  });
  const payouts = useQuery({ queryKey: ['payouts', 'me', page], queryFn: () => earningsApi.payouts(page) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['payouts'] });
    void queryClient.invalidateQueries({ queryKey: ['earnings'] });
  };

  const request = useMutation({
    mutationFn: () => earningsApi.request(balance?.currency ?? 'EGP'),
    onSuccess: () => {
      refresh();
      toast(t('instructor.payouts.requested'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => earningsApi.cancel(id),
    onSuccess: () => {
      refresh();
      toast(t('instructor.payouts.cancelled'), 'success');
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  if (summary.isLoading) return <Skeleton className="h-80 w-full" />;
  if (summary.isError || !summary.data) {
    return <ErrorState message={t('common.error')} onRetry={() => summary.refetch()} retryLabel={t('common.retry')} />;
  }

  const balance = summary.data.balances[0];
  const rules = summary.data.rules;
  const blockedUntil = summary.data.payoutsBlockedUntil;
  const blocked = blockedUntil ? new Date(blockedUntil).getTime() > Date.now() : false;
  const available = balance?.available ?? 0;
  const canRequest = !!account.data && !blocked && available >= rules.minimumPayout && !request.isPending;
  const rows: Payout[] = payouts.data?.data ?? [];
  const meta = payouts.data?.meta;

  return (
    <div className="animate-fade-up mx-auto max-w-[1180px]">
      <Link to="/instructor/earnings" className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('instructor.earnings.title')}
      </Link>
      <h1 className="mt-1.5 text-[20px] font-bold sm:text-[22px]">{t('instructor.payouts.title')}</h1>
      <p className="text-[12px] text-ink-mute">{t('instructor.payouts.subtitle')}</p>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Banknote size={15} /> {t('instructor.payouts.request')}
          </h2>
          <p className="num text-[24px] font-bold leading-tight text-ink">{money(available, balance?.currency ?? 'EGP')}</p>
          <p className="text-[11.5px] text-ink-mute">{t('instructor.payouts.availableNow')}</p>
          {blocked ? (
            <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-warning/8 px-2.5 py-2 text-[11.5px] text-warning">
              <ShieldAlert size={13} className="mt-0.5 shrink-0" />
              {t('instructor.payouts.blocked', { date: formatDateTime(blockedUntil!, locale) })}
            </p>
          ) : null}
          {!account.data && !account.isLoading ? (
            <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-5 text-ink-soft">
              <Info size={13} className="mt-0.5 shrink-0 text-brand-dark" />
              <span>{t('instructor.payouts.needAccount')}</span>
            </p>
          ) : null}
          <Button className="mt-3" loading={request.isPending} disabled={!canRequest} onClick={() => request.mutate()}>
            {t('instructor.payouts.requestNow')}
          </Button>
          <p className="mt-1.5 text-[11px] text-ink-faint">
            {t('instructor.payouts.minimum', { amount: money(rules.minimumPayout, balance?.currency ?? 'EGP') })}
          </p>
        </section>

        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <CreditCard size={15} /> {t('instructor.payouts.destination')}
            </h2>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              <Pencil size={13} /> {t('instructor.payouts.edit')}
            </Button>
          </div>
          {account.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : account.data ? (
            <div className="rounded-xl bg-surface/60 px-3 py-2.5">
              <p className="text-[12.5px] font-medium text-ink">{t(methodLabel[account.data.method] as 'instructor.payouts.method.bank')}</p>
              <p className="num mt-0.5 text-[12px] text-ink-soft" dir="ltr">{mask(account.data.accountNumber)}</p>
              <p className="mt-0.5 text-[11px] text-ink-faint">
                {account.data.accountName}
                {account.data.bankName ? ` · ${account.data.bankName}` : ''}
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-dashed border-surface-line px-3 py-2.5">
              <Info size={13} className="mt-0.5 shrink-0 text-brand-dark" />
              <p className="text-[11.5px] leading-5 text-ink-soft">{t('instructor.payouts.noAccount')}</p>
            </div>
          )}
          <p className="mt-2 text-[10.5px] text-ink-faint">{t('instructor.payouts.cooldown', { n: rules.accountChangeCooldownHours, noun: arNoun(rules.accountChangeCooldownHours, 'hour') })}</p>
        </section>
      </div>

      <section className="card mt-3 overflow-hidden">
        <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
          <h2 className="text-[13.5px] font-semibold">{t('instructor.payouts.history')}</h2>
          <span className="num text-[11.5px] text-ink-faint">
            {meta ? `${meta.total} ${t('instructor.payouts.count')}` : ''}
          </span>
        </div>
        {payouts.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={<Clock size={22} />} title={t('instructor.payouts.noHistory')} body={t('instructor.payouts.noHistoryHint')} />
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('instructor.payouts.date')}</Th>
                <Th className="w-[130px]">{t('instructor.payouts.amount')}</Th>
                <Th className="w-[130px]">{t('instructor.payouts.status')}</Th>
                <Th>{t('instructor.payouts.reference')}</Th>
                <Th className="w-[110px]" />
              </tr>
            </thead>
            <tbody>
              {rows.map((payout) => (
                <tr key={payout.id}>
                  <Td><span className="num text-[11.5px] text-ink-soft">{formatDate(payout.createdAt, locale)}</span></Td>
                  <Td><span className="num text-[12px] font-medium">{money(payout.amount, payout.currency)}</span></Td>
                  <Td><Badge tone={statusTone(payout.status)}>{t(`instructor.payouts.status.${payout.status}` as 'instructor.payouts.status.paid')}</Badge></Td>
                  <Td>
                    <span className="num text-[11px] text-ink-soft" dir="ltr">{payout.reference ?? '—'}</span>
                    {payout.status === 'rejected' && payout.note ? (
                      <p className="text-[11px] text-danger">{payout.note}</p>
                    ) : null}
                  </Td>
                  <Td>
                    {payout.status === 'requested' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={cancel.isPending && cancel.variables === payout.id}
                        onClick={() => cancel.mutate(payout.id)}
                      >
                        <X size={13} /> {t('instructor.payouts.cancelRequest')}
                      </Button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {meta && meta.totalPages > 1 ? (
          <div className="border-t border-surface-line px-4 py-2.5">
            <span className="num text-[11px] text-ink-faint">
              {t('common.page', { page: meta.page, pages: meta.totalPages })}
            </span>
          </div>
        ) : null}
      </section>

      <AccountModal
        open={editing}
        account={account.data}
        onClose={() => setEditing(false)}
        onSaved={() => {
          refresh();
          setEditing(false);
        }}
      />
    </div>
  );
}

function AccountModal({
  open,
  account,
  onClose,
  onSaved,
}: {
  open: boolean;
  account?: { method: PayoutMethod; accountName: string; accountNumber: string; bankName: string | null };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [method, setMethod] = useState<PayoutMethod>(account?.method ?? 'bank_transfer');
  const [name, setName] = useState(account?.accountName ?? '');
  const [number, setNumber] = useState(account?.accountNumber ?? '');
  const [bank, setBank] = useState(account?.bankName ?? '');

  const save = useMutation({
    mutationFn: () => earningsApi.saveAccount({ method, accountName: name.trim(), accountNumber: number.trim(), ...(method === 'bank_transfer' && bank.trim() ? { bankName: bank.trim() } : {}) }),
    onSuccess: () => {
      toast(t('instructor.payouts.accountSaved'), 'success');
      onSaved();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : t('error.generic'), 'danger'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('instructor.payouts.destination')}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" loading={save.isPending} disabled={!name.trim() || !number.trim()} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label={t('instructor.payouts.method')}>
          <Select value={method} onChange={(event) => setMethod(event.target.value as PayoutMethod)}>
            <option value="bank_transfer">{t('instructor.payouts.method.bank')}</option>
            <option value="instapay">{t('instructor.payouts.method.instapay')}</option>
            <option value="mobile_wallet">{t('instructor.payouts.method.wallet')}</option>
          </Select>
        </Field>
        <Field label={t('instructor.payouts.accountName')}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={method === 'bank_transfer' ? t('instructor.payouts.iban') : method === 'instapay' ? t('instructor.payouts.instapayAddress') : t('instructor.payouts.walletNumber')}>
          <Input dir="ltr" className="num" value={number} onChange={(event) => setNumber(event.target.value)} />
        </Field>
        {method === 'bank_transfer' ? (
          <Field label={t('instructor.payouts.bank')} optional={t('common.optional')}>
            <Input value={bank} onChange={(event) => setBank(event.target.value)} />
          </Field>
        ) : null}
        <p className="rounded-lg bg-surface px-2.5 py-2 text-[11px] text-ink-soft">{t('instructor.payouts.changeWarning')}</p>
      </div>
    </Modal>
  );
}
