// Language of Monaco's own UI (issue #44): context menu, find widget, peek, hovers… Monaco reads
// its texts from a global table (`_VSCODE_NLS_MESSAGES`, `vs/nls.js`), some of them while its
// modules are evaluated: the table must be in place before the editor chunk is loaded. The editor
// area therefore awaits `loadEditorMessages` before importing it (WorkspaceCenter.tsx).
//
// This module stays out of the editor chunk and imports nothing heavy: only the table of the
// current language is fetched, as a chunk of its own, with the editor. English needs none
// (Monaco's texts are English). Monaco cannot change language once loaded: a new language
// applies at the next start of Baku (settings help).
import type { Language } from '../../i18n/languages';

interface NlsGlobals {
  _VSCODE_NLS_MESSAGES?: (string | null)[];
  _VSCODE_NLS_LANGUAGE?: string;
}

/** Builds the sparse table of Monaco from `[index, English, translation]` entries. */
export function messageTable(entries: readonly (readonly [number, string, string])[]) {
  const table: (string | null)[] = [];
  for (const [index, , text] of entries) table[index] = text;
  return table;
}

const TABLES: Record<Exclude<Language, 'en'>, () => Promise<void>> = {
  // The official French pack of the installed Monaco (from the VS Code language packs, MIT):
  // the module sets both globals itself.
  fr: async () => {
    await import('monaco-editor/nls/lang/fr.js');
  },
  // Baku's own Serbian (Latin) texts; missing messages fall back to English.
  sr: async () => {
    const { SR_MESSAGES } = await import('./sr');
    const nls = globalThis as NlsGlobals;
    nls._VSCODE_NLS_MESSAGES = messageTable(SR_MESSAGES);
    nls._VSCODE_NLS_LANGUAGE = 'sr';
  },
};

let loading: Promise<void> | null = null;

/**
 * Installs Monaco's texts for `language`, once: the first call decides (Monaco keeps the texts
 * it has read). A table that fails to load leaves Monaco in English.
 */
export function loadEditorMessages(language: Language): Promise<void> {
  loading ??= language === 'en' ? Promise.resolve() : TABLES[language]().catch(() => {});
  return loading;
}
