import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from './settings';
import { useNotifications } from './notifications';
import { attempt, notify, progressStep, useToasts, withProgress } from './toasts';

beforeEach(() => {
  vi.useFakeTimers();
  useSettings.setState({ language: 'en' });
});
afterEach(() => {
  vi.useRealTimers();
  useToasts.setState({ toasts: [] });
  useNotifications.getState().clear();
});

describe('toasts', () => {
  it('disappear after their delay, flash ones stay out of the history', () => {
    notify.flash('Copied');
    notify.success('Saved', undefined, { source: 'Api' });
    expect(useToasts.getState().toasts.map((x) => x.title)).toEqual(['Copied', 'Saved']);
    expect(useNotifications.getState().items).toMatchObject([
      { kind: 'success', title: 'Saved', source: 'Api' },
    ]);
    vi.advanceTimersByTime(2600);
    expect(useToasts.getState().toasts.map((x) => x.title)).toEqual(['Saved']);
    vi.advanceTimersByTime(1000);
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('keep at most five toasts', () => {
    for (let i = 0; i < 7; i++) notify.flash(`m${i}`);
    expect(useToasts.getState().toasts.map((x) => x.title)).toEqual(['m2', 'm3', 'm4', 'm5', 'm6']);
  });

  it('report the failure of an action with the engine error code', async () => {
    const result = await attempt('Open failed', () =>
      Promise.reject({ code: 'not-found', subject: 'a.sln' }),
    );
    expect(result).toBeUndefined();
    const [entry] = useNotifications.getState().items;
    expect(entry).toMatchObject({ kind: 'error', title: 'Open failed', code: 'not-found' });
    expect(entry.detail).toContain('a.sln');
  });

  it('show the progress of an operation, then its result', async () => {
    let finish: (value: number) => void = () => {};
    const running = withProgress(
      'Restore',
      (n: number) => `${n} packages`,
      (opId) => {
        progressStep(opId, 'Downloading', 0.5);
        return new Promise<number>((resolve) => (finish = resolve));
      },
    );
    expect(useToasts.getState().toasts[0]).toMatchObject({
      kind: 'progress',
      detail: 'Downloading',
      progress: 0.5,
    });
    finish(3);
    await expect(running).resolves.toBe(3);
    expect(useToasts.getState().toasts[0]).toMatchObject({ kind: 'success', title: '3 packages' });
  });

  it('turn a failed operation into an error', async () => {
    await withProgress('Restore', 'Done', () => Promise.reject(new Error('offline')));
    expect(useToasts.getState().toasts[0]).toMatchObject({
      kind: 'error',
      title: 'Restore: failed',
      detail: 'offline',
    });
  });
});
