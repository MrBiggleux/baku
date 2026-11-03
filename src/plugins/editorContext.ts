// What a plugin command run from the palette learns of the editor (issue #74): the active
// document of the active tab, the cursor's line and its text, and the selection. Given as the
// command's argument `{ editor }` (docs/plugins.md), so that Jira can create an issue from a
// selection or a `TODO`. The editor registers the provider once loaded (src/editor/plugins.ts);
// without an editor, `editor` is `null`.
import type { EditorContext } from '@baku/plugin-api';

let provider: (() => EditorContext | null) | null = null;

export function registerEditorContext(next: () => EditorContext | null) {
  provider = next;
}

/** The editor's context now, `null` without an open document. */
export function currentEditorContext(): EditorContext | null {
  try {
    return provider?.() ?? null;
  } catch {
    return null;
  }
}
