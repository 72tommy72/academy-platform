import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound, Laptop, LifeBuoy, Lock, Mail, ShieldCheck, Smartphone, Trash2, UserX } from 'lucide-react';
import { account, support, type NotificationSettings } from '../../lib/api';
import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  Select,
  Skeleton,
  Stars,
  Switch,
  Tabs,
  Modal,
  Textarea,
  cx,
  useToast,
} from '../../components/ui';
import { formatDateTime, num } from '../../lib/format';
import { arNoun } from '../../lib/plural';

type Tab = 'profile' | 'security' | 'notifications' | 'devices' | 'privacy';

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
  // A stored device name wins only when it reads like a real name, not a raw token such as "chrome".
  if (deviceName && (/\s/.test(deviceName) || /^[A-Z0-9]/.test(deviceName))) {
    return deviceName.replace(/\s+on\s+/i, join);
  }
  return derived || deviceName || 'Browser';
}

function maskIp(ip: string | null) {
  if (!ip) return '—';
  const clean = ip.replace('::ffff:', '');
  const parts = clean.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return clean;
}

export function InstructorSettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { user, reload } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('profile');
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [setupData, setSetupData] = useState<{ secret: string; otpauthUrl: string; qrCode?: string } | null>(null);
  const [codesOpen, setCodesOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [recoveryList, setRecoveryList] = useState<string[]>([]);

  const config = useQuery({ queryKey: ['app-config'], queryFn: () => support.config(), staleTime: 300_000 });

  const exportData = useMutation({
    mutationFn: () => support.exportMe(),
    onSuccess: () => toast(t('help.dataDone'), 'success'),
    onError: () => toast(t('help.dataFailed'), 'danger'),
  });

  const [name, setName] = useState(user?.userName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    setName(user.userName);
    setPhone(user.phone ?? '');
    setBio(user.bio ?? '');
  }, [user?.userName, user?.phone, user?.bio]);

  const profile = useQuery({
    queryKey: ['public-instructor', user?.id],
    queryFn: () => account.instructor(user!.id),
    enabled: !!user?.id,
  });

  const settings = useQuery({ queryKey: ['notification-settings'], queryFn: () => account.settings() });
  const sessions = useQuery({ queryKey: ['auth-sessions'], queryFn: () => account.sessions() });

  // Every sign-in opens a row, so the same browser and IP pile up. Show one row per browser profile, newest first.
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

  const save = useMutation({
    mutationFn: () =>
      account.update({
        userName: name.trim(),
        phone: phone.trim() === '' ? null : phone.trim(),
        bio: bio.trim() === '' ? null : bio.trim(),
      }),
    onSuccess: async () => {
      await reload();
      void queryClient.invalidateQueries({ queryKey: ['public-instructor'] });
      toast(t('instructor.settings.saved'), 'success');
    },
  });

  const uploadAvatar = useMutation({
    mutationFn: (file: File) => account.uploadAvatar(file),
    onSuccess: async () => {
      await reload();
      toast(t('instructor.settings.saved'), 'success');
    },
    onError: () => toast(t('instructor.settings.avatarFailed'), 'danger'),
  });

  const removeAvatar = useMutation({
    mutationFn: () => account.removeAvatar(),
    onSuccess: async () => {
      await reload();
    },
  });

  const changeLocale = useMutation({
    mutationFn: (next: 'ar' | 'en') => account.update({ locale: next }),
    onSuccess: async () => {
      await reload();
      toast(t('instructor.settings.saved'), 'success');
    },
  });

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const changePassword = useMutation({
    mutationFn: () =>
      account.changePassword({
        currentPassword: currentPassword || undefined,
        newPassword,
        confirmPassword,
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordError(null);
      toast(t('instructor.settings.passwordChanged'), 'success');
    },
    onError: (error: unknown) => setPasswordError(error instanceof Error ? error.message : String(error)),
  });

  const submitPassword = () => {
    if (newPassword !== confirmPassword) {
      setPasswordError(t('instructor.settings.passwordMismatch'));
      return;
    }
    setPasswordError(null);
    changePassword.mutate();
  };

  const endSession = useMutation({
    mutationFn: (id: string) => account.endSession(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth-sessions'] }),
  });

  const logoutAll = useMutation({
    mutationFn: () => account.logoutAll(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
      toast(t('instructor.settings.signedOutAll'), 'success');
    },
  });

  const [notif, setNotif] = useState<NotificationSettings | null>(null);
  useEffect(() => {
    if (settings.data) setNotif(settings.data);
  }, [settings.data]);

  const saveNotif = useMutation({
    mutationFn: (body: NotificationSettings) => account.saveSettings(body),
    onSuccess: (data) => {
      setNotif(data);
      toast(t('instructor.settings.notifSaved'), 'success');
    },
  });

  const toggleNotif = (group: 'push' | 'email', key: string, next: boolean) => {
    if (!notif) return;
    const draft: NotificationSettings = {
      push: { ...notif.push },
      email: { ...notif.email },
    };
    (draft[group] as Record<string, boolean>)[key] = next;
    setNotif(draft);
    saveNotif.mutate(draft);
  };

  if (!user) return null;

  const preview = profile.data;
  const previewName = name.trim() || user.userName;
  const previewBio = bio.trim();

  const startTwoFactor = useMutation({
    mutationFn: () => account.twoFactorSetup(twoFactorPassword),
    onSuccess: (data) => {
      setSetupData(data);
      setTwoFactorCode('');
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const enableTwoFactor = useMutation({
    mutationFn: () => account.twoFactorEnable({ code: twoFactorCode, password: twoFactorPassword }),
    onSuccess: (data) => {
      setRecoveryList(data.recoveryCodes ?? []);
      setCodesOpen(true);
      setSetupData(null);
      setTwoFactorCode('');
      setTwoFactorPassword('');
      toast(t('instructor.settings.twoFactorOn'), 'success');
      void reload();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const codes = useMutation({
    mutationFn: () => account.recoveryCodes(),
    onSuccess: (data) => {
      setRecoveryList(data.codes ?? []);
      setCodesOpen(true);
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  const disableTwoFactor = useMutation({
    mutationFn: () => account.twoFactorDisable({ password: twoFactorPassword, code: disableCode }),
    onSuccess: () => {
      setDisableOpen(false);
      setDisableCode('');
      setTwoFactorPassword('');
      toast(t('instructor.settings.twoFactorOff'), 'success');
      void reload();
    },
    onError: (error: Error) => toast(error.message, 'danger'),
  });

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t('instructor.settings.title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('instructor.settings.subtitle')}</p>
        </div>
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { value: 'profile', label: t('instructor.settings.tab.profile') },
            { value: 'security', label: t('instructor.settings.tab.security') },
            { value: 'notifications', label: t('instructor.settings.tab.notifications') },
            { value: 'devices', label: t('instructor.settings.tab.devices') },
            { value: 'privacy', label: t('instructor.settings.tab.privacy') },
          ]}
        />
      </header>

      {tab === 'profile' ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section className="card p-5">
            <div className="flex flex-wrap items-center gap-4">
              <Avatar name={previewName} src={user.avatar} size={72} />
              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">{t('instructor.settings.avatar')}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={uploadAvatar.isPending}
                    onClick={() => fileRef.current?.click()}
                  >
                    {t('instructor.settings.uploadPhoto')}
                  </Button>
                  {user.avatar ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={removeAvatar.isPending}
                      onClick={() => removeAvatar.mutate()}
                    >
                      {t('instructor.settings.removePhoto')}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-ink-soft">{t('instructor.settings.photoHint')}</p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) uploadAvatar.mutate(file);
                    event.target.value = '';
                  }}
                />
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Field label={t('instructor.settings.name')} hint={t('instructor.settings.nameHint')}>
                <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={50} />
              </Field>
              <Field label={t('instructor.settings.phone')} hint={t('instructor.settings.phoneHint')}>
                <Input
                  value={phone}
                  dir="ltr"
                  inputMode="tel"
                  placeholder="+20 100 000 0000"
                  onChange={(event) => setPhone(event.target.value)}
                />
              </Field>
              <Field label={t('instructor.settings.language')} hint={t('instructor.settings.languageHint')}>
                <Select
                  value={locale}
                  onChange={(event) => {
                    const next = event.target.value as 'ar' | 'en';
                    setLocale(next);
                    changeLocale.mutate(next);
                  }}
                >
                  <option value="ar">العربية</option>
                  <option value="en">English</option>
                </Select>
              </Field>
              <div className="hidden sm:block" />
              <div className="sm:col-span-2">
                <Field label={t('instructor.settings.bio')} hint={t('instructor.settings.bioHint')}>
                  <Textarea
                    className="bidi-plain min-h-[120px]"
                    value={bio}
                    maxLength={1000}
                    onChange={(event) => setBio(event.target.value)}
                  />
                </Field>
                <p className="mt-1 text-xs text-ink-soft num" dir="ltr" style={{ textAlign: 'end' }}>{`${bio.length} / 1000`}</p>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!name.trim()}>
                {t('instructor.settings.save')}
              </Button>
            </div>
          </section>

          <aside className="card overflow-hidden">
            <div className="border-b border-surface-line px-5 py-3">
              <p className="text-sm font-semibold text-ink">{t('instructor.settings.preview')}</p>
              <p className="text-xs text-ink-soft">{t('instructor.settings.previewHint')}</p>
            </div>
            <div className="bg-gradient-to-b from-brand-soft to-white p-5">
              <div className="flex items-center gap-3">
                <Avatar name={previewName} src={user.avatar} size={56} />
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-ink">{previewName}</p>
                  <div className="mt-1 flex items-center gap-2">
                    {preview ? <Stars value={preview.stats.rating} count={preview.stats.reviews} /> : null}
                  </div>
                </div>
              </div>
              <p className="bidi-plain mt-3 min-h-[42px] text-sm leading-6 text-ink-soft">
                {previewBio || preview?.bio || '—'}
              </p>
              {preview ? (
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    { label: t('instructor.settings.coursesCount', { count: num(preview.stats.courses), noun: arNoun(preview.stats.courses, 'course') }) },
                    { label: t('instructor.settings.studentsCount', { count: num(preview.stats.students), noun: arNoun(preview.stats.students, 'student') }) },
                    { label: t('instructor.settings.reviewsCount', { count: num(preview.stats.reviews), noun: arNoun(preview.stats.reviews, 'review') }) },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg bg-white px-2 py-2 ring-1 ring-inset ring-surface-line">
                      <p className="text-[11px] leading-4 text-ink-soft">{item.label}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <Skeleton className="mt-4 h-12 w-full" />
              )}
              <div className="mt-4 space-y-2">
                {(preview?.courses ?? []).slice(0, 2).map((course) => (
                  <div key={course.id} className="flex items-center gap-2 rounded-lg bg-white p-2 ring-1 ring-inset ring-surface-line">
                    <div className="grid h-9 w-12 shrink-0 place-items-center rounded-md bg-brand text-[13px] font-bold text-white">
                      {course.title.trim().charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p dir="auto" className="truncate text-xs font-semibold text-ink">{course.title}</p>
                      <p className="num text-[11px] text-ink-soft">
                        {t('instructor.settings.studentsCount', { count: num(course.studentsCount), noun: arNoun(course.studentsCount, 'student') })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      {tab === 'security' ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section className="card p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Mail size={18} className="text-brand-dark" />
                  <h2 className="text-base font-bold text-ink">{t('email.current')}</h2>
                  {user.isConfirmed ? <Badge tone="success">{t('email.verified')}</Badge> : null}
                </div>
                <p dir="ltr" className="mt-2 truncate text-sm text-ink">{user.email}</p>
              </div>
              <Link to="/profile/email">
                <Button variant="secondary" size="sm">{t('email.title')}</Button>
              </Link>
            </div>
          </section>
          <section className="card p-5">
            <div className="flex items-center gap-2">
              <KeyRound size={18} className="text-brand-dark" />
              <h2 className="text-base font-bold text-ink">{t('instructor.settings.passwordTitle')}</h2>
            </div>
            <p className="mt-1 text-xs text-ink-soft">{t('instructor.settings.passwordHint')}</p>
            <div className="mt-4 space-y-3">
              <Field label={t('instructor.settings.currentPassword')}>
                <Input
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
              </Field>
              <Field label={t('instructor.settings.newPassword')}>
                <Input
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
              </Field>
              <Field label={t('instructor.settings.confirmPassword')}>
                <Input
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  invalid={!!passwordError}
                />
              </Field>
              {passwordError ? <p className="text-xs font-medium text-danger">{passwordError}</p> : null}
              <div className="flex justify-end">
                <Button
                  onClick={submitPassword}
                  loading={changePassword.isPending}
                  disabled={!newPassword || !confirmPassword}
                >
                  {t('instructor.settings.changePassword')}
                </Button>
              </div>
            </div>
          </section>

          <div className="space-y-5">
            <section className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={18} className="text-brand-dark" />
                  <h2 className="text-base font-bold text-ink">{t('instructor.settings.twoFactorTitle')}</h2>
                </div>
                <Badge tone={user.twoFactorEnabledAt ? 'success' : 'neutral'}>
                  {user.twoFactorEnabledAt ? t('instructor.settings.twoFactorOn') : t('instructor.settings.twoFactorOff')}
                </Badge>
              </div>
              <p className="mt-2 text-xs leading-5 text-ink-soft">{t('instructor.settings.twoFactorHint')}</p>

              {!user.twoFactorEnabledAt ? (
                <div className="mt-3 space-y-2">
                  <Field label={t('instructor.settings.currentPassword')}>
                    <Input type="password" dir="ltr" value={twoFactorPassword} onChange={(event) => setTwoFactorPassword(event.target.value)} />
                  </Field>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={startTwoFactor.isPending}
                    disabled={!twoFactorPassword}
                    onClick={() => startTwoFactor.mutate()}
                  >
                    {t('instructor.settings.twoFactorStart')}
                  </Button>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" loading={codes.isPending} onClick={() => codes.mutate()}>
                      {t('instructor.settings.recoveryCodes')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDisableOpen(true)}>
                      {t('instructor.settings.twoFactorOffAction')}
                    </Button>
                  </div>
                </div>
              )}
            </section>

                        <section className="card p-5">
              <div className="flex items-center gap-2">
                <Lock size={18} className="text-brand-dark" />
                <h2 className="text-base font-bold text-ink">{t('instructor.settings.signOutEverywhere')}</h2>
              </div>
              <p className="mt-1 text-xs text-ink-soft">{t('instructor.settings.signOutHint')}</p>
              <div className="mt-4">
                <Button variant="secondary" onClick={() => logoutAll.mutate()} loading={logoutAll.isPending}>
                  {t('instructor.settings.signOutEverywhere')}
                </Button>
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {tab === 'notifications' ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {settings.isLoading || !notif ? (
            <Skeleton className="h-72 w-full" />
          ) : settings.isError ? (
            <ErrorState onRetry={() => settings.refetch()} retryLabel={t('common.retry')} />
          ) : (
            <>
              <section className="card p-5">
                <div className="flex items-center gap-2">
                  <Smartphone size={18} className="text-brand-dark" />
                  <h2 className="text-base font-bold text-ink">{t('instructor.settings.notifPushTitle')}</h2>
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-soft">{t('instructor.settings.notifPushHint')}</p>
                <div className="mt-4 space-y-1">
                  {(['courses', 'purchases', 'earnings', 'admin'] as const).map((key) => (
                    <div
                      key={key}
                      className="flex items-start justify-between gap-4 border-b border-surface-line py-3 last:border-0"
                    >
                      <p className="text-sm leading-6 text-ink">{t(`instructor.settings.notif.${key}`)}</p>
                      <Switch
                        checked={notif.push[key]}
                        onChange={(next) => toggleNotif('push', key, next)}
                        label={t(`instructor.settings.notif.${key}`)}
                      />
                    </div>
                  ))}
                </div>
              </section>

              <section className="card p-5">
                <div className="flex items-center gap-2">
                  <Mail size={18} className="text-brand-dark" />
                  <h2 className="text-base font-bold text-ink">{t('instructor.settings.notifEmailTitle')}</h2>
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-soft">{t('instructor.settings.notifEmailHint')}</p>
                <div className="mt-4 space-y-1">
                  {(['courses', 'purchases'] as const).map((key) => (
                    <div
                      key={key}
                      className="flex items-start justify-between gap-4 border-b border-surface-line py-3 last:border-0"
                    >
                      <p className="text-sm leading-6 text-ink">
                        {t(key === 'courses' ? 'instructor.settings.notif.emailCourses' : 'instructor.settings.notif.emailPurchases')}
                      </p>
                      <Switch
                        checked={notif.email[key]}
                        onChange={(next) => toggleNotif('email', key, next)}
                        label={key}
                      />
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      ) : null}

      {tab === 'devices' ? (
        <section className="card p-5">
          <div className="flex items-center gap-2">
            <Laptop size={18} className="text-brand-dark" />
            <h2 className="text-base font-bold text-ink">{t('instructor.settings.sessionsTitle')}</h2>
          </div>
          <p className="mt-1 text-xs text-ink-soft">{t('instructor.settings.sessionsHint')}</p>

          {sessions.isLoading ? (
            <Skeleton className="mt-4 h-40 w-full" />
          ) : sessions.isError ? (
            <ErrorState onRetry={() => sessions.refetch()} retryLabel={t('common.retry')} />
          ) : (
            <ul className="mt-4 divide-y divide-surface-line">
              {visibleSessions.map((session) => (
                <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-brand-dark">
                      {/iphone|android|mobile/i.test(session.userAgent ?? '') ? (
                        <Smartphone size={16} />
                      ) : (
                        <Laptop size={16} />
                      )}
                    </span>
                    <div>
                      <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                        {deviceLabel(session.userAgent, session.deviceName, locale)}
                        {session.current ? <Badge tone="brand">{t('instructor.settings.currentDevice')}</Badge> : null}
                      </p>
                      <p className="num mt-0.5 text-xs text-ink-soft" dir="ltr">
                        {maskIp(session.ip)}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-soft">
                        {t('instructor.settings.lastUsed', { when: formatDateTime(session.lastUsedAt, locale) })}
                        <span className="mx-1.5 text-surface-line">|</span>
                        {t('instructor.settings.signedInAt', { when: formatDateTime(session.createdAt, locale) })}
                      </p>
                    </div>
                  </div>
                  {!session.current ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={endSession.isPending && endSession.variables === session.id}
                      onClick={() => endSession.mutate(session.id)}
                    >
                      <Trash2 size={15} />
                      {t('instructor.settings.endSession')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {visibleSessions.length <= 1 ? (
            <p className={cx('mt-3 text-xs text-ink-soft')}>{t('instructor.settings.noSessions')}</p>
          ) : null}
        </section>
      ) : null}

      {tab === 'privacy' ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section className="card p-5">
            <div className="flex items-center gap-2">
              <Download size={18} className="text-brand-dark" />
              <h2 className="text-base font-bold text-ink">{t('help.dataTitle')}</h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-ink-soft">{t('help.dataBody')}</p>
            <div className="mt-4">
              <Button variant="secondary" loading={exportData.isPending} onClick={() => exportData.mutate()}>
                {t('help.dataButton')}
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-ink-faint">{t('help.dataLimit')}</p>
          </section>

          <section className="card p-5">
            <div className="flex items-center gap-2">
              <LifeBuoy size={18} className="text-brand-dark" />
              <h2 className="text-base font-bold text-ink">{t('instructor.settings.helpTitle')}</h2>
            </div>
            <ul className="mt-3 space-y-2">
              {config.data?.support.whatsapp ? (
                <li>
                  <a href={`https://wa.me/${config.data.support.whatsapp.replace(/[^0-9]/g, '')}`} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-lg bg-surface-soft px-3 py-2 text-xs text-ink">
                    <span>{t('help.whatsapp')}</span>
                    <span dir="ltr" className="num text-ink-mute">{config.data.support.whatsapp}</span>
                  </a>
                </li>
              ) : null}
              {config.data?.support.email ? (
                <li>
                  <a href={`mailto:${config.data.support.email}`} className="flex items-center justify-between rounded-lg bg-surface-soft px-3 py-2 text-xs text-ink">
                    <span>{t('help.email')}</span>
                    <span dir="ltr" className="text-ink-mute">{config.data.support.email}</span>
                  </a>
                </li>
              ) : null}
            </ul>
            <div className="mt-3 flex flex-wrap gap-3 text-xs">
              <Link to="/legal/terms" className="text-brand hover:underline">{t('help.terms')}</Link>
              <Link to="/legal/privacy" className="text-brand hover:underline">{t('help.privacy')}</Link>
              <Link to="/legal/refund" className="text-brand hover:underline">{t('help.refundPolicy')}</Link>
            </div>
          </section>

          <section className="card border-danger/30 p-5 lg:col-span-2">
            <div className="flex items-center gap-2">
              <UserX size={18} className="text-danger" />
              <h2 className="text-base font-bold text-danger">{t('instructor.settings.closeTitle')}</h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-ink-soft">{t('instructor.settings.closeBody')}</p>
            <p className="mt-2 text-xs leading-5 text-ink-soft">{t('instructor.settings.closeHow')}</p>
            <div className="mt-3">
              <Link to="/help">
                <Button variant="danger" size="sm">{t('refund.contactSupport')}</Button>
              </Link>
            </div>
          </section>
        </div>
      ) : null}

      <Modal open={Boolean(setupData)} onClose={() => setSetupData(null)} title={t('instructor.settings.twoFactorStart')}>
        <div className="space-y-3">
          <p className="text-xs leading-5 text-ink-soft">{t('instructor.settings.twoFactorScan')}</p>
          {setupData?.qrCode ? <img src={setupData.qrCode} alt="" className="mx-auto h-40 w-40" /> : null}
          <p dir="ltr" className="rounded-lg bg-surface-soft px-3 py-2 text-center text-[13px] font-semibold tracking-wider text-ink">
            {setupData?.secret}
          </p>
          <Field label={t('instructor.settings.twoFactorCode')}>
            <Input
              dir="ltr"
              inputMode="numeric"
              maxLength={6}
              value={twoFactorCode}
              onChange={(event) => setTwoFactorCode(event.target.value.replace(/[^0-9]/g, ''))}
              placeholder="000000"
            />
          </Field>
          <Button fullWidth loading={enableTwoFactor.isPending} disabled={twoFactorCode.length !== 6} onClick={() => enableTwoFactor.mutate()}>
            {t('instructor.settings.twoFactorConfirm')}
          </Button>
        </div>
      </Modal>

      <Modal open={codesOpen} onClose={() => setCodesOpen(false)} title={t('instructor.settings.recoveryCodes')}>
        <p className="text-xs leading-5 text-ink-soft">{t('instructor.settings.recoveryHint')}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {recoveryList.map((code) => (
            <span key={code} dir="ltr" className="num rounded-lg bg-surface-soft px-2 py-1.5 text-center text-[12.5px] text-ink">
              {code}
            </span>
          ))}
        </div>
      </Modal>

      <Modal open={disableOpen} onClose={() => setDisableOpen(false)} title={t('instructor.settings.twoFactorOffAction')}>
        <div className="space-y-3">
          <Field label={t('instructor.settings.currentPassword')}>
            <Input type="password" dir="ltr" value={twoFactorPassword} onChange={(event) => setTwoFactorPassword(event.target.value)} />
          </Field>
          <Field label={t('instructor.settings.twoFactorCode')}>
            <Input
              dir="ltr"
              inputMode="numeric"
              maxLength={6}
              value={disableCode}
              onChange={(event) => setDisableCode(event.target.value.replace(/[^0-9]/g, ''))}
              placeholder="000000"
            />
          </Field>
          <Button fullWidth variant="danger" loading={disableTwoFactor.isPending} onClick={() => disableTwoFactor.mutate()}>
            {t('instructor.settings.twoFactorOffAction')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
