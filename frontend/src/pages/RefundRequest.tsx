import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, Info, X, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { commerce, type Order } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Field, Textarea, useToast } from '../components/ui';
import { formatDate, money } from '../lib/format';

const REASONS = ['not_as_described', 'technical_problem', 'bought_by_mistake', 'quality', 'other'] as const;
type Reason = (typeof REASONS)[number];

function providerName(order: Order, t: (key: never, vars?: Record<string, string | number>) => string) {
  const key = `checkout.provider.${order.provider}.label`;
  const label = t(key as never);
  return label === key ? order.provider : label;
}

export function RefundCard({ order }: { order: Order }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>('not_as_described');
  const [details, setDetails] = useState('');

  const refund = order.refund ?? null;
  const request = refund?.request ?? null;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['order', order.id] });
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
  };

  const send = useMutation({
    mutationFn: () =>
      commerce.requestRefund(order.id, { reason, details: details.trim() || undefined }),
    onSuccess: () => {
      setOpen(false);
      setDetails('');
      toast(t('refund.sent'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const cancel = useMutation({
    mutationFn: () => commerce.cancelRefundRequest(request!.id),
    onSuccess: () => {
      toast(t('refund.cancelled'), 'success');
      refresh();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const blocked = refund?.blockedBy ?? null;
  const state = request?.status ?? null;

  if (state === 'pending') {
    return (
      <div className="card p-4">
        <div className="flex items-center gap-2">
          <Clock size={15} className="text-warning" />
          <h2 className="text-[13.5px] font-semibold text-ink">{t('refund.waitingTitle')}</h2>
          <Badge tone="warning">{t('refund.waitingChip')}</Badge>
        </div>
        <p className="mt-2 text-[12px] leading-6 text-ink-soft">
          {t('refund.waitingBody', { date: formatDate(request!.createdAt, locale) })}
        </p>
        <Button
          variant="secondary"
          size="sm"
          fullWidth
          className="mt-3"
          loading={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          {t('refund.cancelRequest')}
        </Button>
      </div>
    );
  }

  if (state === 'approved') {
    return (
      <div className="card border-success/30 bg-success/5 p-4">
        <div className="flex items-center gap-2">
          <CheckCircle2 size={15} className="text-success" />
          <h2 className="text-[13.5px] font-semibold text-ink">{t('refund.approvedTitle')}</h2>
        </div>
        <p className="mt-2 text-[12px] leading-6 text-ink-soft">
          {t('refund.approvedBody', { provider: providerName(order, t as never) })}
        </p>
        {request?.adminNote ? (
          <p className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-[12px] leading-6 text-ink-soft">
            {request.adminNote}
          </p>
        ) : null}
        {request?.decidedAt ? (
          <p className="mt-2 text-[11px] text-ink-faint">{formatDate(request.decidedAt, locale)}</p>
        ) : null}
      </div>
    );
  }

  if (state === 'rejected') {
    return (
      <div className="card border-danger/30 bg-danger/5 p-4">
        <div className="flex items-center gap-2">
          <XCircle size={15} className="text-danger" />
          <h2 className="text-[13.5px] font-semibold text-ink">{t('refund.rejectedTitle')}</h2>
        </div>
        <p className="mt-2 text-[12px] leading-6 text-ink-soft">{t('refund.rejectedBody')}</p>
        {request?.adminNote ? (
          <p className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-[12px] leading-6 text-ink">
            {request.adminNote}
          </p>
        ) : null}
        <Link to="/help">
          <Button variant="secondary" size="sm" fullWidth className="mt-3">
            {t('refund.contactSupport')}
          </Button>
        </Link>
      </div>
    );
  }

  if (refund?.canRequest) {
    return (
      <>
        <div className="card p-4">
          <div className="flex items-center gap-2">
            <Info size={15} className="text-brand" />
            <h2 className="text-[13.5px] font-semibold text-ink">{t('refund.cardTitle')}</h2>
          </div>
          <p className="mt-2 text-[12px] leading-6 text-ink-soft">
            {refund.deadline
              ? t('refund.cardBody', { date: formatDate(refund.deadline, locale) })
              : t('refund.cardBodyNoDate')}
          </p>
          <Button variant="secondary" size="sm" fullWidth className="mt-3" onClick={() => setOpen(true)}>
            {t('refund.open')}
          </Button>
        </div>
        <RefundSheet
          open={open}
          onClose={() => setOpen(false)}
          order={order}
          reason={reason}
          onReason={setReason}
          details={details}
          onDetails={setDetails}
          pending={send.isPending}
          onSend={() => send.mutate()}
        />
      </>
    );
  }

  if (blocked) {
    const key = `refund.blocked.${blocked}` as const;
    const body = t(key as 'refund.blocked.window_over');
    return (
      <div className="card p-4">
        <div className="flex items-start gap-2">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-ink-faint" />
          <div>
            <h2 className="text-[13px] font-semibold text-ink">{t('refund.blockedTitle')}</h2>
            <p dir="auto" className="mt-1 text-[12px] leading-6 text-ink-soft">{body}</p>
            {blocked === 'declined' || blocked === 'gift_redeemed' ? (
              <Link to="/help" className="mt-2 inline-block text-[12px] text-brand hover:underline">
                {t('refund.contactSupport')}
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return null;
}

function RefundSheet({
  open,
  onClose,
  order,
  reason,
  onReason,
  details,
  onDetails,
  pending,
  onSend,
}: {
  open: boolean;
  onClose: () => void;
  order: Order;
  reason: Reason;
  onReason: (next: Reason) => void;
  details: string;
  onDetails: (next: string) => void;
  pending: boolean;
  onSend: () => void;
}) {
  const { t } = useI18n();
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div className="absolute inset-0" onClick={onClose} aria-hidden />
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-panel bg-white shadow-pop sm:max-w-[520px] sm:rounded-panel">
        <div className="flex items-start justify-between gap-3 border-b border-surface-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-ink">{t('refund.sheetTitle')}</h2>
            <p className="mt-0.5 text-[11.5px] text-ink-mute">
              <span dir="ltr" className="num">{order.id.slice(0, 8).toUpperCase()}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1 text-ink-faint hover:bg-surface-soft" aria-label={t('common.close')}>
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          <div className="rounded-xl bg-surface-soft px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-ink-mute">{t('refund.amount')}</span>
              <span dir="ltr" className="num text-[15px] font-bold text-ink">{money(order.total, order.currency)}</span>
            </div>
            <ul className="mt-2 space-y-1.5 text-[11.5px] leading-6 text-ink-soft">
              <li>{t('refund.termAmount', { amount: money(order.total, order.currency) })}</li>
              <li>{t('refund.termAccess')}</li>
              <li>{t('refund.termTiming', { provider: providerName(order, t as never) })}</li>
            </ul>
          </div>

          <p className="mt-3 text-[12px] font-semibold text-ink">{t('refund.reasonTitle')}</p>
          <div className="mt-2 space-y-1">
            {REASONS.map((value) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[12.5px] ${
                  reason === value ? 'border-brand bg-brand/5 text-ink' : 'border-surface-line text-ink-soft'
                }`}
              >
                <input
                  type="radio"
                  name="refund-reason"
                  checked={reason === value}
                  onChange={() => onReason(value)}
                  className="accent-brand"
                />
                {t(`refund.reason.${value}` as 'refund.reason.other')}
              </label>
            ))}
          </div>

          <div className="mt-3">
            <Field label={t('refund.details')} hint={t('refund.detailsHint')}>
              <Textarea
                value={details}
                maxLength={1000}
                onChange={(event) => onDetails(event.target.value)}
                className="min-h-20"
              />
            </Field>
            <p className="mt-1 text-end text-[11px] text-ink-faint">{t('refund.counter', { count: details.length })}</p>
          </div>
        </div>

        <div className="border-t border-surface-line px-4 py-3">
          <Button fullWidth loading={pending} onClick={onSend}>
            {t('refund.send')}
          </Button>
          <button type="button" onClick={onClose} className="mt-2 w-full text-[12px] text-ink-mute">
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
