import { useState } from 'react';
import { ArrowUpRight, BarChart3, BookOpen, ClipboardCheck, CreditCard, Flag, FolderTree, GraduationCap, Layers, LayoutDashboard, LogOut, Megaphone, Menu, MessageCircle, Receipt, ScrollText, Settings, Share2, Star, RotateCcw, ToggleLeft, Users, Video, Wallet, X } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { NotificationBell } from '../components/NotificationBell';
import { Avatar, Button, cx } from '../components/ui';
import { LocaleSwitch } from '../components/LocaleSwitch';

type NavItem = {
  to: string;
  key: 'console.dashboard' | 'console.courses' | 'console.review' | 'console.users' | 'console.submissions' | 'console.live' | 'console.analytics' | 'console.bundles' | 'console.earnings' | 'console.questions' | 'console.reviews' | 'console.refunds' | 'console.home' | 'console.settings' | 'console.announcements' | 'console.orders' | 'console.audit' | 'console.payouts' | 'console.reports' | 'console.flags' | 'console.categories' | 'console.plans' | 'console.affiliates';
  icon: typeof LayoutDashboard;
  end?: boolean;
};

const instructorNav: NavItem[] = [
  { to: '/instructor', key: 'console.dashboard', icon: LayoutDashboard, end: true },
  { to: '/instructor/courses', key: 'console.courses', icon: BookOpen },
  { to: '/instructor/submissions', key: 'console.submissions', icon: ClipboardCheck },
  { to: '/instructor/live', key: 'console.live', icon: Video },
  { to: '/instructor/analytics', key: 'console.analytics', icon: BarChart3 },
  { to: '/instructor/bundles', key: 'console.bundles', icon: Layers },
  { to: '/instructor/earnings', key: 'console.earnings', icon: Wallet },
  { to: '/instructor/reviews', key: 'console.reviews', icon: Star },
  { to: '/instructor/questions', key: 'console.questions', icon: MessageCircle },
  { to: '/instructor/announcements', key: 'console.announcements', icon: Megaphone },
  { to: '/instructor/settings', key: 'console.settings', icon: Settings },
];

const adminNav: NavItem[] = [
  { to: '/admin', key: 'console.dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/review', key: 'console.review', icon: ClipboardCheck },
  { to: '/admin/users', key: 'console.users', icon: Users },
  { to: '/admin/orders', key: 'console.orders', icon: Receipt },
  { to: '/admin/refunds', key: 'console.refunds', icon: RotateCcw },
  { to: '/admin/home/banners', key: 'console.home', icon: LayoutDashboard },
  { to: '/admin/payouts', key: 'console.payouts', icon: Wallet },
  { to: '/admin/reports', key: 'console.reports', icon: Flag },
  { to: '/admin/flags', key: 'console.flags', icon: ToggleLeft },
  { to: '/admin/categories', key: 'console.categories', icon: FolderTree },
  { to: '/admin/plans', key: 'console.plans', icon: CreditCard },
  { to: '/admin/affiliates', key: 'console.affiliates', icon: Share2 },
  { to: '/admin/audit', key: 'console.audit', icon: ScrollText },
  { to: '/admin/settings', key: 'console.settings', icon: Settings },
];

export function ConsoleShell({ kind, titleKey }: { kind: 'instructor' | 'admin'; titleKey: 'console.instructorTitle' | 'console.adminTitle' }) {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const nav = kind === 'admin' ? adminNav : instructorNav;

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link to="/" className="flex items-center gap-2 px-1 text-brand">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
          <GraduationCap size={19} />
        </span>
        <span className="leading-tight">
          <span className="block text-[15px] font-bold text-ink">{t('app.name')}</span>
          <span className="block text-[11px] font-medium text-ink-mute">{t(titleKey)}</span>
        </span>
      </Link>

      <nav className="flex flex-1 flex-col gap-1">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cx(
                'flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition',
                isActive ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-surface hover:text-ink',
              )
            }
          >
            <item.icon size={17} />
            {t(item.key)}
          </NavLink>
        ))}
        <Link
          to="/"
          className="mt-2 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium text-ink-mute transition hover:bg-surface hover:text-ink"
        >
          <ArrowUpRight size={17} />
          {t('nav.switchToStudent')}
        </Link>
      </nav>

      <div className="rounded-xl bg-surface p-3">
        <div className="flex items-center gap-2">
          <Avatar name={user?.userName ?? '?'} size={32} />
          <div className="min-w-0">
            <p dir="auto" className="truncate text-[13px] font-semibold text-ink">{user?.userName}</p>
            <p className="truncate text-[11.5px] text-ink-mute">{user?.email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void signOut().then(() => navigate('/'))}
          className="mt-2.5 flex w-full items-center gap-1.5 text-[12px] font-medium text-ink-mute transition hover:text-danger"
        >
          <LogOut size={13} /> {t('nav.signOut')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-surface">
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-surface-line bg-white lg:block">{sidebar}</aside>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute inset-y-0 start-0 w-72 bg-white shadow-pop">
            <button type="button" className="absolute end-2 top-2 p-2 text-ink-mute" onClick={() => setOpen(false)} aria-label={t('common.close')}>
              <X size={18} />
            </button>
            {sidebar}
          </div>
        </div>
      ) : null}

      <div className="lg:ps-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-surface-line bg-white px-4">
          <Button variant="ghost" size="sm" className="!h-10 !w-10 !px-0 lg:hidden" aria-label={t('common.menu')} onClick={() => setOpen(true)}>
            <Menu size={19} />
          </Button>
          <h1 className="text-[15px] font-semibold text-ink">{t(titleKey)}</h1>
          <div className="ms-auto flex items-center gap-1">
            <LocaleSwitch compact />
            <NotificationBell />
            <Avatar name={user?.userName ?? '?'} size={32} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
