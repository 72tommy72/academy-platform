import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ScrollText } from 'lucide-react';
import { administration, type AuditEntry } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  EmptyState,
  ErrorState,
  Input,
  MixedValue,
  Pagination,
  Select,
  Skeleton,
  Table,
  Td,
  Th,
  cx,
} from '../../components/ui';
import { DateTimeField } from '../../components/DateTimeField';
import { formatDateTime } from '../../lib/format';
import { arNoun } from '../../lib/plural';

const TARGETS = ['', 'course', 'order', 'user', 'payout', 'review', 'question', 'answer', 'bundle', 'coupon', 'feature_flag', 'live_session', 'assignment_submission'];

/** Audit rows store a raw type token; the column reads in the page's language. */
const ACTIONS = [
  'affiliate.joined',
  'assignment.reviewed',
  'bundle.created',
  'category.created',
  'category.renamed',
  'category.deleted',
  'coupon.created',
  'course.approved',
  'course.rejected',
  'course.submitted',
  'home.featured_changed',
  'live_session.created',
  'order.created',
  'order.refunded',
  'payout.requested',
  'payout.started',
  'payout.paid',
  'payout.rejected',
  'plan.created',
  'plan.updated',
  'flag.updated',
  'flag.reset',
  'report.resolved',
  'refund.approved',
  'refund.rejected',
  'review.hidden',
  'user.role_changed',
  'user.email_changed',
  'user.deleted',
  'user.recovered',
];

function actionLabel(token: string, t: (key: never) => string) {
  const translate = t as unknown as (key: string) => string;
  return ACTIONS.includes(token) ? translate(`admin.audit.act.${token}`) : token.replace(/[._]/g, ' ');
}

function targetLabel(token: string, t: (key: never) => string) {
  const translate = t as unknown as (key: string) => string;
  return TARGETS.includes(token) && token ? translate(`admin.audit.target.${token}`) : token.replace(/_/g, ' ');
}

export function AdminAuditPage() {
  const { t, locale } = useI18n();
  const [action, setAction] = useState('');
  const [targetType, setTargetType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const logs = useQuery({
    queryKey: ['admin', 'audit', action, targetType, from, to, page],
    queryFn: () =>
      administration.auditLogs({
        action: action.trim() || undefined,
        targetType: targetType || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        limit: 20,
      }),
  });

  const rows = logs.data?.data ?? [];

  return (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.audit.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: logs.data?.meta.total ?? 0, noun: arNoun(logs.data?.meta.total ?? 0, 'result') })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
            placeholder={t('admin.audit.actionPlaceholder')}
            className="!w-56 !py-2 !text-[12.5px]"
            dir="ltr"
          />
          <Select
            value={targetType}
            onChange={(event) => {
              setTargetType(event.target.value);
              setPage(1);
            }}
            className="!w-auto !py-2 !text-[12.5px]"
          >
            {TARGETS.map((target) => (
              <option key={target || 'all'} value={target}>
                {target ? t(`admin.audit.target.${target}` as 'admin.audit.target.course') : t('admin.audit.allTargets')}
              </option>
            ))}
          </Select>
          <div className="w-[172px]">
            <DateTimeField
              dateOnly
              value={from}
              placeholder={t('admin.audit.from')}
              onChange={(next) => {
                setFrom(next);
                setPage(1);
              }}
            />
          </div>
          <div className="w-[172px]">
            <DateTimeField
              dateOnly
              value={to}
              placeholder={t('admin.audit.to')}
              onChange={(next) => {
                setTo(next);
                setPage(1);
              }}
            />
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        {logs.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : logs.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => logs.refetch()} />
          </div>
        ) : rows.length ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('admin.audit.time')}</Th>
                  <Th>{t('admin.audit.actor')}</Th>
                  <Th>{t('admin.audit.action')}</Th>
                  <Th>{t('admin.audit.target')}</Th>
                  <Th>{t('admin.audit.request')}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {rows.map((entry: AuditEntry) => (
                  <Fragment key={entry.id}>
                    <tr
                      className="row-hover cursor-pointer"
                      onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                    >
                      <Td className="num whitespace-nowrap text-[11.5px] text-ink-soft" dir="rtl">
                        {formatDateTime(entry.createdAt, locale)}
                      </Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          <Avatar name={entry.actor?.userName ?? entry.actorEmail ?? '—'} size={22} />
                          <div className="min-w-0">
                            <p className="truncate text-[12px] text-ink">
                              <MixedValue text={entry.actor?.userName ?? entry.actorEmail ?? '—'} />
                            </p>
                            {entry.actorRole ? (
                              <p className="text-[10.5px] text-ink-faint">
                                {t(`admin.users.role.${entry.actorRole}` as 'admin.users.role.student')}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <p className="text-[11.5px] text-ink">{actionLabel(entry.action, t)}</p>
                        <p dir="ltr" className="num mt-0.5 text-[10px] text-ink-faint">
                          {entry.action}
                        </p>
                      </Td>
                      <Td className="text-[11.5px]">
                        <p className="text-ink">{targetLabel(entry.targetType, t)}</p>
                        {entry.targetId ? (
                          <p className="num text-[10.5px] text-ink-faint" dir="ltr">
                            {entry.targetId.slice(0, 8)}
                          </p>
                        ) : null}
                      </Td>
                      <Td className="num text-[10.5px] text-ink-faint" dir="ltr">
                        {entry.requestId ? entry.requestId.slice(0, 8) : '—'}
                      </Td>
                      <Td>
                        <ChevronDown
                          size={14}
                          className={cx('text-ink-faint transition', expanded === entry.id && 'rotate-180')}
                        />
                      </Td>
                    </tr>
                    {expanded === entry.id ? (
                      <tr>
                        <td colSpan={6} className="bg-surface/60 px-3 py-2">
                          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] text-ink-mute">
                            <span>
                              {t('admin.audit.ip')}:{' '}
                              <span dir="ltr" className="num text-ink-soft">
                                {entry.ip?.replace('::ffff:', '') ?? '—'}
                              </span>
                            </span>
                            <span>
                              {t('admin.audit.request')}:{' '}
                              <span dir="ltr" className="num text-ink-soft">
                                {entry.requestId ?? '—'}
                              </span>
                            </span>
                            <span>
                              {t('admin.audit.action')}:{' '}
                              <span className="text-ink-soft">{actionLabel(entry.action, t)}</span>{' '}
                              <span dir="ltr" className="num text-ink-faint">
                                {entry.action}
                              </span>
                            </span>
                            {entry.targetId ? (
                              <span>
                                {t('admin.audit.target')}:{' '}
                                <span dir="ltr" className="num text-ink-soft">
                                  {entry.targetId}
                                </span>
                              </span>
                            ) : null}
                          </div>
                          <pre dir="ltr" className="mt-2 max-h-56 overflow-auto rounded-lg bg-white p-3 text-[11px] leading-relaxed text-ink-soft">
{JSON.stringify(entry.metadata ?? {}, null, 2)}
                          </pre>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </Table>
            <div className="px-4 pb-3">
              <Pagination
                page={page}
                totalPages={logs.data?.meta.totalPages ?? 1}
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
            <EmptyState icon={<ScrollText />} title={t('admin.audit.empty')} body={t('admin.audit.emptyHint')} />
          </div>
        )}
      </div>
    </div>
  );
}
