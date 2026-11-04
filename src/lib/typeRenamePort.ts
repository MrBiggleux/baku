// The C# type rename of the editor (issue #72, src/editor/typeRename.ts) as the explorer reaches
// it (lib/fileActions.ts, in the start-up chunk): registered by rename.ts when the editor loads,
// which renaming a file loads first when no editor was shown yet (as the diagrams do).
import { loadEditorMessages } from '../editor/nls';
import type { Language } from '../i18n/languages';

/** Renames the type `from` of the file `path` to `to`; `false` when it failed. */
export type TypeRenamer = (
  tabId: string,
  root: string,
  path: string,
  from: string,
  to: string,
) => Promise<boolean>;

let renamer: TypeRenamer | null = null;

export const setTypeRenamer = (value: TypeRenamer) => {
  renamer = value;
};

/** The editor's type rename, its chunk loaded if needed (Monaco's texts first). */
export async function typeRenamer(language: Language): Promise<TypeRenamer | null> {
  if (!renamer) {
    await loadEditorMessages(language);
    await import('../components/editor/EditorArea');
  }
  return renamer;
}
