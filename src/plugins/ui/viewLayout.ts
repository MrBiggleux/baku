// Layout of each plugin view (issue #53): the size of the detail next to the list (a width) or
// under it (a height, in a narrow panel), and whether the list is hidden, remembered per view on
// this machine (`baku.plugins.viewLayout`). Loaded with the Plugin views panel only. Pure
// helpers tested in viewLayout.test.ts.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface ViewLayout {
  /** Width of the detail beside the list (px). */
  width?: number;
  /** Height of the detail under the list (px), in a narrow panel. */
  height?: number;
  /** The detail takes the whole panel. */
  listHidden?: boolean;
}

interface ViewLayoutState {
  /** By view key (`<plugin id>\n<view id>`). */
  views: Record<string, ViewLayout>;
  /** Kind of each view seen (`tree`, `table`, `markdown`): the list can only hide in the first two. */
  kinds: Record<string, string>;
  set(key: string, change: ViewLayout): void;
  setKind(key: string, kind: string): void;
}

export const useViewLayout = create<ViewLayoutState>()(
  persist(
    (set) => ({
      views: {},
      kinds: {},
      set: (key, change) =>
        set((s) => ({ views: { ...s.views, [key]: { ...s.views[key], ...change } } })),
      setKind: (key, kind) =>
        set((s) => (s.kinds[key] === kind ? s : { kinds: { ...s.kinds, [key]: kind } })),
    }),
    // React tip: `partialize` keeps the functions and the kinds (known again at run time) out.
    { name: 'baku.plugins.viewLayout', version: 1, partialize: (s) => ({ views: s.views }) },
  ),
);

/** Smallest list and detail (px): neither can be dragged away. */
export const MIN_LIST = 120;
export const MIN_DETAIL = { width: 200, height: 100 };
/** Below this width, the detail goes under the list (a reading pane). */
export const STACKED_BELOW = 720;

/** Size of the detail for a body of `total` px: the remembered one, bounded, else the default. */
export function detailSize(
  total: number,
  stacked: boolean,
  remembered: number | undefined,
): { size: number; min: number; max: number } {
  const min = stacked ? MIN_DETAIL.height : MIN_DETAIL.width;
  const max = Math.max(min, total - MIN_LIST);
  const fallback = stacked ? total * 0.58 : Math.min(380, total * 0.45);
  const size = Math.round(Math.min(max, Math.max(min, remembered ?? fallback)));
  return { size, min, max };
}

/** The item before or after `current` among `ids` (`null`: none), for the hidden list. */
export function neighbour(
  ids: readonly string[],
  current: string | null,
  step: 1 | -1,
): string | null {
  if (!ids.length) return null;
  const at = current === null ? -1 : ids.indexOf(current);
  if (at < 0) return step === 1 ? ids[0] : ids[ids.length - 1];
  return ids[at + step] ?? null;
}
