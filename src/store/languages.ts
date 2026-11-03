// Settings › Languages and files (issue #72), persisted under `baku.languages`: the formatter of
// each language, `dotnet format`'s code style, the SchemaStore downloads of the JSON server and
// the user's exclusions (the workspace adds its own, store/workspaceSettings.ts). A store of
// its own: store/settings.ts stays the appearance and editor display.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_FORMATTERS,
  validFormatters,
  type FormatterChoice,
  type FormatterGroup,
} from '../lib/formatters';

/** Exclusions of a new installation: build outputs that `.gitignore` may not list. */
export const DEFAULT_EXCLUSIONS: readonly string[] = [];

export interface LanguagesState {
  formatters: Record<FormatterGroup, FormatterChoice>;
  /** `dotnet format style` after `whitespace`: the code style of `.editorconfig` (slower). */
  dotnetFormatStyle: boolean;
  /** The JSON server downloads the SchemaStore catalogue and the schemas it names. */
  schemaDownloads: boolean;
  /** `.gitignore`-style patterns left out of the explorer, the search and Go to file. */
  exclusions: string[];
  set: (patch: Partial<Omit<LanguagesState, 'set'>>) => void;
}

const strings = (value: unknown, fallback: readonly string[]) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [...fallback];

export const useLanguages = create<LanguagesState>()(
  persist(
    (set) => ({
      formatters: DEFAULT_FORMATTERS,
      dotnetFormatStyle: false,
      schemaDownloads: true,
      exclusions: [...DEFAULT_EXCLUSIONS],
      set: (patch) => set(patch),
    }),
    {
      name: 'baku.languages',
      version: 1,
      merge: (saved, current) => {
        const state = { ...current, ...(saved as Partial<LanguagesState>) };
        return {
          ...state,
          formatters: validFormatters(state.formatters),
          exclusions: strings(state.exclusions, DEFAULT_EXCLUSIONS),
        };
      },
    },
  ),
);
