import { useQuery } from '@tanstack/react-query';
import { notifications as notificationsApi } from './api';

/**
 * The one unread count the bell badge and the notifications page both read,
 * so a badge can never contradict the list next to it.
 */
export function useUnreadCount(enabled = true) {
  return useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => notificationsApi.list({ limit: 1 }),
    select: (data) => data.unreadCount ?? 0,
    enabled,
    staleTime: 10_000,
    refetchInterval: 60_000,
  });
}
