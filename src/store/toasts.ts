// From Gitsune ae9906a `src/store/toasts.ts`; differences: English comments, generic (no Git
// progress events from the engine: `withProgress` is driven by the action itself through
// `progressStep`), `source` instead of a repository path, no front-end log (not in the backend
// contract yet), no OS notifications (Makeneko's `lib/notify.ts` is about webhooks and
// `@tauri-apps/plugin-notification` is not a dependency of Baku); `notify.event` for the key
// events of the IDE, with an action naming a command (issue #68).
import { create } from 'zustand';
import { describeError, isEngineError, t } from '../i18n';
import type { NotificationAction, NotificationKind } from '../lib/notifications';
import { runNotificationAction, useNotifications } from './notifications';

export type ToastKind = 'info' | 'success' | 'error' | 'progress';

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  detail?: string;
  /** Progress 0–1 (long operations), `null`: indeterminate. */
  progress?: number | null;
  /** A button of the toast (`Open`), which also dismisses it. */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

interface ToastsState {
  toasts: Toast[];
  /** Shows a toast, dismissed after `ms` milliseconds (never without `ms`). Returns its id. */
  push: (toast: Omit<Toast, 'id'>, ms?: number) => string;
  update: (id: string, patch: Partial<Toast>, ms?: number) => void;
  dismiss: (id: string) => void;
}

/** Toasts shown at most at the same time (the oldest ones go first). */
const MAX_TOASTS = 5;

let counter = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const schedule = (id: string, ms: number | undefined, dismiss: (id: string) => void) => {
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (ms)
    timers.set(
      id,
      setTimeout(() => dismiss(id), ms),
    );
};

export const useToasts = create<ToastsState>()((set, get) => ({
  toasts: [],
  push(toast, ms) {
    const id = `t${++counter}`;
    set((s) => ({ toasts: [...s.toasts.slice(-(MAX_TOASTS - 1)), { ...toast, id }] }));
    schedule(id, ms, get().dismiss);
    return id;
  },
  update(id, patch, ms) {
    set((s) => ({ toasts: s.toasts.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    schedule(id, ms, get().dismiss);
  },
  dismiss(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
  },
}));

/** Message of an engine error (structured with Tauri, `Error` in the demo), translated. */
export const errorText = (error: unknown) => describeError(error, t);

/** What a notification is about (workspace, project, file), kept in the history. */
export interface NotifyContext {
  source?: string;
}

/** Entry of the history (notification centre). */
function record(
  kind: NotificationKind,
  title: string,
  detail: string | undefined,
  error: unknown,
  context?: NotifyContext,
  action?: NotificationAction,
) {
  const code = isEngineError(error) ? error.code : undefined;
  useNotifications
    .getState()
    .add({ kind, title, detail, code, source: context?.source, ...(action ? { action } : {}) });
}

/** Key event of the IDE (`notify.event`). */
export interface EventOptions extends NotifyContext {
  detail?: string;
  /** Engine error: its translated message becomes the detail, its code is kept. */
  error?: unknown;
  /** Button of the notification (and of its toast): a panel to show or a command. */
  action?: NotificationAction;
  /** Also a toast (failures); otherwise the history only, the bell rings. */
  toast?: boolean;
}

/** How long a toast of each level stays (ms). */
const TOAST_MS: Record<NotificationKind, number> = {
  error: 8000,
  warning: 6000,
  info: 3500,
  success: 3000,
};

/**
 * Notifications of the application: a toast (bottom right) and an entry in the history of the
 * notification centre (except `flash`).
 */
export const notify = {
  /** Immediate feedback without interest for the history ("Copied"…): toast only. */
  flash: (title: string) => useToasts.getState().push({ kind: 'info', title }, 2500),
  info: (title: string, detail?: string, context?: NotifyContext) => {
    record('info', title, detail, undefined, context);
    return useToasts.getState().push({ kind: 'info', title, detail }, 3500);
  },
  success: (title: string, detail?: string, context?: NotifyContext) => {
    record('success', title, detail, undefined, context);
    return useToasts.getState().push({ kind: 'success', title, detail }, 3000);
  },
  /** Warning: kept in the history, shown as an informative toast. */
  warning: (title: string, detail?: string, context?: NotifyContext) => {
    record('warning', title, detail, undefined, context);
    return useToasts.getState().push({ kind: 'info', title, detail }, 6000);
  },
  /** Information with a button (`Open the view`): kept longer, so that it can be reached. */
  action: (title: string, detail: string | undefined, action: ToastAction) => {
    record('info', title, detail, undefined);
    return useToasts.getState().push({ kind: 'info', title, detail, action }, 10000);
  },
  error: (title: string, error?: unknown, context?: NotifyContext) => {
    const detail = error === undefined ? undefined : errorText(error);
    record('error', title, detail, error, context);
    // Refused in restricted mode (ADR 0023): the way out is offered with the refusal. (Imported
    // on demand: the trust store shows notifications itself.)
    const action =
      isEngineError(error) && error.code === 'workspace-untrusted'
        ? {
            label: t('trust.review'),
            run: () => void import('./trust').then(({ useTrust }) => useTrust.getState().review()),
          }
        : undefined;
    return useToasts.getState().push({ kind: 'error', title, detail, action }, 8000);
  },
  /**
   * Key event of the IDE (a build or a test run ends, a debug session ends, an AI request fails,
   * an update is available): kept in the notification centre with its action; a toast only when
   * `toast` is set, so routine events do not pile up over the editor.
   */
  event: (kind: NotificationKind, title: string, options: EventOptions = {}) => {
    const { error, action } = options;
    const detail = options.detail ?? (error === undefined ? undefined : errorText(error));
    record(kind, title, detail, error, options, action);
    if (!options.toast) return null;
    return useToasts.getState().push(
      {
        kind: kind === 'warning' ? 'info' : kind,
        title,
        detail,
        action: action && { label: action.label, run: () => runNotificationAction(action) },
      },
      action ? 10000 : TOAST_MS[kind],
    );
  },
};

/** Runs an action and reports its failure. Returns the result, or `undefined` on error (shown). */
export async function attempt<T>(
  title: string,
  action: () => Promise<T>,
  context?: NotifyContext,
): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    notify.error(title, error, context);
    return undefined;
  }
}

const progressToasts = new Map<string, string>();

/** Step of an operation in progress (`withProgress`): text and progress (0 to 1, or `null`). */
export function progressStep(opId: string, detail: string, progress: number | null) {
  const toastId = progressToasts.get(opId);
  if (toastId) useToasts.getState().update(toastId, { detail, progress });
}

/** Options of an operation with progress. */
export interface ProgressOptions extends NotifyContext {
  /** Failure message instead of `errorText`. */
  describe?: (error: unknown) => string;
  /** Failure title instead of "{title}: failed". */
  failedTitle?: string;
}

/**
 * Long operation with a progress toast, replaced at the end by the success (`done`) or the
 * error. The action receives an operation id for `progressStep`. The result is also kept in
 * the history.
 */
export async function withProgress<T>(
  title: string,
  done: string | ((result: T) => string),
  action: (opId: string) => Promise<T>,
  options?: ProgressOptions,
): Promise<T | undefined> {
  const opId = `op${Date.now().toString(36)}${++counter}`;
  const store = useToasts.getState();
  const toastId = store.push({ kind: 'progress', title, progress: null });
  progressToasts.set(opId, toastId);
  try {
    const result = await action(opId);
    const message = typeof done === 'function' ? done(result) : done;
    record('success', message, undefined, undefined, options);
    store.update(
      toastId,
      { kind: 'success', title: message, detail: undefined, progress: undefined },
      2500,
    );
    return result;
  } catch (error) {
    const failed = options?.failedTitle ?? t('ui.toasts.failed', { title });
    const detail = options?.describe?.(error) ?? errorText(error);
    record('error', failed, detail, error, options);
    store.update(toastId, { kind: 'error', title: failed, detail, progress: undefined }, 9000);
    return undefined;
  } finally {
    progressToasts.delete(opId);
  }
}
