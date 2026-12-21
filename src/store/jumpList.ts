// Recent workspaces outside the window: the Windows Jump List (right-click on Baku's taskbar
// button or Start menu entry) and the macOS Dock menu. Kept in step with `useWorkspace.recent`
// and the UI language (title of the Windows category). The engine builds the list
// (src-tauri/src/jump_list.rs); an entry hands its path to Baku, which the running window opens.
// An entry the user removes from the Jump List leaves Baku's recents too: Windows refuses a list
// that shows it again.
import { loadLanguage, t } from '../i18n';
import { backend, inDemo } from '../lib/backend';
import type { JumpListEntry } from '../lib/types';
import { useSettings } from './settings';
import { useWorkspace, type RecentWorkspace } from './workspace';

/** Entries of the Jump List, most recent first (pure). */
export const jumpListEntries = (recent: readonly RecentWorkspace[]): JumpListEntry[] =>
  recent.map((r) => ({ path: r.path, name: r.name, isFolder: r.kind === 'folder' }));

/** What the engine was last given (category and entries), to skip identical updates. */
let sent = '';
let timer: ReturnType<typeof setTimeout> | undefined;

/** Sends the current recents to the Jump List, unless they did not change. */
export async function updateJumpList(): Promise<void> {
  const category = t('shell.start.jumpList');
  const entries = jumpListEntries(useWorkspace.getState().recent);
  const key = JSON.stringify([category, entries]);
  if (key === sent) return;
  sent = key;
  try {
    const removed = await backend.setJumpList(category, entries);
    // `forget` changes `recent`: the subscription below sends the shorter list.
    const { forget } = useWorkspace.getState();
    for (const path of removed) forget(path);
  } catch {
    // A list not updated is harmless (Explorer restarting…): the next change tries again.
    sent = '';
  }
}

/** A burst of changes (a workspace opened, then reloaded) gives one update. */
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => void updateJumpList(), 500);
}

/** Systems with such a list (the browser demo has no taskbar nor Dock, Linux no common one). */
const PLATFORMS: readonly string[] = ['windows', 'macos'];

/** Starts following the recents. */
export async function startJumpList(): Promise<void> {
  if (inDemo || !PLATFORMS.includes((await backend.appInfo()).platform)) return;
  schedule();
  // React tip: `subscribe` outside React follows a store without any component or useEffect;
  // comparing with `previous` keeps only the changes that matter here.
  useWorkspace.subscribe((state, previous) => {
    if (state.recent !== previous.recent) schedule();
  });
  // Another language: the category title follows, once its texts are loaded (already loaded:
  // `loadLanguage` returns at once).
  useSettings.subscribe((state, previous) => {
    if (state.language !== previous.language) void loadLanguage(state.language).then(schedule);
  });
}
