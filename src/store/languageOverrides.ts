// Language chosen by hand for a file or for every file of an extension (issue #71: status bar
// and palette), over the detection by name and extension (editor/languages.ts). Kept in the
// browser's storage, by absolute path and by extension; the editor facade follows it and
// changes the language of the open documents at once.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface LanguageOverrides {
  /** Language id by absolute path of a file. */
  files: Record<string, string>;
  /** Language id by lower-case extension, without the dot (`txt`, `env`). */
  extensions: Record<string, string>;
}

/** Files remembered at most (the oldest choices go first). */
const MAX_FILES = 500;

/** Lower-case extension of a path (`Orders.PKB` → `pkb`, `.env` → `env`); `''`: none. */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot < 0 || dot === name.length - 1 ? '' : name.slice(dot + 1).toLowerCase();
}

/** The language chosen for a file (its own, then its extension's); `undefined`: detected. */
export function languageOverride(
  overrides: LanguageOverrides,
  absolutePath: string,
): string | undefined {
  return overrides.files[absolutePath] ?? overrides.extensions[extensionOf(absolutePath)];
}

interface LanguageOverridesState extends LanguageOverrides {
  /** Language of one file (`null`: back to its extension's or the detected one). */
  setFile(absolutePath: string, language: string | null): void;
  /** Language of every file of an extension (`null`: detected again). */
  setExtension(extension: string, language: string | null): void;
}

const without = (record: Record<string, string>, key: string) => {
  const { [key]: _gone, ...rest } = record;
  return rest;
};

export const useLanguageOverrides = create<LanguageOverridesState>()(
  persist(
    (set) => ({
      files: {},
      extensions: {},
      setFile: (path, language) =>
        set((s) => {
          if (language === null) return { files: without(s.files, path) };
          const entries = Object.entries(without(s.files, path));
          return {
            files: Object.fromEntries([...entries.slice(-(MAX_FILES - 1)), [path, language]]),
          };
        }),
      setExtension: (extension, language) =>
        set((s) => ({
          extensions:
            language === null
              ? without(s.extensions, extension)
              : { ...s.extensions, [extension]: language },
        })),
    }),
    {
      name: 'baku.languages',
      version: 1,
      partialize: (s) => ({ files: s.files, extensions: s.extensions }),
    },
  ),
);

/** The language picker (status bar, palette): the document it was opened for. */
export const useLanguagePicker = create<{
  target: { tabId: string; path: string } | null;
  show(tabId: string, path: string): void;
  hide(): void;
}>()((set) => ({
  target: null,
  show: (tabId, path) => set({ target: { tabId, path } }),
  hide: () => set({ target: null }),
}));
