// Contract of the engine for the languages of issue #72 (`src-tauri/src/languages.rs`,
// `lsp.rs`): the project's formatters (Prettier, `dotnet format`), the JSON schemas of the
// SchemaStore, and the user's exclusions. Part of `Backend` (`backend.languages`).

/** What a file can be formatted with (`baku_core::formatters::FormatterInfo`). */
export interface FormatterInfo {
  /** The workspace has Prettier installed (`node_modules/prettier`) for this file. */
  prettier: boolean;
  /** A Prettier configuration applies to it (`.prettierrc`, `prettier` in `package.json`…). */
  prettierConfig: boolean;
}

export interface LanguagesBackend {
  /** "Download JSON schemas": the SchemaStore catalogue and the schemas of the JSON server. */
  schemaDownloads(on: boolean): Promise<void>;
  /** Formatters available for a file (`path` relative to `root`). */
  formatDetect(root: string, path: string): Promise<FormatterInfo>;
  /** `text` formatted by the workspace's Prettier as the file `path`; `null`: no Prettier. */
  formatPrettier(root: string, path: string, text: string): Promise<string | null>;
  /**
   * `text` formatted by `dotnet format whitespace` (and `style` when asked) as the file `path`;
   * the file on disk is left as it was.
   */
  formatDotnet(root: string, path: string, text: string, style: boolean): Promise<string>;
  /**
   * Exclusions of a root (`.gitignore`-style patterns): left out of the explorer, the search,
   * the file index and the watcher.
   */
  setExclusions(root: string, patterns: string[]): Promise<void>;
}
