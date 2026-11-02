// From Gitsune ae9906a `src/lib/notifications.test.ts`; differences: English, generic `source`,
// relative times.
import { describe, expect, it } from 'vitest';
import {
  appendNotification,
  notificationText,
  relativeTime,
  type AppNotification,
} from './notifications';

describe('notification centre', () => {
  it('adds at the head, merges repetitions and bounds the history', () => {
    let list: AppNotification[] = [];
    const error = { kind: 'error' as const, title: 'Build failed', code: 'io', source: 'Api' };
    list = appendNotification(list, error, 'a', 1);
    list = appendNotification(list, error, 'b', 2);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'a', at: 2, count: 2, read: false });
    // Same message, another source: a new entry.
    list = appendNotification(list, { ...error, source: 'Web' }, 'c', 3);
    expect(list.map((n) => n.id)).toEqual(['c', 'a']);
    list = appendNotification(list, { kind: 'info', title: 'x' }, 'd', 4, 2);
    expect(list.map((n) => n.id)).toEqual(['d', 'c']);
  });

  it('gives the full text to copy', () => {
    expect(notificationText({ title: 'Failed', detail: 'early EOF' })).toBe('Failed\nearly EOF');
    expect(notificationText({ title: 'Done' })).toBe('Done');
  });

  it('shows relative times', () => {
    const now = Date.UTC(2026, 10, 2, 12);
    expect(relativeTime(now - 10_000, now, 'en-GB')).toBe('now');
    expect(relativeTime(now - 5 * 60_000, now, 'en-GB')).toBe('5 minutes ago');
    expect(relativeTime(now - 3 * 3_600_000, now, 'en-GB')).toBe('3 hours ago');
    expect(relativeTime(now - 86_400_000, now, 'en-GB')).toBe('yesterday');
    expect(relativeTime(now - 30 * 86_400_000, now, 'en-GB')).toBe('3 Oct 2026');
  });
});
