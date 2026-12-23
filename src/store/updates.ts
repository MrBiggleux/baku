// From Gitsune ae9906a `src/store/updates.ts`; differences: English comments, download progress
// through a callback (Tauri channel) instead of global progress events with an `opId`, the
// update window's open state kept here (`dialog`, Gitsune: `useUi`), key `baku.updates`.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { isEngineError, type EngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import type { UpdateInfo } from '../lib/types';
import { notify } from './toasts';

/** First automatic check, a little after launch (the time to open everything). */
const FIRST_CHECK_DELAY = 20_000;
/** Then one check every 6 hours while Baku stays open. */
const CHECK_INTERVAL = 6 * 3600_000;

type Phase = 'idle' | 'downloading' | 'installing' | 'restarting' | 'opened';

interface UpdatesState {
  /** Automatic check (at launch, then every 6 hours). */
  auto: boolean;
  /** Also offer prereleases (`0.6.0-beta.1`). */
  prerelease: boolean;
  /** Skipped version: no longer signalled (a newer one will be). */
  skipped: string | null;
  lastCheck: number;
  /** Available version; `null`: up to date (or not checked yet). */
  info: UpdateInfo | null;
  /** A check succeeded (to say "Baku is up to date"). */
  checked: boolean;
  checking: boolean;
  phase: Phase;
  /** Download progress (0 to 1), `null`: unknown. */
  progress: number | null;
  error: EngineError | null;
  /** The update window is open. */
  dialog: boolean;
  check: () => Promise<void>;
  /** Downloads, checks and installs the available version (or opens its page on GitHub). */
  install: () => Promise<void>;
  skip: () => void;
  set: (patch: Partial<Pick<UpdatesState, 'auto' | 'prerelease' | 'skipped' | 'dialog'>>) => void;
}

const asError = (e: unknown): EngineError =>
  isEngineError(e) ? e : { code: 'unknown', detail: String(e) };

/**
 * Updates of Baku, from its GitHub releases (the engine reads their list, downloads the
 * installer and checks its digest and signature). Settings and skipped version kept from one
 * session to the next.
 */
export const useUpdates = create<UpdatesState>()(
  persist(
    (set, get) => ({
      auto: true,
      prerelease: false,
      skipped: null,
      lastCheck: 0,
      info: null,
      checked: false,
      checking: false,
      phase: 'idle',
      progress: null,
      error: null,
      dialog: false,

      async check() {
        if (get().checking || get().phase !== 'idle') return;
        set({ checking: true, error: null });
        try {
          const info = await backend.checkUpdate(get().prerelease);
          const known = get().info?.version;
          set({ info, checked: true, lastCheck: Date.now() });
          // Notification centre (issue #68): a new version, once (not a skipped one).
          if (info && info.version !== known && info.version !== get().skipped)
            notify.event('info', t('updates.available', { version: info.version }), {
              action: { label: t('ui.notifications.actions.update'), command: 'updates.show' },
            });
        } catch (e) {
          set({ error: asError(e) });
        } finally {
          set({ checking: false });
        }
      },

      async install() {
        const { info, phase } = get();
        if (!info || phase !== 'idle') return;
        if (!info.file) {
          void backend.openUrl(info.pageUrl);
          return;
        }
        set({ phase: 'downloading', progress: 0, error: null });
        try {
          await backend.downloadUpdate(info.version, ({ received, total }) => {
            if (total > 0) set({ progress: Math.min(1, received / total) });
          });
          set({ phase: 'installing', progress: 1 });
          const outcome = await backend.installUpdate();
          set({ phase: outcome === 'restarting' ? 'restarting' : 'opened' });
        } catch (e) {
          set({ phase: 'idle', progress: null, error: asError(e) });
          notify.event('error', t('ui.notifications.events.updateFailed'), { error: e });
        }
      },

      skip() {
        const version = get().info?.version;
        if (version) set({ skipped: version });
      },

      set: (patch) => set(patch),
    }),
    {
      name: 'baku.updates',
      version: 1,
      partialize: ({ auto, prerelease, skipped, lastCheck }) => ({
        auto,
        prerelease,
        skipped,
        lastCheck,
      }),
    },
  ),
);

/** Update to signal (not skipped), or being installed. */
export const useUpdateToShow = () =>
  useUpdates((s) =>
    s.info && (s.info.version !== s.skipped || s.phase !== 'idle') ? s.info : null,
  );

let started = false;

/**
 * Automatic checks (one read of the list of releases): shortly after launch, then every 6 hours
 * while Baku stays open. Started once per session.
 */
export function startUpdateChecks() {
  if (started) return;
  started = true;
  const run = () => {
    if (useUpdates.getState().auto) void useUpdates.getState().check();
  };
  setTimeout(run, FIRST_CHECK_DELAY);
  setInterval(run, CHECK_INTERVAL);
}
