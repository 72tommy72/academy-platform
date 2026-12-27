import { useQuery } from '@tanstack/react-query';
import { NotificationBell } from '../components/NotificationBell';
import { GraduationCap, Heart, Home, LogOut, Radio, Search as SearchIcon, ShoppingCart, User as UserIcon, BookOpen } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { commerce, notifications } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Avatar, Badge, Button, cx } from '../components/ui';
import { LocaleSwitch } from '../components/LocaleSwitch';

const tabs = [
  { to: '/', key: 'nav.home', icon: Home, end: true },
  { to: '/search', key: 'nav.search', icon: SearchIcon },
  { to: '/my-learning', key: 'nav.learning', icon: BookOpen },
  { to: '/live', key: 'nav.live', icon: Radio },
  { to: '/profile', key: 'nav.profile', icon: UserIcon },
] as const;

export function useCartCount() {
  const { user } = useAuth();
  const { data } = useQuery({ queryKey: ['cart'], queryFn: commerce.cart, enabled: !!user });
  return data?.count ?? 0;
}

export function useUnread() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => notifications.list({ limit: 1 }),
    enabled: !!user,
  });
  return data?.unreadCount ?? 0;
}

export function StudentShell() {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const cartCount = useCartCount();

  return (
    <div className="min-h-dvh bg-surface">
      <header className="sticky top-0 z-40 border-b border-surface-line bg-white">
        <div className="mx-auto flex h-16 w-full max-w-[1680px] items-center gap-3 px-4 sm:px-6 lg:px-10">
          <Link to="/" className="flex items-center gap-2 text-brand">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
              <GraduationCap size={19} />
            </span>
            <span className="text-[17px] font-bold text-ink">{t('app.name')}</span>
          </Link>

          <nav className="ms-4 hidden items-center gap-1 md:flex">
            {tabs.slice(0, 3).map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={'end' in tab ? tab.end : false}
                className={({ isActive }) =>
                  cx(
                    'rounded-pill px-3.5 py-2 text-[13.5px] font-medium transition',
                    isActive ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-surface hover:text-ink',
                  )
                }
              >
                {t(tab.key)}
              </NavLink>
            ))}
          </nav>

          <div className="ms-auto flex items-center gap-1">
            <LocaleSwitch compact />
            {user ? (
              <>
                <Link to="/wishlist" className="hidden sm:block">
                  <Button variant="ghost" size="sm" className="!h-10 !w-10 !px-0" aria-label={t('nav.wishlist')}>
                    <Heart size={18} />
                  </Button>
                </Link>
                <Link to="/cart" className="relative">
                  <Button variant="ghost" size="sm" className="!h-10 !w-10 !px-0" aria-label={t('nav.cart')}>
                    <ShoppingCart size={18} />
                  </Button>
                  {cartCount > 0 ? (
                    <span className="num absolute -end-0.5 -top-0.5 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white" style={{ height: 18 }}>
                      {cartCount}
                    </span>
                  ) : null}
                </Link>
                <div className="hidden sm:block">
                  <NotificationBell />
                </div>
                <Link to="/profile" className="ms-1">
                  <Avatar name={user.userName} size={34} />
                </Link>
                <Button variant="ghost" size="sm" className="hidden !h-10 !w-10 !px-0 md:inline-flex" aria-label={t('nav.signOut')} onClick={() => void signOut().then(() => navigate('/'))}>
                  <LogOut size={17} />
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link to="/login">
                  <Button variant="ghost" size="sm">
                    {t('nav.signIn')}
                  </Button>
                </Link>
                <Link to="/signup" className="hidden sm:block">
                  <Button size="sm">{t('nav.signUp')}</Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1680px] px-4 pb-28 pt-5 sm:px-6 md:pb-12 lg:px-10">
        <Outlet />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-surface-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        <div className="flex items-stretch justify-between px-2">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={'end' in tab ? tab.end : false}
              className={({ isActive }) =>
                cx('flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium transition', isActive ? 'text-brand' : 'text-ink-faint')
              }
            >
              {({ isActive }) => (
                <>
                  <tab.icon size={20} strokeWidth={isActive ? 2.3 : 1.8} />
                  <span>{t(tab.key)}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const tone = status === 'paid' || status === 'published' ? 'success' : status === 'pending' || status === 'pending_review' ? 'warning' : status === 'failed' || status === 'rejected' ? 'danger' : 'neutral';
  return <Badge tone={tone}>{t(`orders.status.${status}` as 'orders.status.paid')}</Badge>;
}
