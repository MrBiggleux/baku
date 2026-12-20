// Library manager of the boards (ADR 0019, E-M3), per main tab: the installed libraries (with
// those of the active sketch's core) or the libraries of the index matching a search; each one
// installed, updated or removed as a task of the tab (output in the Output panel, the sketch's
// language server restarted to see its headers), included in a sketch source, its examples
// copied into the workspace as new sketches. Loaded with the panel (`React.lazy`) or by the
// palette's commands (`import()`): never on the start-up path.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { ArduinoLibrary, CoreAction } from '../lib/boards/backend';
import { loadedEditorPort } from '../lib/ai/editorPort';
import { addIncludes, exampleName, headersOf, withIncludes } from '../lib/boards/libraries';
import { onDisk } from '../lib/locations';
import { isSketchSource } from '../editor/arduino';
import { activeSketch, fqbnOf, restartSketchServers, useBoards, type BoardsChoice } from './boards';
import { useEditors } from './editors';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export interface TabLibraries {
  /** The search typed; empty: the installed libraries. */
  query: string;
  /** What `libraries` shows: the installed ones (`''`) or the results of that query. */
  shown: string | null;
  libraries: readonly ArduinoLibrary[];
  loading: boolean;
  /** Library being installed, updated or removed. */
  busy: string | null;
}

const EMPTY: TabLibraries = { query: '', shown: null, libraries: [], loading: false, busy: null };
const NO_CHOICE: BoardsChoice = { sketch: null, fqbn: {}, port: {} };

interface LibrariesState {
  tabs: Record<string, TabLibraries>;
  setQuery(tabId: string, query: string): void;
  /** Lists the installed libraries (empty query) or searches the index; again with `force`. */
  load(tabId: string, force?: boolean): Promise<void>;
  /** Installs (`version`, else the latest), updates or removes a library, then lists again. */
  run(tabId: string, action: CoreAction, library: ArduinoLibrary, version?: string): Promise<void>;
  /** Adds the library's `#include` lines to the active sketch source (else the sketch's main file). */
  include(tabId: string, library: ArduinoLibrary): Promise<void>;
  /** Copies an example into the workspace as a new sketch, then opens it and makes it active. */
  openExample(tabId: string, path: string): Promise<void>;
}

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);

/** The active sketch of a tab and its board (the Boards toolbar's choice). */
function sketchOf(tabId: string) {
  const boards = useBoards.getState();
  const state = boards.tabs[tabId];
  const choice = boards.choices[tabOf(tabId)?.workspace?.path ?? ''] ?? NO_CHOICE;
  const sketch = state ? activeSketch(state, choice) : null;
  return { sketch, fqbn: fqbnOf(sketch, choice) };
}

/**
 * Adds `#include <header>` lines for the headers a sketch source lacks (Arduino IDE's "Include
 * library"), then shows the source at them. An open document is edited in its editor through
 * the editor's port (one undo step, unsaved like any typing): Monaco is never loaded for it, a
 * document is only open once the editor is. A file no editor shows is edited on the disk.
 * Returns false when every header was already included (the source is shown anyway).
 */
async function includeHeaders(
  tabId: string,
  root: string,
  path: string,
  headers: readonly string[],
): Promise<boolean> {
  const port = loadedEditorPort();
  const open = port?.documentText(tabId, path);
  let line = 1;
  let added = false;
  if (port && open !== undefined) {
    const insertion = addIncludes(open, headers);
    if (insertion) {
      const lines = open.split(/\r?\n/);
      const eol = open.includes('\r\n') ? '\r\n' : '\n';
      // After the last line of a text without a final line break: a break first.
      const past = insertion.line > lines.length;
      const at = past
        ? { line: lines.length - 1, character: lines[lines.length - 1].length }
        : { line: insertion.line - 1, character: 0 };
      const newText = past ? eol + insertion.text.replace(/\r?\n$/, '') : insertion.text;
      const failed = await port.applyEdits(tabId, root, [
        { path, edits: [{ range: { start: at, end: at }, newText }] },
      ]);
      if (failed.length) throw { code: 'io', subject: path };
      line = insertion.line + (newText.startsWith(eol) ? 1 : 0);
      added = true;
    }
  } else {
    const [fileRoot, filePath] = onDisk(root, path);
    const file = await backend.readFile(fileRoot, filePath);
    const insertion = addIncludes(file.text, headers);
    const next = withIncludes(file.text, headers);
    if (insertion && next !== null) {
      await backend.writeFile(fileRoot, filePath, next, file.encoding);
      line = insertion.line + (/^\r?\n/.test(insertion.text) ? 1 : 0);
      added = true;
    }
  }
  useEditors.getState().open(tabId, path, { pin: true, focus: true, at: { line, column: 1 } });
  return added;
}

/** Requests answered after a newer one are dropped (a search typed quickly). */
const latest = new Map<string, number>();
let sequence = 0;

export const useLibraries = create<LibrariesState>()((set, get) => {
  const update = (tabId: string, change: (l: TabLibraries) => Partial<TabLibraries>) =>
    set((s) => {
      if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });

  return {
    tabs: {},
    setQuery: (tabId, query) => update(tabId, () => ({ query })),
    async load(tabId, force) {
      const state = get().tabs[tabId] ?? EMPTY;
      const query = state.query.trim();
      if (!force && state.shown === query && !state.loading) return;
      const id = ++sequence;
      latest.set(tabId, id);
      update(tabId, () => ({ loading: true }));
      try {
        const libraries = query
          ? await backend.boards.librarySearch(query)
          : await backend.boards.libraries(sketchOf(tabId).fqbn);
        if (latest.get(tabId) !== id) return;
        update(tabId, () => ({ libraries, shown: query, loading: false }));
      } catch (error) {
        if (latest.get(tabId) !== id) return;
        update(tabId, () => ({ loading: false, shown: query }));
        notify.error(t('boards.libraries.loadFailed'), error);
      }
    },
    async run(tabId, action, library, version) {
      const workspace = tabOf(tabId)?.workspace;
      const name = library.name;
      if (!workspace || get().tabs[tabId]?.busy) return;
      update(tabId, () => ({ busy: name }));
      const error = await useOutput.getState().run({
        tabId,
        key: `boards:library:${name}`,
        kind: 'task',
        label: t(`boards.libraries.channel.${action}`, { name }),
        cwd: workspace.root,
        start: () =>
          backend.boards.libraryRun(tabId, action, name, version ?? null, workspace.root),
        onExit: (exit) => {
          update(tabId, () => ({ busy: null }));
          if (!exit) return;
          if (exit.code === 0) notify.success(t(`boards.libraries.${action}Done`, { name }));
          else if (!exit.killed) notify.error(t(`boards.libraries.${action}Failed`, { name }));
          // The sketches' servers read the libraries at start: they see the change once restarted.
          restartSketchServers(tabId);
          void get().load(tabId, true);
        },
      });
      if (error) {
        update(tabId, () => ({ busy: null }));
        notify.error(t(`boards.libraries.${action}Failed`, { name }), error);
      }
    },
    async include(tabId, library) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      const active = useEditors.getState().of(tabId).active;
      const path =
        active && isSketchSource(active) ? active : (sketchOf(tabId).sketch?.main ?? null);
      if (!path) {
        notify.info(t('boards.libraries.noSketch'));
        return;
      }
      try {
        const added = await includeHeaders(tabId, workspace.root, path, headersOf(library));
        if (!added) notify.info(t('boards.libraries.alreadyIncluded', { name: library.name }));
      } catch (error) {
        notify.error(t('boards.libraries.includeFailed', { name: library.name }), error);
      }
    },
    async openExample(tabId, path) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      // The new sketch runs on the board of the sketch active until now.
      const { fqbn } = sketchOf(tabId);
      try {
        const dir = await backend.boards.exampleCopy(path, workspace.root);
        const name = exampleName(dir);
        const relative = dir
          .slice(workspace.root.replace(/[\\/]+$/, '').length)
          .replace(/\\/g, '/')
          .replace(/^\/+/, '');
        useEditors.getState().open(tabId, `${relative}/${name}.ino`, { pin: true, focus: true });
        // The copy is a sketch of the workspace: listed again, then chosen in the toolbar.
        await useBoards.getState().load(tabId, true);
        useBoards.getState().chooseSketch(tabId, relative);
        if (fqbn) await useBoards.getState().chooseBoard(tabId, fqbn);
        notify.success(t('boards.libraries.exampleCopied', { name: relative }));
      } catch (error) {
        notify.error(t('boards.libraries.exampleFailed', { name: exampleName(path) }), error);
      }
    },
  };
});

export const useTabLibraries = (tabId: string) => useLibraries((s) => s.tabs[tabId] ?? EMPTY);

// A closed tab forgets its libraries.
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((tab) => tab.id));
  const tabs = useLibraries.getState().tabs;
  if (Object.keys(tabs).some((id) => !open.has(id)))
    useLibraries.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});
