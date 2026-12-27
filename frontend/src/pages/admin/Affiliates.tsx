import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import { administration, type AdminAffiliate } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Skeleton, Switch, Table, Td, Th, Textarea, useToast } from '../../components/ui';
import { formatDate, money } from '../../lib/format';
import { arNoun } from '../../lib/plural';

export function AdminAffiliatesPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<AdminAffiliate | null>(null);
  const [commission, setCommission] = useState('');
  const [active, setActive] = useState(true);
  const [note, setNote] = useState('');

  const affiliates = useQuery({
    queryKey: ['admin', 'affiliates'],
    queryFn: () => administration.affiliates({ limit: 50 }),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'affiliates'] });

  const save = useMutation({
    mutationFn: () =>
      administration.updateAffiliate(editing!.userId, {
        commissionPercent: commission.trim() === '' ? null : Number(commission),
        isActive: active,
        note: note.trim() || null,
      }),
    onSuccess: () => {
      invalidate();
      setEditing(null);
      toast(t('admin.affiliates.saved'), 'success');
    },
  });

  const toggle = useMutation({
    mutationFn: (row: AdminAffiliate) => administration.updateAffiliate(row.userId, { isActive: !row.isActive }),
    onSuccess: () => {
      invalidate();
      toast(t('admin.affiliates.saved'), 'success');
    },
  });

  const openEdit = (row: AdminAffiliate) => {
    setEditing(row);
    setCommission(row.commissionPercent == null ? '' : String(row.commissionPercent));
    setActive(row.isActive);
    setNote(row.note ?? '');
  };

  const rows = affiliates.data?.data ?? [];

  return (
    <div className="animate-fade-up space-y-3">
      <div>
        <h1 className="text-[18px] font-bold">{t('admin.affiliates.title')}</h1>
        <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: rows.length, noun: arNoun(rows.length, 'result') })}</p>
      </div>

      <div className="card overflow-hidden">
        {affiliates.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : affiliates.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => affiliates.refetch()} />
          </div>
        ) : rows.length ? (
          <Table>
            <thead>
              <tr>
                <Th>{t('admin.affiliates.person')}</Th>
                <Th>{t('admin.affiliates.code')}</Th>
                <Th>{t('admin.affiliates.clicks')}</Th>
                <Th>{t('admin.affiliates.sales')}</Th>
                <Th>{t('admin.affiliates.net')}</Th>
                <Th>{t('admin.affiliates.rate')}</Th>
                <Th>{t('admin.affiliates.status')}</Th>
                <Th className="text-end">{t('admin.users.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const currency = row.commissions[0]?.currency ?? 'EGP';
                const net = row.commissions.reduce((sum, part) => sum + part.net, 0);
                return (
                  <tr key={row.userId}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Avatar name={row.userName} src={row.avatar} size={30} />
                        <div>
                          <div dir="auto" className="text-[12.5px] font-semibold text-ink">{row.userName}</div>
                          <div dir="ltr" className="text-[11px] text-ink-mute">{row.email}</div>
                        </div>
                      </div>
                    </Td>
                    <Td>
                      <span dir="ltr" className="num rounded-md bg-surface-2 px-2 py-0.5 text-[11.5px] font-semibold text-ink">
                        {row.code}
                      </span>
                    </Td>
                    <Td className="num text-[12.5px] text-ink-soft">{row.clicks}</Td>
                    <Td className="num text-[12.5px] text-ink-soft">{row.sales}</Td>
                    <Td>
                      <span className="num text-[12.5px] font-semibold text-ink">{money(net, currency)}</span>
                    </Td>
                    <Td className="num text-[12.5px] text-ink-soft">
                      {row.commissionPercent == null
                        ? t('admin.affiliates.programRate')
                        : t('admin.affiliates.percent', { value: row.commissionPercent })}
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Switch checked={row.isActive} onChange={() => toggle.mutate(row)} label={row.userName} />
                        <Badge tone={row.isActive ? 'success' : 'neutral'}>
                          {row.isActive ? t('admin.affiliates.on') : t('admin.affiliates.off')}
                        </Badge>
                      </div>
                    </Td>
                    <Td>
                      <div className="flex justify-end">
                        <Button variant="secondary" size="sm" onClick={() => openEdit(row)}>
                          {t('admin.affiliates.edit')}
                        </Button>
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        ) : (
          <div className="p-6">
            <EmptyState icon={<Share2 />} title={t('admin.affiliates.empty')} body={t('admin.affiliates.emptyHint')} />
          </div>
        )}
      </div>

      <p className="text-[11.5px] text-ink-mute">{t('admin.affiliates.note')}</p>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t('admin.affiliates.edit')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {editing ? (
            <div className="rounded-xl bg-surface-2 px-3 py-2 text-[12px] text-ink-soft">
              <span dir="auto" className="font-semibold text-ink">{editing.userName}</span> ·{' '}
              <span dir="ltr" className="num">{editing.code}</span> ·{' '}
              <span className="num">{formatDate(editing.createdAt, locale)}</span>
            </div>
          ) : null}
          <Field label={t('admin.affiliates.rate')} hint={t('admin.affiliates.rateHint')}>
            <Input
              inputMode="numeric"
              dir="ltr"
              placeholder={t('admin.affiliates.ratePlaceholder')}
              value={commission}
              onChange={(event) => setCommission(event.target.value.replace(/[^0-9.]/g, ''))}
            />
          </Field>
          <Field label={t('admin.affiliates.noteField')}>
            <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
          <div className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
            <span className="text-[12.5px] text-ink-soft">{t('admin.affiliates.status')}</span>
            <Switch checked={active} onChange={setActive} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
