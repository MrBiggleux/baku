// From Gitsune ae9906a `src/store/onboarding.ts`; differences: English comments, key
// `baku.onboarding`, Baku's storage keys for the installations from before the release notes.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  APP_VERSION,
  compareVersions,
  RELEASES,
  releasesSince,
  startupNotice,
  type Release,
} from '../lib/releaseNotes';

const STORAGE_KEY = 'baku.onboarding';

/**
 * Installation from before the release notes: settings, tabs or recent workspaces are already
 * saved. Read when the module loads, before the application writes anything (the keys of the
 * demo mode do not count).
 */
const knownUser = (() => {
  try {
    return Object.keys(localStorage).some(
      (key) => key.startsWith('baku.') && key !== STORAGE_KEY && !key.startsWith('baku.demo.'),
    );
  } catch {
    return false;
  }
})();

/**
 * Automated browser (Playwright, tests): no release notes over the UI, unless `?notes` is in the
 * address (screenshots of the release notes in demo mode: `http://localhost:1420/?notes`, with
 * an older `baku.onboarding`).
 */
const automated = () => {
  if (typeof navigator === 'undefined' || !navigator.webdriver) return false;
  try {
    return !new URLSearchParams(location.search).has('notes');
  } catch {
    return true;
  }
};

interface OnboardingState {
  /**
   * Last version whose release notes were seen (`null`: never). Recorded when they are closed,
   * not when they open: if the application stops before, they come back at the next start.
   */
  seenVersion: string | null;
  /** "Show what's new after an update" (false: "Close and don't show again"). */
  releaseNotes: boolean;
  /** Version seen before this update: the ones after it are marked "New". */
  previousVersion: string | null;
  setReleaseNotes: (on: boolean) => void;
  /**
   * At start-up: true when the release notes must be shown (update, once per version).
   * Otherwise the installed version is recorded (new installation, notes disabled): turning the
   * setting back on only shows the next updates.
   */
  greet: (releases?: Release[]) => boolean;
  /**
   * Release notes read: the installed version is recorded (they come back at the next update);
   * `dontShowAgain` also disables the next ones.
   */
  markSeen: (dontShowAgain?: boolean) => void;
}

export const useOnboarding = create<OnboardingState>()(
  persist(
    (set, get) => ({
      seenVersion: null,
      releaseNotes: true,
      previousVersion: null,
      setReleaseNotes: (releaseNotes) => set({ releaseNotes }),
      greet(releases = RELEASES) {
        if (automated()) return false;
        const { seenVersion: seen, releaseNotes: enabled } = get();
        const notice = startupNotice({
          seen,
          current: APP_VERSION,
          knownUser,
          enabled,
          hasNotes: releasesSince(releases, seen, APP_VERSION).length > 0,
        });
        if (notice === 'releases') {
          set({ previousVersion: seen });
          return true;
        }
        if (seen === null || compareVersions(APP_VERSION, seen) > 0)
          set({ seenVersion: APP_VERSION });
        return false;
      },
      markSeen: (dontShowAgain = false) =>
        set({ seenVersion: APP_VERSION, ...(dontShowAgain && { releaseNotes: false }) }),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      partialize: (s) => ({ seenVersion: s.seenVersion, releaseNotes: s.releaseNotes }),
    },
  ),
);
