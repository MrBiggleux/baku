import { backend } from '../../lib/backend';
import { useWorkspace } from '../../store/workspace';

/** Asks for a folder or a solution with the system dialog, then opens it. */
export async function openWorkspaceWithDialog(kind: 'folder' | 'solution') {
  const path = await backend.pickWorkspace(kind);
  if (path) await useWorkspace.getState().open(path);
}
