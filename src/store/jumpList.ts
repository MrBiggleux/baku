// Windows Jump List (right-click on Baku's taskbar button or Start menu entry): the recent
// workspaces of the start page, kept in step with `useWorkspace.recent` and the UI language.
// The engine builds the list (src-tauri/src/jump_list.rs); an entry starts Baku with its path,
// which the running window opens (single instance). An entry the user removes from the Jump
// List leaves Baku's recents too: Windows refuses a list that shows it again.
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

/** Starts following the recents (Windows only; the browser demo has no taskbar). */
export async function startJumpList(): Promise<void> {
  if (inDemo || (await backend.appInfo()).platform !== 'windows') return;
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
