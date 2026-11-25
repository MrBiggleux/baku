// Paths Baku is asked to open by the system (src-tauri: command line, a second launch, macOS
// "open with"): a folder, a solution or a project opens as a workspace (a main tab, as from the
// start page); another file opens its folder, then the file in the editor.
import { backend } from '../lib/backend';
import type { LaunchPath } from '../lib/types';
import { useEditors } from './editors';
import { useWorkspace } from './workspace';

/** Files that are workspaces by themselves (`baku_core::workspace::open`). */
const WORKSPACE_FILE = /\.(sln|slnx|csproj|fsproj|vbproj)$/i;

const split = (path: string) => {
  const normal = path.replace(/\\/g, '/');
  const at = normal.lastIndexOf('/');
  const folder = path.slice(0, Math.max(at, 0)) || path.slice(0, 1);
  // `C:\x.cs`: the root of the drive, not the drive's current folder.
  return { folder: /^[a-z]:$/i.test(folder) ? `${folder}\\` : folder, name: normal.slice(at + 1) };
};

/** Opens one path: as a workspace, or its folder then the file. */
export async function openLaunchPath(entry: LaunchPath): Promise<void> {
  const workspace = useWorkspace.getState();
  if (entry.isDir || WORKSPACE_FILE.test(entry.path)) {
    await workspace.open(entry.path);
    return;
  }
  const { folder, name } = split(entry.path);
  // Already in an open workspace: the file opens there.
  const normal = entry.path.replace(/\\/g, '/');
  const host = workspace.tabs.find((tab) => {
    const root = tab.workspace?.root.replace(/\\/g, '/').replace(/\/+$/, '');
    return root && normal.startsWith(`${root}/`);
  });
  if (host?.workspace) {
    workspace.activate(host.id);
    const root = host.workspace.root.replace(/\\/g, '/').replace(/\/+$/, '');
    useEditors.getState().open(host.id, normal.slice(root.length + 1));
    return;
  }
  await useWorkspace.getState().open(folder);
  const { activeId } = useWorkspace.getState();
  useEditors.getState().open(activeId, name);
}

/** Opens the paths waiting in the engine, one after the other. */
async function openPending() {
  const paths = await backend.takeLaunchPaths().catch(() => []);
  for (const entry of paths) await openLaunchPath(entry);
}

/**
 * At start-up (App.tsx): the paths of the command line, then the later requests. Returns the
 * function that stops listening.
 */
export function startLaunchPaths(): () => void {
  void openPending();
  return backend.onOpenRequest(() => void openPending());
}
