// From Gitsune ae9906a `src/lib/notifications.ts`; differences: English comments, generic
// `source` (workspace, project, file…) instead of Gitsune's repository path; an action naming a
// registered command (Makeneko 08ae795 keeps a project and a log instead), filters by level, and
// read marks per entry (issue #68).

/**
 * Notification centre: history of the errors and events of Baku. Pure functions, tested alone
 * (`notifications.test.ts`); the store is `src/store/notifications.ts`.
 */

export type NotificationKind = 'error' | 'warning' | 'info' | 'success';

/** Levels, from the most to the least serious (filters of the centre). */
export const NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'error',
  'warning',
  'info',
  'success',
];

/**
 * Button of a notification: a dock panel to show, or a registered command (`lib/commands.ts`)
 * by its id, so that it survives a restart (a function would not be saved).
 */
export interface NotificationAction {
  /** Label shown (already translated). */
  label: string;
  /** Panel shown (`errors`, `tests`…). */
  panel?: string;
  /** Id of the command run (`updates.show`…), when there is no panel. */
  command?: string;
}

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
  /** Button: what to do about it (show the errors, the update…). */
  action?: NotificationAction;
  /** Successive occurrences of the same message, merged. */
  count: number;
  read: boolean;
}

export type NewNotification = Omit<AppNotification, 'id' | 'at' | 'count' | 'read'>;

/** Notifications kept at most (the oldest ones are forgotten). */
export const MAX_NOTIFICATIONS = 300;

/** Identity of a message, to merge the repetitions. */
const identity = (n: NewNotification) =>
  JSON.stringify([
    n.kind,
    n.title,
    n.detail ?? null,
    n.code ?? null,
    n.source ?? null,
    n.action?.panel ?? n.action?.command ?? null,
  ]);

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

/** Filter of the centre: every level, or one. */
export type NotificationFilter = 'all' | NotificationKind;

export const filterNotifications = (list: AppNotification[], filter: NotificationFilter) =>
  filter === 'all' ? list : list.filter((n) => n.kind === filter);

/** Number of notifications of each level (labels of the filters). */
export function countByKind(list: AppNotification[]): Record<NotificationKind, number> {
  const counts = { error: 0, warning: 0, info: 0, success: 0 };
  for (const n of list) counts[n.kind]++;
  return counts;
}

/** One notification marked as read (the same list when there is nothing to change). */
export function markRead(list: AppNotification[], id: string): AppNotification[] {
  return list.some((n) => n.id === id && !n.read)
    ? list.map((n) => (n.id === id ? { ...n, read: true } : n))
    : list;
}

/**
 * Notifications seen once the centre closes: information and successes are read; errors and
 * warnings stay unread until they are marked (or their action is run).
 */
export function markSeen(list: AppNotification[]): AppNotification[] {
  const seen = (n: AppNotification) => !n.read && (n.kind === 'info' || n.kind === 'success');
  return list.some(seen) ? list.map((n) => (seen(n) ? { ...n, read: true } : n)) : list;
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
