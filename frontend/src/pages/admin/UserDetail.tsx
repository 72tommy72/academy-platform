import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, KeyRound, Mail, ShieldAlert, ShieldOff, Trash2, Undo2, UserCog } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { administration, type Role, type User } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, Badge, Button, ErrorState, Field, Input, Modal, Select, Skeleton, Textarea, cx, useToast } from '../../components/ui';
import { MixedValue } from '../../components/ui';
import { formatDate } from '../../lib/format';

type Dialog = 'role' | 'reset2fa' | 'suspend' | 'email' | 'delete' | 'recover' | null;

export function AdminUserPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [dialog, setDialog] = useState<Dialog>(null);
  const [role, setRole] = useState<Role>('student');
  const [reason, setReason] = useState('');
  const [email, setEmail] = useState('');
  const [emailReason, setEmailReason] = useState('');

  const user = useQuery({
    queryKey: ['user', 'admin', id],
    queryFn: () => administration.user(id),
    enabled: !!id,
  });

  const done = (message: string) => {
    void queryClient.invalidateQueries({ queryKey: ['user', 'admin', id] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    setDialog(null);
    setReason('');
    setEmailReason('');
    toast(message, 'success');
  };

  const changeRole = useMutation({
    mutationFn: () => administration.changeRole(id, role),
    onSuccess: () => done(t('admin.user.saved')),
  });
  const reset2fa = useMutation({
    mutationFn: () => administration.resetTwoFactor(id),
    onSuccess: () => done(t('admin.user.saved')),
  });
  const suspend = useMutation({
    mutationFn: () => administration.suspend(id, reason.trim()),
    onSuccess: () => done(t('admin.users.suspend')),
  });
  const unsuspend = useMutation({
    mutationFn: () => administration.unsuspend(id),
    onSuccess: () => done(t('admin.users.unsuspend')),
  });
  const changeEmail = useMutation({
    mutationFn: () => administration.changeEmail(id, { email: email.trim(), reason: emailReason.trim() }),
    onSuccess: () => done(t('admin.user.saved')),
  });
  const remove = useMutation({
    mutationFn: () => administration.remove(id),
    onSuccess: () => done(t('admin.user.saved')),
  });
  const recover = useMutation({
    mutationFn: () => administration.recover(id),
    onSuccess: () => done(t('admin.user.saved')),
  });

  if (user.isLoading) return <Skeleton className="h-64 w-full" />;
  if (user.isError || !user.data) return <ErrorState message={t('admin.user.notFound')} onRetry={() => user.refetch()} />;

  const person: User = user.data;
  const state = person.deletedAt
    ? { label: t('admin.user.deletedState'), tone: 'neutral' as const }
    : person.suspendedAt
      ? { label: t('admin.user.suspendedState'), tone: 'danger' as const }
      : person.isConfirmed
        ? { label: t('admin.user.activeState'), tone: 'success' as const }
        : { label: t('admin.users.status.unverified'), tone: 'warning' as const };

  const open = (next: Dialog) => {
    setDialog(next);
    setReason(person.suspensionReason ?? '');
    setEmail(person.email);
    setEmailReason('');
    setRole(person.role);
  };

  return (
    <div className="animate-fade-up space-y-4">
      <Link to="/admin/users" className="inline-flex items-center gap-1 text-[12px] text-ink-mute hover:text-ink">
        <ArrowRight size={13} className="rtl:rotate-180" /> {t('admin.user.back')}
      </Link>

      <div className="card flex flex-wrap items-center gap-4 p-4">
        <Avatar name={person.userName} src={person.avatar} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[19px] font-bold text-ink">
              <MixedValue text={person.userName} />
            </h1>
            <Badge tone={person.role === 'admin' ? 'brand' : person.role === 'instructor' ? 'accent' : 'neutral'}>
              {t(`admin.users.role.${person.role}` as 'admin.users.role.student')}
            </Badge>
            <Badge tone={state.tone}>{state.label}</Badge>
          </div>
          <p dir="ltr" className="mt-0.5 truncate text-[12.5px] text-ink-soft">
            {person.email}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-x-6 gap-y-1 text-[11.5px]">
          <dt className="text-ink-faint">{t('admin.user.joined')}</dt>
          <dt className="text-ink-faint">{t('admin.user.lastLogin')}</dt>
          <dt className="text-ink-faint">{t('admin.user.status')}</dt>
          <dd className="num text-ink">{formatDate(person.createdAt, locale)}</dd>
          <dd className="num text-ink">{person.lastLogin ? formatDate(person.lastLogin, locale) : t('admin.users.never')}</dd>
          <dd className="text-ink">{state.label}</dd>
        </dl>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon={<UserCog size={15} />} title={t('admin.user.role')}>
          <p className="text-[12px] text-ink-mute">{t('admin.user.roleNote')}</p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[160px] flex-1">
              <Field label={t('admin.user.role')}>
                <Select value={role} onChange={(event) => setRole(event.target.value as Role)}>
                  <option value="student">{t('admin.users.role.student')}</option>
                  <option value="instructor">{t('admin.users.role.instructor')}</option>
                  <option value="admin">{t('admin.users.role.admin')}</option>
                </Select>
              </Field>
            </div>
            <Button variant="secondary" disabled={role === person.role} onClick={() => setDialog('role')}>
              {t('admin.user.changeRole')}
            </Button>
          </div>
        </Panel>

        <Panel icon={<KeyRound size={15} />} title={t('admin.user.security')}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12.5px] text-ink">{t('admin.user.twoFactor')}</span>
            {person.twoFactorEnabledAt ? (
              <Badge tone="success">{t('admin.user.on')}</Badge>
            ) : (
              <Badge tone="neutral">{t('admin.user.off')}</Badge>
            )}
          </div>
          <p className="mt-3 text-[12px] text-ink-mute">{t('admin.user.reset2faNote')}</p>
          <Button
            variant="secondary"
            className="mt-2"
            disabled={!person.twoFactorEnabledAt}
            onClick={() => setDialog('reset2fa')}
          >
            <KeyRound size={14} /> {t('admin.user.reset2fa')}
          </Button>
        </Panel>

        <Panel icon={<ShieldOff size={15} />} title={t('admin.user.suspension')}>
          {person.suspendedAt ? (
            <>
              <p className="num text-[12px] text-ink-mute">
                {t('admin.user.suspendedOn', { date: formatDate(person.suspendedAt, locale) })}
              </p>
              {person.suspensionReason ? (
                <p className="mt-1 rounded-lg bg-surface px-2.5 py-2 text-[12px] text-ink-soft">
                  <MixedValue text={person.suspensionReason} />
                </p>
              ) : null}
              <Button variant="secondary" className="mt-3" loading={unsuspend.isPending} onClick={() => unsuspend.mutate()}>
                <Undo2 size={14} /> {t('admin.users.unsuspend')}
              </Button>
            </>
          ) : (
            <>
              <p className="text-[12px] text-ink-mute">{t('admin.user.suspendNote')}</p>
              <Button variant="ghost" className="mt-3" onClick={() => open('suspend')}>
                <ShieldOff size={14} /> {t('admin.users.suspend')}
              </Button>
            </>
          )}
        </Panel>

        <Panel icon={<Mail size={15} />} title={t('admin.user.email')}>
          <p className="truncate text-[12.5px] text-ink">
            <span dir="ltr">{person.email}</span>
          </p>
          <p className="mt-2 text-[12px] text-ink-mute">{t('admin.user.emailNote')}</p>
          <Button variant="secondary" className="mt-2" onClick={() => open('email')}>
            <Mail size={14} /> {t('admin.user.changeEmail')}
          </Button>
        </Panel>

        <Panel icon={<ShieldAlert size={15} />} title={t('admin.user.danger')} tone="danger" className="lg:col-span-2">
          <div className="flex flex-wrap items-center gap-3">
            {person.deletedAt ? (
              <>
                <p className="flex-1 text-[12px] text-ink-mute">{t('admin.user.recoverNote')}</p>
                <Button variant="secondary" loading={recover.isPending} onClick={() => setDialog('recover')}>
                  <Undo2 size={14} /> {t('admin.user.recover')}
                </Button>
              </>
            ) : (
              <>
                <p className="flex-1 text-[12px] text-ink-mute">{t('admin.user.deleteNote')}</p>
                <Button variant="danger" onClick={() => setDialog('delete')}>
                  <Trash2 size={14} /> {t('admin.user.delete')}
                </Button>
              </>
            )}
          </div>
        </Panel>
      </div>

      <Link
        to="/admin/audit"
        className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand hover:underline"
      >
        {t('admin.user.audit')}
      </Link>

      <Modal
        open={dialog === 'role'}
        onClose={() => setDialog(null)}
        title={t('admin.user.changeRole')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={changeRole.isPending} onClick={() => changeRole.mutate()}>
              {t('admin.user.changeRole')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">
          {t(`admin.users.role.${person.role}` as 'admin.users.role.student')} →{' '}
          {t(`admin.users.role.${role}` as 'admin.users.role.student')}
        </p>
      </Modal>

      <Modal
        open={dialog === 'reset2fa'}
        onClose={() => setDialog(null)}
        title={t('admin.user.reset2fa')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={reset2fa.isPending} onClick={() => reset2fa.mutate()}>
              {t('admin.user.reset2fa')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">{t('admin.user.reset2faNote')}</p>
      </Modal>

      <Modal
        open={dialog === 'suspend'}
        onClose={() => setDialog(null)}
        title={t('admin.users.suspend')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={suspend.isPending}
              onClick={() => suspend.mutate()}
            >
              {t('admin.users.suspend')}
            </Button>
          </>
        }
      >
        <Field label={t('admin.user.suspendReason')}>
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
        </Field>
      </Modal>

      <Modal
        open={dialog === 'email'}
        onClose={() => setDialog(null)}
        title={t('admin.user.changeEmail')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!email.includes('@') || emailReason.trim().length < 5}
              loading={changeEmail.isPending}
              onClick={() => changeEmail.mutate()}
            >
              {t('admin.user.changeEmail')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('admin.user.newEmail')}>
            <Input dir="ltr" value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Field label={t('admin.user.emailReason')}>
            <Textarea value={emailReason} onChange={(event) => setEmailReason(event.target.value)} rows={2} />
          </Field>
          <p className="text-[11.5px] text-ink-mute">{t('admin.user.emailNote')}</p>
        </div>
      </Modal>

      <Modal
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title={t('admin.user.delete')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t('admin.user.delete')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">{t('admin.user.deleteNote')}</p>
      </Modal>

      <Modal
        open={dialog === 'recover'}
        onClose={() => setDialog(null)}
        title={t('admin.user.recover')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={recover.isPending} onClick={() => recover.mutate()}>
              {t('admin.user.recover')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">{t('admin.user.recoverNote')}</p>
      </Modal>
    </div>
  );
}

function Panel({
  icon,
  title,
  children,
  tone,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  tone?: 'danger';
  className?: string;
}) {
  return (
    <section className={cx('card p-4', tone === 'danger' && 'border-danger/30', className)}>
      <h2 className={cx('flex items-center gap-1.5 text-[13px] font-semibold', tone === 'danger' ? 'text-danger' : 'text-ink')}>
        {icon}
        {title}
      </h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}
