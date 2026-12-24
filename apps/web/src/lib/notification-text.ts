'use client';

import { useTranslations } from 'next-intl';
import type { Notification } from '@akechi/contracts';

/**
 * Render a notification's text at READ time from its `kind` + `params` (E11.7).
 *
 * This is the point of storing structured params instead of English prose: the inbox
 * follows the reader's live locale, and a copy fix reaches notifications written months
 * ago. The server-rendered `title`/`body` on the row stay as the fallback for anything
 * this catalog can't render — rows written before E11.7 (no params), or a kind the
 * server knows and the client doesn't yet (a mid-deploy skew). Falling back to a real
 * server-rendered sentence beats showing a raw message key.
 *
 * Keys are dash-separated because next-intl nests on dots: `learn.enrollment.created`
 * would be read as four levels of nesting, not one key.
 */

export type NotificationTextInput = Pick<Notification, 'kind' | 'params' | 'title' | 'body'>;
export interface NotificationText {
  title: string;
  body: string | null;
}

/** The minimal slice of next-intl's translator this needs — also what tests fake. */
export interface Translator {
  has: (key: string) => boolean;
  (key: string, values?: Record<string, string>): string;
}

/**
 * Pure so the fallback rules are testable without a React renderer: params present AND
 * a template for the key → render it; anything else → the server's stored snapshot.
 */
export function notificationText(item: NotificationTextInput, t: Translator): NotificationText {
  const key = item.kind.replaceAll('.', '-');
  const params = item.params ?? undefined;

  return {
    title: params && t.has(`${key}.title`) ? t(`${key}.title`, params) : item.title,
    body: params && t.has(`${key}.body`) ? t(`${key}.body`, params) : (item.body ?? null),
  };
}

export function useNotificationText(): (item: NotificationTextInput) => NotificationText {
  const t = useTranslations('notificationTemplates');
  return (item) => notificationText(item, t as Translator);
}
