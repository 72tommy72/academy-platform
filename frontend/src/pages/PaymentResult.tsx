import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock3, XCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { commerce, type Order } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, Skeleton } from '../components/ui';
import { money } from '../lib/format';

export function PaymentResultPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const orderId = params.get('orderId') ?? '';

  const order = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => commerce.order(orderId),
    enabled: !!orderId,
    refetchInterval: (query) => {
      const current = query.state.data as Order | undefined;
      return current && current.status !== 'pending' ? false : 1500;
    },
  });

  if (!orderId) {
    return (
      <div className="card mx-auto max-w-md p-6 text-center">
        <p className="text-[14px] text-ink-soft">{t('orders.notFound')}</p>
      </div>
    );
  }

  if (order.isLoading || !order.data) {
    return <Skeleton className="mx-auto h-64 w-full max-w-md" />;
  }

  const status = order.data.status;
  const state = status === 'paid' ? 'success' : status === 'pending' ? 'pending' : 'failed';
  const Icon = state === 'success' ? CheckCircle2 : state === 'pending' ? Clock3 : XCircle;
  const tone =
    state === 'success' ? 'text-success bg-success-soft' : state === 'pending' ? 'text-warning bg-warning-soft' : 'text-danger bg-danger-soft';

  return (
    <div className="mx-auto max-w-md animate-fade-up">
      <div className="card p-6 text-center">
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${tone}`}>
          <Icon size={30} />
        </div>
        <h1 className="mt-4 text-[20px]">
          {state === 'success' ? t('result.success.title') : state === 'pending' ? t('result.pending.title') : t('result.failed.title')}
        </h1>
        <p className="mt-2 text-[13.5px] text-ink-mute">
          {state === 'success' ? t('result.success.body') : state === 'pending' ? t('result.pending.body') : t('result.failed.body')}
        </p>

        <div className="mt-4 rounded-xl bg-surface px-4 py-3 text-start">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="text-ink-mute">{t('orders.number', { id: order.data.id.slice(0, 8).toUpperCase() })}</span>
            <span dir="ltr" className="num font-semibold text-ink">{money(order.data.total, order.data.currency)}</span>
          </div>
          {order.data.failureReason ? (
            <p className="mt-1 text-[11.5px] text-danger">{t('result.reason', { reason: order.data.failureReason })}</p>
          ) : null}
        </div>

        <div className="mt-5 space-y-2">
          {state === 'success' ? (
            <Link to="/my-learning" className="block">
              <Button size="lg" fullWidth>
                {t('result.success.cta')}
              </Button>
            </Link>
          ) : null}
          {state === 'failed' ? (
            <Link to="/cart" className="block">
              <Button size="lg" fullWidth>
                {t('result.failed.cta')}
              </Button>
            </Link>
          ) : null}
          <Link to={`/orders/${order.data.id}`} className="block">
            <Button variant="secondary" size="md" fullWidth>
              {t('result.viewOrder')}
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
