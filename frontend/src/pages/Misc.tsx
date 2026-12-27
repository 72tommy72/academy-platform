import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Bell, BookOpen, CalendarClock, Camera, CheckCircle2, ClipboardCheck, Image as ImageIcon, LogOut, MailCheck, Megaphone, MessageSquare, Percent, Radio, Receipt, Settings, ShieldCheck, Star, Trash2, UserPlus, Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, account, auth as authApi, catalog, learning, notifications as notificationsApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useUnreadCount } from '../lib/useUnread';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, MixedValue, Sheet, Skeleton, Switch, cx, useToast } from '../components/ui';
import { LocaleSwitch } from '../components/LocaleSwitch';
import { NotificationText } from '../components/NotificationText';
import { formatDate, formatDateTime, num, relative } from '../lib/format';

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [step, setStep] = useState<'email' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const request = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await authApi.forgot(email.trim());
      setStep('reset');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t('auth.reset.mismatch'));
      return;
    }
    setBusy(true);
    try {
      await authApi.resetPassword({
        email: email.trim(),
        code: code.trim(),
        newPassword: password,
        confirmPassword: confirm,
      });
      setStep('done');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 ? t('auth.reset.error') : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="card p-6">
        <h1 className="text-[20px]">{step === 'email' ? t('auth.forgot') : t('auth.reset.title')}</h1>

        {step === 'email' ? (
          <p className="mt-1 text-[13px] text-ink-mute">{t('auth.reset.sent')}</p>
        ) : step === 'reset' ? (
          <p dir="auto" className="mt-1 text-[13px] text-ink-mute">
            {t('auth.reset.subtitle', { email: email.trim() })}
          </p>
        ) : null}

        {error ? (
          <div className="mt-4 rounded-xl bg-danger-soft px-3.5 py-3 text-[13px] text-danger" role="alert">
            {error}
          </div>
        ) : null}

        {step === 'email' ? (
          <form className="mt-4 space-y-4" onSubmit={request}>
            <Field label={t('auth.email')} htmlFor="reset-email">
              <Input
                id="reset-email"
                type="email"
                dir="ltr"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </Field>
            <Button type="submit" fullWidth size="lg" loading={busy}>
              {t('common.next')}
            </Button>
          </form>
        ) : step === 'reset' ? (
          <form className="mt-4 space-y-4" onSubmit={submit}>
            <Field label={t('auth.reset.code')} htmlFor="reset-code">
              <Input
                id="reset-code"
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="123456"
                required
              />
            </Field>
            <Field label={t('auth.reset.newPassword')} htmlFor="reset-password">
              <Input
                id="reset-password"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </Field>
            <Field label={t('auth.reset.confirm')} htmlFor="reset-confirm">
              <Input
                id="reset-confirm"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                required
              />
            </Field>
            <Button type="submit" fullWidth size="lg" loading={busy}>
              {t('auth.reset.cta')}
            </Button>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl bg-success-soft px-4 py-3 text-[13px] text-success">{t('auth.reset.done')}</div>
            <Link to="/login" className="block">
              <Button fullWidth size="lg">{t('auth.reset.doneCta')}</Button>
            </Link>
          </div>
        )}

        {step !== 'done' ? (
          <Link to="/login" className="mt-4 block text-center text-[12.5px] font-medium text-brand hover:underline">
            {t('auth.checkEmail.cta')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function SettingRow({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-surface-line px-3.5 py-3 last:border-0">
      <div className="min-w-0">
        <p dir="auto" className="text-[13px] font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-mute">{hint}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

function NotificationSettingsPanel() {
  const { t } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery({ queryKey: ['notification-settings'], queryFn: () => account.settings(), enabled: !!user });

  const save = useMutation({
    mutationFn: (next: { push: Record<string, boolean>; email: Record<string, boolean> }) =>
      account.saveSettings(next as never),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notification-settings'] });
      toast(t('notifSettings.saved'), 'success');
    },
  });

  const data = settings.data;
  const showsEarnings = user?.role === 'instructor' || user?.role === 'admin';
  const showsAdmin = user?.role === 'admin';

  const patch = (kind: 'push' | 'email', key: string, value: boolean) => {
    if (!data) return;
    const next = { push: { ...data.push }, email: { ...data.email } };
    (next[kind] as Record<string, boolean>)[key] = value;
    save.mutate(next);
  };

  if (settings.isLoading) return <Skeleton className="h-64 w-full" />;
  if (settings.isError || !data) {
    return <ErrorState message={t('common.error')} onRetry={() => settings.refetch()} />;
  }

  return (
    <div className="space-y-3">
      <section className="card overflow-hidden">
        <div className="border-b border-surface-line px-3.5 py-2.5">
          <h2 className="text-[13.5px] font-semibold text-ink">{t('notifSettings.push')}</h2>
          <p className="text-[11px] text-ink-mute">{t('notifSettings.pushHint')}</p>
        </div>
        <SettingRow
          title={t('notifSettings.courses')}
          hint={t('notifSettings.coursesHint')}
          checked={data.push.courses}
          onChange={(value) => patch('push', 'courses', value)}
        />
        <SettingRow
          title={t('notifSettings.purchases')}
          hint={t('notifSettings.purchasesHint')}
          checked={data.push.purchases}
          onChange={(value) => patch('push', 'purchases', value)}
        />
        {showsEarnings ? (
          <SettingRow
            title={t('notifSettings.earnings')}
            hint={t('notifSettings.earningsHint')}
            checked={data.push.earnings}
            onChange={(value) => patch('push', 'earnings', value)}
          />
        ) : null}
        {showsAdmin ? (
          <SettingRow
            title={t('notifSettings.admin')}
            hint={t('notifSettings.adminHint')}
            checked={data.push.admin}
            onChange={(value) => patch('push', 'admin', value)}
          />
        ) : null}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-surface-line px-3.5 py-2.5">
          <h2 className="text-[13.5px] font-semibold text-ink">{t('notifSettings.email')}</h2>
          <p className="text-[11px] text-ink-mute">{t('notifSettings.emailHint')}</p>
        </div>
        <SettingRow
          title={t('notifSettings.emailCourses')}
          hint={t('notifSettings.emailCoursesHint')}
          checked={data.email.courses}
          onChange={(value) => patch('email', 'courses', value)}
        />
        <SettingRow
          title={t('notifSettings.emailPurchases')}
          hint={t('notifSettings.emailPurchasesHint')}
          checked={data.email.purchases}
          onChange={(value) => patch('email', 'purchases', value)}
        />
      </section>

      <div className="rounded-card border border-surface-line bg-surface/60 p-3.5">
        <p className="text-[11.5px] leading-relaxed text-ink-soft">{t('notifSettings.keep')}</p>
      </div>
    </div>
  );
}

export function NotificationsPage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const list = useQuery({ queryKey: ['notifications', 'page'], queryFn: () => notificationsApi.list({ limit: 30 }), enabled: !!user });
  const unreadCount = useUnreadCount(!!user).data ?? 0;
  const readAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => notificationsApi.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast(t('notifications.deleted'), 'success');
    },
  });

  const all = list.data?.data ?? [];
  const rows = filter === 'unread' ? all.filter((item) => !item.isRead) : all;

  const groups = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const weekAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
    const buckets = [
      { key: 'today', label: t('notifications.today'), items: [] as typeof all },
      { key: 'week', label: t('notifications.thisWeek'), items: [] as typeof all },
      { key: 'earlier', label: t('notifications.earlier'), items: [] as typeof all },
    ];
    for (const item of rows) {
      const created = new Date(item.createdAt);
      if (created >= startOfToday) buckets[0].items.push(item);
      else if (created >= weekAgo) buckets[1].items.push(item);
      else buckets[2].items.push(item);
    }
    return buckets.filter((bucket) => bucket.items.length);
  }, [rows, t]);

  const iconFor = (type: string | undefined) => {
    if (!type) return Bell;
    if (type.includes('question') || type.includes('answer')) return MessageSquare;
    if (type.includes('assignment')) return ClipboardCheck;
    if (type.includes('enroll') || type.includes('student')) return UserPlus;
    if (type.includes('payout') || type.includes('earning')) return Wallet;
    if (type.includes('review')) return Star;
    if (type.includes('announce')) return Megaphone;
    if (type.includes('order') || type.includes('purchase') || type.includes('refund')) return Receipt;
    if (type.includes('approved') || type.includes('certificate')) return CheckCircle2;
    return Bell;
  };

  // Where a notification takes you: the queue it belongs to, for the signed-in role.
  const routeFor = (type: string | undefined) => {
    if (!type) return null;
    const isAdmin = user?.role === 'admin';
    if (type.includes('order') || type.includes('refund') || type.includes('purchase')) {
      return isAdmin ? '/admin/orders' : '/orders';
    }
    if (type.includes('payout')) return isAdmin ? '/admin/payouts' : '/instructor/earnings';
    if (type.includes('report')) return isAdmin ? '/admin/reports' : null;
    if (type.includes('course_review') || type.includes('course_submitted')) return isAdmin ? '/admin/review' : null;
    if (type.includes('assignment')) return isAdmin ? null : '/instructor/assignments';
    if (type.includes('question') || type.includes('answer')) return isAdmin ? null : '/instructor/questions';
    if (type.includes('announce')) return isAdmin ? null : '/instructor/announcements';
    if (type.includes('review')) return isAdmin ? null : '/instructor/reviews';
    if (type.includes('live')) return isAdmin ? null : '/live';
    if (type.includes('enroll') || type.includes('student')) return isAdmin ? '/admin/users' : '/instructor/students';
    return null;
  };

  return (
    <div className="animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[20px]">{t('nav.notifications')}</h1>
        <div className="flex items-center gap-2">
          <Link
            to="/notifications/allow"
            aria-label={t('notifSettings.title')}
            className="rounded-xl p-2 text-ink-mute transition hover:bg-surface hover:text-ink"
          >
            <Settings size={16} />
          </Link>
          {unreadCount ? (
            <Button variant="secondary" size="sm" loading={readAll.isPending} onClick={() => readAll.mutate()}>
              {t('notifSettings.markAll')}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 inline-flex rounded-xl bg-surface p-0.5">
        {(['all', 'unread'] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={
              filter === value
                ? 'rounded-[10px] bg-white px-3 py-1.5 text-[12px] font-semibold text-ink shadow-sm'
                : 'rounded-[10px] px-3 py-1.5 text-[12px] text-ink-mute'
            }
          >
            {value === 'all' ? t('notifications.all') : t('notifications.unread')}
            {value === 'unread' && unreadCount ? (
              <span className="num ms-1 text-[10.5px] text-brand">{unreadCount}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="mt-3 space-y-4">
        {list.isLoading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)
        ) : list.isError ? (
          <ErrorState message={t('common.error')} onRetry={() => list.refetch()} />
        ) : groups.length ? (
          groups.map((group) => (
            <section key={group.key}>
              <h2 className="mb-1.5 text-[11.5px] font-semibold text-ink-faint">{group.label}</h2>
              <div className="space-y-2">
                {group.items.map((item) => {
                  const Icon = iconFor(item.data?.type);
                  return (
                    <div
                      key={item.id}
                      role={routeFor(item.data?.type) ? 'button' : undefined}
                      tabIndex={routeFor(item.data?.type) ? 0 : undefined}
                      onClick={() => {
                        const to = routeFor(item.data?.type);
                        if (!to) return;
                        if (!item.isRead) notificationsApi.markRead(item.id).catch(() => undefined);
                        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
                        navigate(to);
                      }}
                      className={cx(
                        'card flex items-start gap-3 p-3.5',
                        !item.isRead && 'border-brand/30 bg-brand-soft/30',
                        routeFor(item.data?.type) && 'cursor-pointer hover:border-brand/40',
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand shadow-sm">
                        <Icon size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-ink">
                          <NotificationText text={item.title} />
                        </p>
                        <p className="text-[12.5px] leading-relaxed text-ink-soft">
                          <NotificationText text={item.message} />
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-faint">{relative(item.createdAt, locale)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        {!item.isRead ? <span className="h-2 w-2 rounded-full bg-brand" /> : null}
                        <button
                          type="button"
                          aria-label={t('notifications.delete')}
                          onClick={() => remove.mutate(item.id)}
                          className="rounded-lg p-1.5 text-ink-faint transition hover:bg-surface hover:text-danger"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        ) : (
          <EmptyState icon={<Bell />} title={filter === 'unread' ? t('notifications.noUnread') : t('common.empty')} />
        )}
      </div>

      <div className="mt-6">
        <h2 className="mb-2 text-[15px] font-semibold">{t('notifSettings.title')}</h2>
        <NotificationSettingsPanel />
      </div>
    </div>
  );
}

export function LivePage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const sessions = useQuery({
    queryKey: ['live', 'mine', 'page'],
    queryFn: () => catalog.myLiveSessions(),
    enabled: !!user,
  });

  return (
    <div className="animate-fade-up">
      <h1 className="text-[20px]">{t('nav.live')}</h1>
      <div className="mt-4 space-y-2">
        {sessions.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : sessions.data?.data.length ? (
          sessions.data.data.map((session) => (
            <div key={session.id} className="card flex items-center gap-3 p-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-danger-soft text-danger">
                <Radio size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <p dir="auto" className="text-[13.5px] font-semibold text-ink">{session.title}</p>
                <p className="flex items-center gap-1.5 text-[12px] text-ink-mute">
                  <CalendarClock size={12} /> {formatDateTime(session.startsAt, locale)}
                </p>
              </div>
              <Badge tone={session.status === 'live' ? 'danger' : 'neutral'}>{session.status}</Badge>
            </div>
          ))
        ) : (
          <EmptyState icon={<Radio />} title={t('common.empty')} body={t('home.empty.body')} />
        )}
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { t, locale } = useI18n();
  const { user, signOut, reload } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const enrollments = useQuery({ queryKey: ['enrollments', 'profile'], queryFn: () => learning.myEnrollments({ limit: 100 }), enabled: !!user });

  const [photoOpen, setPhotoOpen] = useState(false);
  const [photo, setPhoto] = useState<{ src: string; name: string; size: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const upload = useMutation({
    mutationFn: (file: File) => account.uploadAvatar(file),
    onSuccess: async () => {
      await reload();
      setPhotoOpen(false);
      setPhoto(null);
      setSource(null);
      setZoom(1);
      toast(t('profile.photoSaved'), 'success');
    },
    onError: () => toast(t('profile.photoFailed'), 'danger'),
  });

  const removePhoto = useMutation({
    mutationFn: () => account.removeAvatar(),
    onSuccess: async () => {
      await reload();
      setPhotoOpen(false);
      toast(t('profile.photoSaved'), 'success');
    },
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    const size = 240;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    const base = Math.max(size / source.width, size / source.height);
    const scale = base * zoom;
    const width = source.width * scale;
    const height = source.height * scale;
    ctx.drawImage(source, (size - width) / 2, (size - height) / 2, width, height);
    ctx.restore();
  }, [source, zoom]);

  const pickFile = (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast(t('profile.photoTooLarge'), 'danger');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const image = new Image();
      image.onload = () => {
        setSource(image);
        setPhoto({ src, name: file.name, size: file.size });
        setZoom(1);
      };
      image.src = src;
    };
    reader.readAsDataURL(file);
  };

  const confirmPhoto = () => {
    if (!source) return;
    const canvas = document.createElement('canvas');
    const size = 512;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const base = Math.max(size / source.width, size / source.height);
    const scale = base * zoom;
    const width = source.width * scale;
    const height = source.height * scale;
    ctx.drawImage(source, (size - width) / 2, (size - height) / 2, width, height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      upload.mutate(new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.9);
  };

  if (!user) return null;

  const rows = [
    { to: '/my-learning', label: t('learning.title'), icon: BookOpen },
    { to: '/orders', label: t('orders.title'), icon: Receipt },
    { to: '/notifications', label: t('nav.notifications'), icon: Bell },
    { to: '/profile/devices', label: t('devices.title'), icon: ShieldCheck },
    { to: '/certificates', label: t('certificates.title'), icon: Award },
    { to: '/affiliate', label: t('affiliate.title'), icon: Percent },
  ];

  return (
    <div className="animate-fade-up">
      <div className="card flex items-center gap-4 p-4">
        <button
          type="button"
          onClick={() => setPhotoOpen(true)}
          className="relative shrink-0 rounded-full ring-2 ring-brand/20 transition hover:ring-brand/50"
          aria-label={t('profile.changePhoto')}
        >
          <Avatar name={user.userName} src={user.avatar} size={64} />
          <span className="absolute -bottom-0.5 -end-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-brand text-white shadow-sm">
            <Camera size={11} />
          </span>
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[18px]">
            <MixedValue text={user.userName} />
          </h1>
          <p className="truncate text-[12.5px] text-ink-mute">
            <span dir="ltr">{user.email}</span>
          </p>
          <div className="mt-1 flex items-center gap-2">
            <Badge tone="brand">{t(`admin.users.role.${user.role}` as 'admin.users.role.student')}</Badge>
            {user.isConfirmed ? (
              <Badge tone="success">
                <ShieldCheck size={11} /> {t('admin.users.status.active')}
              </Badge>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="card p-3 text-center">
          <p className="num text-[18px] font-bold text-ink">{num(enrollments.data?.meta.total ?? 0)}</p>
          <p className="text-[11px] text-ink-mute">{t('learning.title')}</p>
        </div>
        <div className="card p-3 text-center">
          <p className="num text-[18px] font-bold text-ink">
            {num(enrollments.data?.data.filter((item) => item.completed).length ?? 0)}
          </p>
          <p className="text-[11px] text-ink-mute">{t('learning.completed')}</p>
        </div>
        <div className="card p-3 text-center">
          <p className="num text-[18px] font-bold text-ink">
            {num(enrollments.data?.data.filter((item) => item.certificate).length ?? 0)}
          </p>
          <p className="text-[11px] text-ink-mute">{t('learning.certificate')}</p>
        </div>
      </div>

      <div className="card mt-3 divide-y divide-surface-line">
        {rows.map((row) => (
          <Link key={row.to} to={row.to} className="flex items-center gap-3 px-4 py-3 transition hover:bg-surface/60">
            <row.icon size={16} className="text-ink-mute" />
            <span className="flex-1 text-[13px] text-ink">{row.label}</span>
            <span className="text-ink-faint">›</span>
          </Link>
        ))}
        {(user.role === 'instructor' || user.role === 'admin') && (
          <Link to={user.role === 'admin' ? '/admin' : '/instructor'} className="flex items-center gap-3 px-4 py-3 transition hover:bg-surface/60">
            <Award size={16} className="text-ink-mute" />
            <span className="flex-1 text-[13px] text-ink">{user.role === 'admin' ? t('admin.title') : t('instructor.title')}</span>
            <span className="text-ink-faint">›</span>
          </Link>
        )}
      </div>

      <div className="card mt-3 flex items-center justify-between px-4 py-3">
        <span className="text-[13px] text-ink-soft">{t('auth.preferredLanguage')}</span>
        <LocaleSwitch />
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          pickFile(event.target.files?.[0] ?? null);
          event.target.value = '';
        }}
      />

      <Sheet
        open={photoOpen}
        onClose={() => {
          setPhotoOpen(false);
          setPhoto(null);
          setSource(null);
        }}
        title={photo ? t('profile.cropTitle') : t('profile.changePhoto')}
        footer={
          photo ? (
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setPhoto(null)}>
                {t('common.back')}
              </Button>
              <Button className="flex-1" loading={upload.isPending} onClick={confirmPhoto}>
                {t('profile.usePhoto')}
              </Button>
            </div>
          ) : undefined
        }
      >
        {photo ? (
          <div className="flex flex-col items-center">
            <canvas ref={canvasRef} className="h-[240px] w-[240px] rounded-full border border-surface-line" />
            <div className="mt-4 flex w-full items-center gap-3">
              <span className="text-[11px] text-ink-mute">{t('profile.zoom')}</span>
              <button
                type="button"
                className="h-7 w-7 rounded-lg border border-surface-line text-[15px] leading-none text-ink-soft"
                onClick={() => setZoom((value) => Math.max(1, Number((value - 0.1).toFixed(2))))}
              >
                −
              </button>
              <div className="h-1.5 flex-1 rounded-full bg-surface">
                <div className="h-1.5 rounded-full bg-brand" style={{ width: `${((zoom - 1) / 2) * 100}%` }} />
              </div>
              <button
                type="button"
                className="h-7 w-7 rounded-lg border border-surface-line text-[15px] leading-none text-ink-soft"
                onClick={() => setZoom((value) => Math.min(3, Number((value + 0.1).toFixed(2))))}
              >
                +
              </button>
            </div>
            <p className="mt-3 text-center text-[11px] text-ink-faint">{t('profile.photoHint')}</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-[13px] text-ink hover:bg-surface"
              onClick={() => fileRef.current?.click()}
            >
              <Camera size={16} className="text-ink-mute" /> {t('profile.takePhoto')}
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-[13px] text-ink hover:bg-surface"
              onClick={() => fileRef.current?.click()}
            >
              <ImageIcon size={16} className="text-ink-mute" /> {t('profile.fromLibrary')}
            </button>
            {user.avatar ? (
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-[13px] text-danger hover:bg-danger-soft"
                onClick={() => removePhoto.mutate()}
              >
                <Trash2 size={16} /> {t('profile.removePhoto')}
              </button>
            ) : null}
            <p className="px-3 pt-1 text-[11px] text-ink-faint">{t('profile.photoHint')}</p>
          </div>
        )}
      </Sheet>

      <div className="mt-3">
        <Button
          variant="secondary"
          fullWidth
          onClick={() =>
            void signOut().then(() => {
              toast(t('nav.signOut'), 'success');
              navigate('/');
            })
          }
        >
          <LogOut size={15} /> {t('nav.signOut')}
        </Button>
        <p className="mt-3 text-center text-[11px] text-ink-faint">
          {t('profile.memberSince', { date: formatDate(user.createdAt, locale) })}
        </p>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="num text-5xl font-bold text-brand">404</p>
      <p className="mt-2 text-[14px] text-ink-soft">{t('error.notFound')}</p>
      <Link to="/" className="mt-4 inline-block">
        <Button>{t('nav.home')}</Button>
      </Link>
    </div>
  );
}

export function MailSentNotice({ email }: { email: string }) {
  const { t } = useI18n();
  return (
    <div className="card p-6 text-center">
      <MailCheck className="mx-auto text-success" />
      <p className="mt-2 text-[13px] text-ink-mute">{t('auth.checkEmail.body', { email })}</p>
    </div>
  );
}

export function useApiErrorText(error: unknown) {
  const { t } = useI18n();
  return error instanceof ApiError ? error.message : t('error.generic');
}
