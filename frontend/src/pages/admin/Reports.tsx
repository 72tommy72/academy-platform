import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, ShieldAlert, Trash2, X } from 'lucide-react';
import { administration, type AdminReport } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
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
import { formatDateTime } from '../../lib/format';
import { arNoun } from '../../lib/plural';

type Action = 'dismiss' | 'remove_content' | 'suspend_user';

const TARGET_KEYS = ['course', 'review', 'question', 'answer', 'user'] as const;

function targetLabel(token: string, t: (key: never) => string) {
  const translate = t as unknown as (key: string) => string;
  return (TARGET_KEYS as readonly string[]).includes(token)
    ? translate(`admin.reports.target.${token}`)
    : token.replace(/_/g, ' ');
}

export function AdminReportsPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminReport | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState('');

  const queue = useQuery({
    queryKey: ['admin', 'reports', status, page],
    queryFn: () => administration.reports({ status, page, limit: 20 }),
  });

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: Action }) =>
      administration.resolveReport(id, { action, note: note.trim() || undefined }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] });
      void queryClient.invalidateQueries({ queryKey: ['dash', 'admin'] });
      setAction(null);
      setSelected(null);
      setNote('');
      toast(t('admin.reports.resolved'), 'success');
    },
  });

  const rows = queue.data?.data ?? [];

  return (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.reports.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: queue.data?.meta.total ?? 0, noun: arNoun(queue.data?.meta.total ?? 0, 'result') })}</p>
        </div>
        <Tabs
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
          items={[
            { value: 'open', label: t('admin.reports.tab.open') },
            { value: 'resolved', label: t('admin.reports.tab.resolved') },
            { value: 'dismissed', label: t('admin.reports.tab.dismissed') },
          ]}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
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
                    <Th>{t('admin.reports.item')}</Th>
                    <Th>{t('admin.reports.reason')}</Th>
                    <Th>{t('admin.reports.reporter')}</Th>
                    <Th>{t('admin.reports.reportedAt')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((report) => (
                    <tr key={report.id} className="row-hover cursor-pointer" onClick={() => setSelected(report)}>
                      <Td>
                        <p className="text-[12.5px] text-ink">{targetLabel(report.targetType, t)}</p>
                        <p className="line-clamp-1 text-[11px] text-ink-faint">
                          <MixedValue text={(report.target?.summary as string) ?? report.targetId.slice(0, 8)} />
                        </p>
                      </Td>
                      <Td className="max-w-[240px]">
                        <p className="line-clamp-2 text-[11.5px] text-ink-soft">
                          <MixedValue text={report.reason} />
                        </p>
                      </Td>
                      <Td className="text-[12px] text-ink-soft">
                        <MixedValue text={report.reporter?.userName ?? '—'} />
                      </Td>
                      <Td className="num whitespace-nowrap text-[11.5px] text-ink-soft">
                        {formatDateTime(report.createdAt, locale)}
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
              <EmptyState
                icon={<Flag />}
                title={t('admin.reports.empty')}
                body={t('admin.reports.emptyHint')}
              />
            </div>
          )}
        </div>

        <aside className="card h-fit p-4">
          {!selected ? (
            <p className="py-10 text-center text-[12.5px] text-ink-mute">
              {rows.length ? t('admin.reports.pick') : t('admin.reports.pickEmpty')}
            </p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] text-ink-faint">{t('admin.reports.item')}</p>
                  <p className="text-[13px] font-semibold text-ink">{targetLabel(selected.targetType, t)}</p>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="rounded-lg p-1 text-ink-mute hover:bg-surface">
                  <X size={15} />
                </button>
              </div>

              <p className="mt-2 rounded-xl bg-surface px-3 py-2 text-[12px] text-ink-soft">
                <MixedValue text={(selected.target?.summary as string) ?? t('admin.reports.gone')} />
              </p>
              <p className="mt-2 text-[11.5px] text-ink-mute">
                {t('admin.reports.reason')}: <MixedValue text={selected.reason} />
              </p>

              <div className="mt-3 space-y-2">
                <Button variant="secondary" className="w-full" onClick={() => setAction('dismiss')}>
                  {t('admin.reports.dismiss')}
                </Button>
                <Button variant="danger" className="w-full" onClick={() => setAction('remove_content')}>
                  <Trash2 size={14} /> {t('admin.reports.remove')}
                </Button>
                <Button variant="danger" className="w-full" onClick={() => setAction('suspend_user')}>
                  <ShieldAlert size={14} /> {t('admin.reports.suspendAuthor')}
                </Button>
              </div>
              <p className="mt-2 text-[11px] text-ink-faint">{t('admin.reports.closesAll')}</p>
            </>
          )}
        </aside>
      </div>

      <Modal
        open={!!action}
        onClose={() => setAction(null)}
        title={
          action === 'dismiss'
            ? t('admin.reports.dismiss')
            : action === 'remove_content'
              ? t('admin.reports.remove')
              : t('admin.reports.suspendAuthor')
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setAction(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={action === 'dismiss' ? 'primary' : 'danger'}
              loading={resolve.isPending}
              onClick={() => selected && action && resolve.mutate({ id: selected.id, action })}
            >
              {t('admin.reports.confirm')}
            </Button>
          </>
        }
      >
        <Field
          label={t('admin.reports.note')}
          hint={action === 'suspend_user' ? t('admin.reports.noteSuspension') : t('admin.reports.noteHint')}
        >
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
        </Field>
      </Modal>
    </div>
  );
}
