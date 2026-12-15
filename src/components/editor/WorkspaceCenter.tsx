import { lazy, Suspense } from 'react';
import { loadEditorMessages } from '../../editor/nls';
import { useEditors } from '../../store/editors';
import { useSettings } from '../../store/settings';
// Open editors restored per workspace and saved as they change (issue #71); no Monaco.
import '../../store/editorSession';
import type { WorkspaceTab } from '../../store/workspace';
import { WorkspaceHome } from '../shell/WorkspaceHome';
import { StartPage } from '../StartPage';

// Monaco and the editor area: a lazy chunk, loaded when the first file is opened (never at
// start-up, CLAUDE.md "Performance"). Monaco's texts in the UI language first (issue #44).
const EditorArea = lazy(() =>
  loadEditorMessages(useSettings.getState().language).then(() => import('./EditorArea')),
);

/**
 * Centre of a main tab: the editor area when at least one file is open, otherwise the workspace
 * home (shortcuts to start working), or the start page for a tab without a workspace (which
 * shows notes in the editor area too: lib/notes/documents.ts).
 */
export function WorkspaceCenter({ tab }: { tab: WorkspaceTab }) {
  // React tip: the selector returns a boolean, so typing in a file (which never changes it)
  // does not re-render this component.
  const hasDocs = useEditors((s) => (s.tabs[tab.id]?.docs.length ?? 0) > 0);
  if (!tab.path && !hasDocs) return <StartPage />;
  if (tab.path && (!tab.workspace || !hasDocs)) return <WorkspaceHome tab={tab} />;
  return (
    <Suspense fallback={<div className="editor-area" />}>
      <EditorArea tab={tab} />
    </Suspense>
  );
}
