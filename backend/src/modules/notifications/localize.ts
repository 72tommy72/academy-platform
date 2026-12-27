import { Locale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translator';

/**
 * Notifications are stored in English (the source language) and shown in
 * the reader's language.
 */
export function localizeNotification<
  T extends { title: string; message: string },
>(notification: T, locale: Locale): T {
  if (locale === 'en') return notification;
  return {
    ...notification,
    title: translate(notification.title, locale),
    message: translate(notification.message, locale),
  };
}
