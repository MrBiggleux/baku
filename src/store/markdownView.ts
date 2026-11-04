// View mode of Markdown documents (issue #18): editor only, editor and preview side by side, or
// preview only (reading mode). Remembered per document (absolute path), from one session to the
// next, under `baku.markdownView`.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const MARKDOWN_MODES = ['editor', 'split', 'preview'] as const;
export type MarkdownMode = (typeof MARKDOWN_MODES)[number];

/** Documents remembered at most: the oldest choice is forgotten first. */
export const MAX_REMEMBERED = 300;

/** Is this file a Markdown document (preview offered)? */
export const isMarkdownPath = (path: string) => /\.(md|markdown)$/i.test(path);

/** Sets the mode of a document, the most recent last; the default mode is not stored (pure). */
export function rememberMode(
  modes: Readonly<Record<string, MarkdownMode>>,
  key: string,
  mode: MarkdownMode,
): Record<string, MarkdownMode> {
  const next = { ...modes };
  delete next[key];
  if (mode !== 'editor') next[key] = mode;
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_REMEMBERED))) delete next[old];
  return next;
}

interface MarkdownViewState {
  /** Mode by absolute path of the document (absent: `editor`). */
  modes: Record<string, MarkdownMode>;
  setMode(key: string, mode: MarkdownMode): void;
}

export const useMarkdownView = create<MarkdownViewState>()(
  persist(
    (set, get) => ({
      modes: {},
      setMode(key, mode) {
        if ((get().modes[key] ?? 'editor') !== mode)
          set((s) => ({ modes: rememberMode(s.modes, key, mode) }));
      },
    }),
    { name: 'baku.markdownView', version: 1 },
  ),
);
