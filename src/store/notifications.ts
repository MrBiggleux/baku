// From Gitsune ae9906a `src/store/notifications.ts`; differences: English comments, persisted
// under `baku.notifications`; `markRead` and `markSeen` (issue #68).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { runCommand } from '../lib/commands';
import {
  appendNotification,
  markRead,
  markSeen,
  type AppNotification,
  type NewNotification,
  type NotificationAction,
} from '../lib/notifications';
import { isPanelId } from '../lib/panels';
import { useLayout } from './layout';

interface NotificationsState {
  items: AppNotification[];
  add: (entry: NewNotification) => void;
  markAllRead: () => void;
  markRead: (id: string) => void;
  /** The centre closes: information and successes become read (see `markSeen`). */
  markSeen: () => void;
  remove: (id: string) => void;
  clear: () => void;
}

let counter = 0;

/**
 * History of the notifications, kept from one session to the next (bounded, see
 * `MAX_NOTIFICATIONS`). Fed by `notify` and the operations with progress (`store/toasts.ts`),
 * read in the notification centre (components/NotificationCenter.tsx).
 */
export const useNotifications = create<NotificationsState>()(
  persist(
    (set) => ({
      items: [],
      add: (entry) =>
        set((s) => ({
          items: appendNotification(
            s.items,
            entry,
            `n${Date.now().toString(36)}${++counter}`,
            Date.now(),
          ),
        })),
      // React tip: returning the same state object (`s`) when nothing changes avoids notifying
      // the subscribers, hence a render for nothing.
      markAllRead: () =>
        set((s) =>
          s.items.some((n) => !n.read) ? { items: s.items.map((n) => ({ ...n, read: true })) } : s,
        ),
      markRead: (id) => set((s) => ({ items: markRead(s.items, id) })),
      markSeen: () => set((s) => ({ items: markSeen(s.items) })),
      remove: (id) => set((s) => ({ items: s.items.filter((n) => n.id !== id) })),
      clear: () => set({ items: [] }),
    }),
    { name: 'baku.notifications', version: 1 },
  ),
);

/** Runs the button of a notification (or of its toast): shows its panel, or runs its command. */
export function runNotificationAction(action: NotificationAction) {
  if (action.panel && isPanelId(action.panel)) useLayout.getState().show(action.panel);
  else if (action.command) runCommand(action.command);
}
