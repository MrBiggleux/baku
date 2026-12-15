// Display of the comparisons (`compare:` documents): side by side or inline, whitespace ignored,
// unchanged regions folded. The same for every comparison, kept under `baku.compareView`.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface CompareViewState {
  inline: boolean;
  ignoreWhitespace: boolean;
  collapse: boolean;
  set(change: Partial<Pick<CompareViewState, 'inline' | 'ignoreWhitespace' | 'collapse'>>): void;
}

export const useCompareView = create<CompareViewState>()(
  persist(
    (set) => ({
      inline: false,
      ignoreWhitespace: false,
      collapse: false,
      set: (change) => set(change),
    }),
    {
      name: 'baku.compareView',
      version: 1,
      partialize: (s) => ({
        inline: s.inline,
        ignoreWhitespace: s.ignoreWhitespace,
        collapse: s.collapse,
      }),
    },
  ),
);
