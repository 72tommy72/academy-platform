import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus } from 'lucide-react';
import { administration } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Skeleton, Switch, Table, Td, Th, Textarea, useToast } from '../../components/ui';
import { formatDate, money } from '../../lib/format';
import { arNoun } from '../../lib/plural';

const empty = { name: '', description: '', interval: 'month' as 'month' | 'year', price: '', isActive: true };

export function AdminPlansPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);

  const plans = useQuery({ queryKey: ['admin', 'plans'], queryFn: () => administration.subscriptionPlans() });

  const create = useMutation({
    mutationFn: () =>
      administration.createPlan({
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        interval: form.interval,
        price: Number(form.price),
        isActive: form.isActive,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'plans'] });
      setOpen(false);
      setForm(empty);
      toast(t('admin.plans.saved'), 'success');
    },
  });

  const rows = plans.data ?? [];
  const valid = form.name.trim().length > 1 && Number(form.price) >= 1;

  return (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.plans.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: rows.length, noun: arNoun(rows.length, 'result') })}</p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus size={14} /> {t('admin.plans.add')}
        </Button>
      </div>

      <div className="card overflow-hidden">
        {plans.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : plans.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => plans.refetch()} />
          </div>
        ) : rows.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{t('admin.plans.name')}</Th>
                <Th>{t('admin.plans.interval')}</Th>
                <Th>{t('admin.plans.price')}</Th>
                <Th>{t('admin.plans.status')}</Th>
                <Th>{t('admin.plans.created')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((plan) => (
                <tr key={plan.id}>
                  <Td>
                    <div dir="auto" className="text-[12.5px] font-semibold text-ink">{plan.name}</div>
                    {plan.description ? (
                      <div dir="auto" className="text-[11.5px] text-ink-mute">{plan.description}</div>
                    ) : null}
                  </Td>
                  <Td className="text-[12.5px]">
                    {plan.interval === 'year' ? t('admin.plans.yearly') : t('admin.plans.monthly')}
                  </Td>
                  <Td>
                    <span className="num text-[12.5px] font-semibold text-ink">{money(plan.price, plan.currency)}</span>
                  </Td>
                  <Td>
                    <Badge tone={plan.isActive ? 'success' : 'neutral'}>
                      {plan.isActive ? t('admin.plans.active') : t('admin.plans.inactive')}
                    </Badge>
                  </Td>
                  <Td className="num text-[12px] text-ink-mute">{formatDate(plan.createdAt, locale)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={<CreditCard />}
              title={t('admin.plans.empty')}
              body={t('admin.plans.emptyHint')}
              action={
                <Button onClick={() => setOpen(true)}>
                  <Plus size={14} /> {t('admin.plans.add')}
                </Button>
              }
            />
          </div>
        )}
      </div>

      <p className="text-[11.5px] text-ink-mute">{t('admin.plans.note')}</p>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('admin.plans.add')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!valid} loading={create.isPending} onClick={() => create.mutate()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('admin.plans.name')}>
            <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
          <Field label={t('admin.plans.description')}>
            <Textarea
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
          <Field label={t('admin.plans.interval')}>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={form.interval === 'month' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setForm({ ...form, interval: 'month' })}
              >
                {t('admin.plans.monthly')}
              </Button>
              <Button
                type="button"
                variant={form.interval === 'year' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setForm({ ...form, interval: 'year' })}
              >
                {t('admin.plans.yearly')}
              </Button>
            </div>
          </Field>
          <Field label={t('admin.plans.price')} hint={t('admin.plans.priceHint')}>
            <Input
              inputMode="numeric"
              dir="ltr"
              value={form.price}
              onChange={(event) => setForm({ ...form, price: event.target.value.replace(/[^0-9.]/g, '') })}
            />
          </Field>
          <div className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
            <span className="text-[12.5px] text-ink-soft">{t('admin.plans.status')}</span>
            <Switch checked={form.isActive} onChange={(next) => setForm({ ...form, isActive: next })} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
