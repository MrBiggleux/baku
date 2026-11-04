// From Gitsune ae9906a `src/store/help.ts`; differences: English comments, `loaded` (the dialog is
// mounted, and its code loaded, from the first opening on).
import { create } from 'zustand';
import type { HelpTopicId } from '../help/types';
import { useOnboarding } from './onboarding';

interface HelpState {
  open: boolean;
  /**
   * The help was opened at least once: from then on its dialog stays mounted (exit animation,
   * topic kept). React tip: until then, App does not even load its code (`React.lazy`).
   */
  loaded: boolean;
  /** Topic shown (kept from one opening to the next). */
  topic: HelpTopicId;
  /**
   * Opened on its own after an update, on the release notes: the footer offers "Close" and
   * "Close and don't show again".
   */
  whatsNew: boolean;
  /** Opens the help, on a given topic or on the last one read. */
  show: (topic?: HelpTopicId) => void;
  /** What's new in the installed version (at start-up, after an update). */
  showWhatsNew: () => void;
  setTopic: (topic: HelpTopicId) => void;
  /**
   * Closes the help. After the release notes (Escape, ✕ and backdrop included), the version is
   * recorded as seen; `dontShowAgain`: no more release notes at the next updates.
   */
  close: (dontShowAgain?: boolean) => void;
}

/** Built-in help: opened by F1, the title bar button, the palette, or at start-up. */
export const useHelp = create<HelpState>()((set, get) => ({
  open: false,
  loaded: false,
  topic: 'start',
  whatsNew: false,
  // Already open on the release notes: it stays so (closing records the version as seen).
  show: (topic) => set((s) => ({ open: true, loaded: true, topic: topic ?? s.topic })),
  showWhatsNew: () => set({ open: true, loaded: true, topic: 'releases', whatsNew: true }),
  setTopic: (topic) => set({ topic }),
  close(dontShowAgain = false) {
    if (!get().open) return;
    if (get().whatsNew) useOnboarding.getState().markSeen(dontShowAgain);
    set({ open: false, whatsNew: false });
  },
}));

/** At start-up: the release notes after an update (see `useOnboarding().greet`). */
export function greetAfterUpdate() {
  if (useOnboarding.getState().greet()) useHelp.getState().showWhatsNew();
}
