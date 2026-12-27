import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Laptop, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { account, type NotificationSettings } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  Modal,
  Skeleton,
  Switch,
  useToast,
} from '../../components/ui';
import { formatDateTime } from '../../lib/format';

function maskIp(ip: string | null) {
  if (!ip) return '—';
  const clean = ip.replace('::ffff:', '');
  const parts = clean.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return clean;
}

function deviceLabel(userAgent: string | null, deviceName: string | null, locale: 'ar' | 'en') {
  const ua = userAgent ?? '';
  const os = /iphone/i.test(ua)
    ? 'iPhone'
    : /ipad/i.test(ua)
      ? 'iPad'
      : /android/i.test(ua)
        ? 'Android'
        : /windows/i.test(ua)
          ? 'Windows'
          : /mac os|macintosh/i.test(ua)
            ? 'macOS'
            : /linux|x11/i.test(ua)
              ? 'Linux'
              : null;
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /opr\//i.test(ua)
      ? 'Opera'
      : /firefox/i.test(ua)
        ? 'Firefox'
        : /chrome|crios/i.test(ua)
          ? 'Chrome'
          : /safari/i.test(ua)
            ? 'Safari'
            : null;
  const join = locale === 'ar' ? ' على ' : ' on ';
  const derived = browser && os ? `${browser}${join}${os}` : browser || os || null;
  if (deviceName && (/\s/.test(deviceName) || /^[A-Z0-9]/.test(deviceName))) {
    return deviceName.replace(/\s+on\s+/i, join);
  }
  return derived || deviceName || 'Browser';
}

export function AdminSettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { user, reload } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(user?.userName ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);

  useEffect(() => {
    if (user) setName(user.userName);
  }, [user?.userName]);

  const settings = useQuery({ queryKey: ['notification-settings'], queryFn: () => account.settings() });
  const sessions = useQuery({ queryKey: ['auth-sessions'], queryFn: () => account.sessions() });

  const visibleSessions = useMemo(() => {
    const byDevice = new Map<string, (typeof sessions.data extends (infer T)[] | undefined ? T : never)>();
    for (const row of sessions.data ?? []) {
      const key = `${row.userAgent ?? ''}|${row.ip ?? ''}`;
      const kept = byDevice.get(key);
      if (!kept) {
        byDevice.set(key, row);
        continue;
      }
      const newer = new Date(row.lastUsedAt).getTime() > new Date(kept.lastUsedAt).getTime() ? row : kept;
      byDevice.set(key, { ...newer, current: newer.current || kept.current });
    }
    return [...byDevice.values()].sort((a, b) => {
      if (a.current !== b.current) return a.current ? -1 : 1;
      return new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime();
    });
  }, [sessions.data]);

  const saveProfile = useMutation({
    mutationFn: () => account.update({ userName: name.trim() }),
    onSuccess: async () => {
      await reload();
      toast(t('admin.settings.saved'), 'success');
    },
  });

  const uploadAvatar = useMutation({
    mutationFn: (file: File) => account.uploadAvatar(file),
    onSuccess: async () => {
      await reload();
      toast(t('admin.settings.saved'), 'success');
    },
  });

  const changePassword = useMutation({
    mutationFn: () => account.changePassword({ currentPassword: current, newPassword: next, confirmPassword: confirm }),
    onSuccess: () => {
      setCurrent('');
      setNext('');
      setConfirm('');
      toast(t('admin.settings.passwordChanged'), 'success');
    },
  });

  const recovery = useMutation({
    mutationFn: () => account.recoveryCodes(),
    onSuccess: (data) => setCodes(data.codes ?? []),
  });

  const toggle = (key: keyof NotificationSettings['push'], value: boolean) => {
    if (!settings.data) return;
    const body: NotificationSettings = { ...settings.data, push: { ...settings.data.push, [key]: value } };
    void account.saveSettings(body).then(() => queryClient.invalidateQueries({ queryKey: ['notification-settings'] }));
  };

  const endSession = useMutation({
    mutationFn: (id: string) => account.endSession(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] }),
  });

  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-ink">{t('admin.settings.title')}</h1>
        <p className="text-[12px] text-ink-soft">{t('admin.settings.subtitle')}</p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="text-[13px] font-bold text-ink">{t('admin.settings.profile')}</h2>
          <div className="mt-3 flex items-center gap-3">
            <Avatar name={user?.userName ?? '—'} size={52} />
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) uploadAvatar.mutate(file);
                }}
              />
              <Button variant="secondary" size="sm" loading={uploadAvatar.isPending} onClick={() => fileRef.current?.click()}>
                {t('admin.settings.changePhoto')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}>
                {locale === 'ar' ? 'English' : 'العربية'}
              </Button>
            </div>
          </div>
          <div className="mt-3">
            <Field label={t('admin.settings.name')}>
              <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
            </Field>
            <p className="mt-1 text-[11px] text-ink-faint" dir="ltr">
              {user?.email}
            </p>
            <Button
              className="mt-2"
              size="sm"
              loading={saveProfile.isPending}
              disabled={name.trim().length < 2}
              onClick={() => saveProfile.mutate()}
            >
              {t('common.save')}
            </Button>
          </div>
        </section>

        <section className="card p-4">
          <h2 className="flex items-center gap-2 text-[13px] font-bold text-ink">
            <ShieldCheck size={15} className="text-brand-dark" /> {t('admin.settings.security')}
          </h2>
          <div className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-surface px-3 py-2.5">
            <div>
              <p className="text-[12.5px] font-semibold text-ink">{t('admin.settings.twoFactor')}</p>
              <p className="text-[11.5px] text-ink-soft">{t('admin.settings.twoFactorRequired')}</p>
            </div>
            <Badge tone="success">{t('admin.settings.on')}</Badge>
          </div>
          <Button className="mt-2" variant="secondary" size="sm" loading={recovery.isPending} onClick={() => recovery.mutate()}>
            <KeyRound size={14} /> {t('admin.settings.newCodes')}
          </Button>

          <div className="mt-4 space-y-2">
            <p className="text-[12px] font-semibold text-ink">{t('admin.settings.password')}</p>
            <Field label={t('admin.settings.currentPassword')}>
              <Input type="password" value={current} onChange={(event) => setCurrent(event.target.value)} />
            </Field>
            <Field label={t('admin.settings.newPassword')}>
              <Input type="password" value={next} onChange={(event) => setNext(event.target.value)} />
            </Field>
            <Field label={t('admin.settings.confirmPassword')}>
              <Input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </Field>
            <Button
              size="sm"
              loading={changePassword.isPending}
              disabled={next.length < 8 || next !== confirm}
              onClick={() => changePassword.mutate()}
            >
              {t('admin.settings.changePassword')}
            </Button>
          </div>
        </section>

        <section className="card p-4">
          <h2 className="flex items-center gap-2 text-[13px] font-bold text-ink">
            <Laptop size={15} className="text-brand-dark" /> {t('instructor.settings.sessionsTitle')}
          </h2>
          <p className="mt-1 text-[11.5px] text-ink-soft">{t('instructor.settings.sessionsHint')}</p>
          {sessions.isLoading ? (
            <Skeleton className="mt-3 h-28 w-full" />
          ) : sessions.isError ? (
            <ErrorState onRetry={() => sessions.refetch()} retryLabel={t('common.retry')} />
          ) : (
            <ul className="mt-3 divide-y divide-surface-line">
              {visibleSessions.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-brand-dark">
                      {/iphone|android|mobile/i.test(row.userAgent ?? '') ? <Smartphone size={14} /> : <Laptop size={14} />}
                    </span>
                    <div>
                      <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                        {deviceLabel(row.userAgent, row.deviceName, locale)}
                        {row.current ? <Badge tone="brand">{t('instructor.settings.currentDevice')}</Badge> : null}
                      </p>
                      <p className="num text-[11px] text-ink-soft" dir="ltr">
                        {maskIp(row.ip)}
                      </p>
                      <p className="num text-[11px] text-ink-faint">{formatDateTime(row.lastUsedAt, locale)}</p>
                    </div>
                  </div>
                  {!row.current ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={endSession.isPending && endSession.variables === row.id}
                      onClick={() => endSession.mutate(row.id)}
                    >
                      <Trash2 size={14} /> {t('instructor.settings.endSession')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-4">
          <h2 className="text-[13px] font-bold text-ink">{t('admin.settings.notifications')}</h2>
          <p className="mt-1 text-[11.5px] text-ink-soft">{t('instructor.settings.notifPushHint')}</p>
          <div className="mt-2 space-y-1">
            {(['admin', 'courses', 'purchases', 'earnings'] as const).map((key) => (
              <div key={key} className="flex items-center justify-between gap-3 border-b border-surface-line py-2.5 last:border-0">
                <p className="text-[12.5px] text-ink">{t(`admin.settings.notif.${key}` as 'admin.settings.notif.admin')}</p>
                <Switch
                  checked={settings.data?.push[key] ?? false}
                  onChange={(value) => toggle(key, value)}
                  label={t(`admin.settings.notif.${key}` as 'admin.settings.notif.admin')}
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      <Modal
        open={!!codes}
        onClose={() => setCodes(null)}
        title={t('admin.settings.newCodes')}
        footer={<Button onClick={() => setCodes(null)}>{t('common.close')}</Button>}
      >
        <p className="text-[12px] text-ink-soft">{t('admin.settings.codesNote')}</p>
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {(codes ?? []).map((code) => (
            <li key={code} className="num rounded-lg bg-surface px-3 py-1.5 text-center text-[12.5px] tracking-wider" dir="ltr">
              {code}
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
