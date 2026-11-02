// From Gitsune ae9906a `src/lib/notifications.ts`; differences: English comments, generic
// `source` (workspace, project, file…) instead of Gitsune's repository path.

/**
 * Notification centre: history of the errors and events of Baku. Pure functions, tested alone
 * (`notifications.test.ts`); the store is `src/store/notifications.ts`.
 */

export type NotificationKind = 'error' | 'warning' | 'info' | 'success';

export interface AppNotification {
  id: string;
  /** Last occurrence (ms). */
  at: number;
  kind: NotificationKind;
  /** Message shown (already translated). */
  title: string;
  /** Details: message of an engine error, output of a tool… */
  detail?: string;
  /** Code of an engine error (`not-found`, `io`…). */
  code?: string;
  /** What the notification is about (workspace, project, file), shown as is. */
  source?: string;
  /** Successive occurrences of the same message, merged. */
  count: number;
  read: boolean;
}

export type NewNotification = Omit<AppNotification, 'id' | 'at' | 'count' | 'read'>;

/** Notifications kept at most (the oldest ones are forgotten). */
export const MAX_NOTIFICATIONS = 300;

/** Identity of a message, to merge the repetitions. */
const identity = (n: NewNotification) =>
  JSON.stringify([n.kind, n.title, n.detail ?? null, n.code ?? null, n.source ?? null]);

/**
 * Adds a notification at the head of the history. The same message as the most recent one (an
 * error repeated at every reload) increments its counter instead of piling up.
 */
export function appendNotification(
  list: AppNotification[],
  entry: NewNotification,
  id: string,
  at: number,
  max = MAX_NOTIFICATIONS,
): AppNotification[] {
  const last = list[0];
  if (last && identity(last) === identity(entry)) {
    return [{ ...last, at, count: last.count + 1, read: false }, ...list.slice(1)];
  }
  return [{ ...entry, id, at, count: 1, read: false }, ...list].slice(0, max);
}

/** Full text of a notification (copy, log). */
export const notificationText = (n: Pick<AppNotification, 'title' | 'detail'>) =>
  n.detail ? `${n.title}\n${n.detail}` : n.title;

/**
 * Relative time of a notification ("5 minutes ago"), in the language of `locale`; the exact
 * date beyond a week.
 */
export function relativeTime(at: number, now: number, locale: string): string {
  const seconds = Math.round((at - now) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const abs = Math.abs(seconds);
  if (abs < 45) return format.format(0, 'second');
  if (abs < 3600) return format.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return format.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86_400) return format.format(Math.round(seconds / 86_400), 'day');
  return new Date(at).toLocaleDateString(locale, { dateStyle: 'medium' });
}
