import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { notifications as notificationsApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useUnreadCount } from '../lib/useUnread';
import { useI18n } from '../lib/i18n';
import { NotificationText } from './NotificationText';
import { relative } from '../lib/format';
import { cx } from './ui';

export function NotificationBell() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const unreadQuery = useUnreadCount(!!user);

  const list = useQuery({
    queryKey: ['notifications', 'bell'],
    queryFn: () => notificationsApi.list({ limit: 5 }),
    enabled: !!user,
    refetchInterval: 60_000,
  });

  const readAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const unread = unreadQuery.data ?? 0;
  const rows = list.data?.data ?? [];

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition hover:bg-surface hover:text-ink"
        aria-label={t('nav.notifications')}
      >
        <Bell size={18} />
        {unread > 0 ? (
          <span className="num absolute -top-0.5 end-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9.5px] font-bold text-white">
            {unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute end-0 top-11 z-40 w-[320px] overflow-hidden rounded-2xl border border-surface-line bg-white shadow-pop">
          <div className="flex items-center justify-between border-b border-surface-line px-3 py-2">
            <p className="text-[12.5px] font-semibold text-ink">{t('nav.notifications')}</p>
            {unread > 0 ? (
              <button
                type="button"
                onClick={() => readAll.mutate()}
                className="text-[11px] font-medium text-brand hover:underline"
              >
                {t('notifSettings.markAll')}
              </button>
            ) : null}
          </div>
          <ul className="max-h-[320px] overflow-auto">
            {rows.length ? (
              rows.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      if (item.data?.courseId) navigate(`/courses/${item.data.courseId}`);
                      else if (item.data?.orderId) navigate(`/orders/${item.data.orderId}`);
                      else navigate('/notifications');
                    }}
                    className={cx(
                      'flex w-full items-start gap-2 px-3 py-2 text-start transition hover:bg-surface/60',
                      !item.isRead && 'bg-brand-soft/30',
                    )}
                  >
                    {!item.isRead ? <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" /> : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-ink">
                        <NotificationText text={item.title} />
                      </span>
                      <span className="block truncate text-[11px] text-ink-mute">
                        <NotificationText text={item.message} />
                      </span>
                      <span className="block text-[10px] text-ink-faint">{relative(item.createdAt, locale)}</span>
                    </span>
                  </button>
                </li>
              ))
            ) : (
              <li className="px-3 py-6 text-center text-[12px] text-ink-mute">{t('common.empty')}</li>
            )}
          </ul>
          <Link
            to={user?.role === 'admin' ? '/admin/notifications' : '/notifications'}
            onClick={() => setOpen(false)}
            className="block border-t border-surface-line px-3 py-2 text-center text-[11.5px] font-medium text-brand hover:bg-surface/60"
          >
            {t('notifications.viewAll')}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
