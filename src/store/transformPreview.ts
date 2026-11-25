// "Preview the transformation" of a `Web.Release.config` (or `App.Debug.config`): the window
// (components/editor/TransformPreviewDialog.tsx) shows the configuration file and what the
// transform makes of it (lib/xdt.ts).
import { create } from 'zustand';

export interface TransformTarget {
  tabId: string;
  root: string;
  /** The transform (`…/Web.Release.config`). */
  transform: string;
  /** The file it applies to (`…/Web.config`). */
  base: string;
}

export const useTransformPreview = create<{
  target: TransformTarget | null;
  show(target: TransformTarget): void;
  hide(): void;
}>()((set) => ({
  target: null,
  show: (target) => set({ target }),
  hide: () => set({ target: null }),
}));
