// Navigation history of each main tab (issue #41, ADR 0009: keyed by tab id): back and forward
// across files (lib/navigationHistory.ts). The places come from the jumps: `recordNavigation`
// before opening another place (lib/navigation.ts, the explorer, the palette), and the editor
// views for a jump inside a file (src/editor/index.ts).
import { create } from 'zustand';
import {
  EMPTY_HISTORY,
  followMove,
  leave,
  step,
  type History,
  type Place,
} from '../lib/navigationHistory';
import { useCursorStatus, useEditors } from './editors';
import { useWorkspace } from './workspace';

interface NavigationState {
  tabs: Record<string, History>;
}

export const useNavigationHistory = create<NavigationState>()(() => ({ tabs: {} }));

const historyOf = (tabId: string) => useNavigationHistory.getState().tabs[tabId] ?? EMPTY_HISTORY;

const save = (tabId: string, history: History) =>
  useNavigationHistory.setState((s) => ({ tabs: { ...s.tabs, [tabId]: history } }));

/**
 * Until this time (`performance.now()`), the cursor moves are the history's own (going back or
 * forward): they are not recorded as jumps.
 */
let replayingUntil = 0;

/** Where the cursor of a tab is: the place shown by its active editor, if any. */
function currentPlace(tabId: string): Place | null {
  const status = useCursorStatus.getState().status;
  if (!status || status.tabId !== tabId) return null;
  if (useEditors.getState().of(tabId).active !== status.path) return null;
  return { path: status.path, line: status.line, column: status.column };
}

/** A jump leaves `from` (a place of the tab): recorded to come back to it. */
export function recordJump(tabId: string, from: Place) {
  if (performance.now() < replayingUntil) return;
  save(tabId, leave(historyOf(tabId), from));
}

/** The tab is about to show another place: where its cursor is now is recorded. */
export function recordNavigation(tabId: string) {
  const from = currentPlace(tabId);
  if (from) recordJump(tabId, from);
}

/** There is a place to go back to (`-1`) or forward to (`1`). */
export function canStep(tabId: string, direction: -1 | 1) {
  const history = historyOf(tabId);
  return (direction < 0 ? history.back : history.forward).length > 0;
}

/** Goes back (`-1`) or forward (`1`) in the history of a tab. */
export function stepHistory(tabId: string, direction: -1 | 1) {
  const moved = step(historyOf(tabId), currentPlace(tabId), direction);
  if (!moved) return;
  save(tabId, moved.history);
  replayingUntil = performance.now() + 1000;
  const { path, line, column } = moved.target;
  useEditors.getState().open(tabId, path, { focus: true, at: { line, column } });
}

/** A file or folder was renamed or moved: the places in it follow. */
export function followMoveInHistory(tabId: string, from: string, to: string) {
  const history = useNavigationHistory.getState().tabs[tabId];
  if (history) save(tabId, followMove(history, from, to));
}

// A closed main tab forgets its history.
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useNavigationHistory.getState().tabs;
  if (Object.keys(tabs).some((id) => !open.has(id)))
    useNavigationHistory.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});
