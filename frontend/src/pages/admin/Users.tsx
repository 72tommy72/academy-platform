import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, ShieldOff, Users as UsersIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { administration, type User } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Pagination, Select, Skeleton, Table, Td, Textarea, Th, useToast } from '../../components/ui';
import { formatDate } from '../../lib/format';
import { arNoun } from '../../lib/plural';

export function AdminUsersPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [role, setRole] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [suspending, setSuspending] = useState<User | null>(null);
  const [reason, setReason] = useState('');

  const users = useQuery({
    queryKey: ['users', term, role, state, page],
    queryFn: () =>
      administration.users({
        search: term || undefined,
        role: role || undefined,
        suspended: state === 'suspended' ? true : state === 'active' ? false : undefined,
        deleted: state === 'deleted' ? true : state === 'active' ? false : undefined,
        page,
        limit: 12,
      }),
  });

  const suspend = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => administration.suspend(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      setSuspending(null);
      setReason('');
      toast(t('admin.users.suspend'), 'success');
    },
  });

  const unsuspend = useMutation({
    mutationFn: (id: string) => administration.unsuspend(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      toast(t('admin.users.unsuspend'), 'success');
    },
  });

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">{t('admin.users.title')}</h1>
          <p className="num text-[12.5px] text-ink-mute">{t('common.results', { count: users.data?.meta.total ?? 0, noun: arNoun(users.data?.meta.total ?? 0, 'result') })}</p>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setTerm(search.trim());
          }}
        >
          <div className="relative">
            <Search size={15} className="absolute inset-y-0 start-3 my-auto text-ink-faint" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('admin.users.search')}
              className="ps-9 !py-2 !text-[12.5px] sm:w-64"
            />
          </div>
          <Select value={role} onChange={(event) => { setRole(event.target.value); setPage(1); }} className="!w-auto !py-2 !text-[12.5px]">
            <option value="">{t('admin.users.filterRole')}</option>
            <option value="student">{t('admin.users.role.student')}</option>
            <option value="instructor">{t('admin.users.role.instructor')}</option>
            <option value="admin">{t('admin.users.role.admin')}</option>
          </Select>
          <Select
            value={state}
            onChange={(event) => {
              setState(event.target.value);
              setPage(1);
            }}
            className="!w-auto !py-2 !text-[12.5px]"
          >
            <option value="">{t('admin.users.status')}</option>
            <option value="active">{t('admin.users.filterActive')}</option>
            <option value="suspended">{t('admin.users.filterSuspended')}</option>
            <option value="deleted">{t('admin.users.filterDeleted')}</option>
          </Select>
        </form>
      </div>

      <div className="card mt-4 overflow-hidden">
        {users.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : users.isError ? (
          <div className="p-4">
            <ErrorState message={t('common.error')} onRetry={() => users.refetch()} />
          </div>
        ) : users.data?.data.length ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('admin.users.user')}</Th>
                  <Th>{t('admin.users.role')}</Th>
                  <Th>{t('admin.users.twoFactor')}</Th>
                  <Th>{t('admin.users.joined')}</Th>
                  <Th>{t('admin.users.lastLogin')}</Th>
                  <Th>{t('admin.users.status')}</Th>
                  <Th className="text-end">{t('admin.users.actions')}</Th>
                </tr>
              </thead>
              <tbody>
                {users.data.data.map((user) => (
                  <tr key={user.id} className="row-hover">
                    <Td>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={user.userName} src={user.avatar} size={30} />
                        <div className="min-w-0">
                          <Link
                            to={`/admin/users/${user.id}`}
                            className="block truncate text-[12.5px] font-medium text-ink hover:text-brand hover:underline"
                          >
                            {user.userName}
                          </Link>
                          <p className="truncate text-[11px] text-ink-faint" dir="ltr">
                            {user.email}
                          </p>
                        </div>
                      </div>
                    </Td>
                    <Td>
                      <Badge tone={user.role === 'admin' ? 'brand' : user.role === 'instructor' ? 'accent' : 'neutral'}>
                        {t(`admin.users.role.${user.role}` as 'admin.users.role.student')}
                      </Badge>
                    </Td>
                    <Td>
                      {user.twoFactorEnabledAt ? (
                        <Badge tone="success">{t('admin.users.twoFactorOn')}</Badge>
                      ) : (
                        <span className="text-[11.5px] text-ink-faint">{t('admin.users.twoFactorOff')}</span>
                      )}
                    </Td>
                    <Td className="text-[12px]">{formatDate(user.createdAt, locale)}</Td>
                    <Td className="text-[12px]">{user.lastLogin ? formatDate(user.lastLogin, locale) : t('admin.users.never')}</Td>
                    <Td>
                      {user.deletedAt ? (
                        <Badge tone="neutral">{t('admin.user.deletedState')}</Badge>
                      ) : user.suspendedAt ? (
                        <Badge tone="danger">{t('admin.users.status.suspended')}</Badge>
                      ) : user.isConfirmed ? (
                        <Badge tone="success">{t('admin.users.status.active')}</Badge>
                      ) : (
                        <Badge tone="warning">{t('admin.users.status.unverified')}</Badge>
                      )}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Link
                          to={`/admin/users/${user.id}`}
                          className="inline-flex items-center rounded-lg border border-surface-line px-2.5 py-1 text-[11.5px] font-medium text-ink-soft transition hover:bg-surface hover:text-ink"
                        >
                          {t('admin.user.profile')}
                        </Link>
                        {user.suspendedAt ? (
                          <Button variant="secondary" size="sm" loading={unsuspend.isPending} onClick={() => unsuspend.mutate(user.id)}>
                            {t('admin.users.unsuspend')}
                          </Button>
                        ) : (
                          <Button variant="secondary" size="sm" onClick={() => setSuspending(user)}>
                            <ShieldOff size={13} /> {t('admin.users.suspend')}
                          </Button>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="px-4 pb-3">
              <Pagination
                page={page}
                totalPages={users.data.meta.totalPages}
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
          <div className="p-4">
            <EmptyState icon={<UsersIcon />} title={t('admin.users.empty')} />
          </div>
        )}
      </div>

      <Modal
        open={!!suspending}
        onClose={() => setSuspending(null)}
        title={t('admin.users.suspend')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSuspending(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={suspend.isPending}
              onClick={() => suspending && suspend.mutate({ id: suspending.id, reason: reason.trim() })}
            >
              {t('admin.users.suspend')}
            </Button>
          </>
        }
      >
        <p dir="auto" className="mb-3 text-[13px] text-ink-soft">{suspending?.userName}</p>
        <Field label={t('admin.review.reason')}>
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
        </Field>
      </Modal>
    </div>
  );
}
