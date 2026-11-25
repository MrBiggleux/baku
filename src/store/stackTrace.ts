// Stack trace analysis window (components/stack/StackTraceDialog.tsx): the pasted trace and its
// frames found in the workspace (lib/stackTrace.ts), resolved through "Go to file" (the
// workspace's file index) and, for a frame without a location, the file named after its type.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { onDisk, workspaceRoots } from '../lib/locations';
import {
  bestSuffixMatch,
  frameSymbol,
  methodLine,
  parseTrace,
  type ResolvedFrame,
} from '../lib/stackTrace';
import { useWorkspace } from './workspace';

interface StackTraceState {
  open: boolean;
  text: string;
  /** Frames found, by line index of the trace. */
  resolved: Record<number, ResolvedFrame>;
  resolving: boolean;
  show(text?: string): void;
  hide(): void;
  setText(text: string): void;
  /** Finds the frames of the text in the active tab's workspace. */
  resolve(): Promise<void>;
}

const activeWorkspace = () => {
  const { tabs, activeId } = useWorkspace.getState();
  const tab = tabs.find((t) => t.id === activeId);
  return tab?.workspace ? { tabId: tab.id, workspace: tab.workspace } : null;
};

/** Revision of the text being resolved: a newer paste wins. */
let revision = 0;

export const useStackTrace = create<StackTraceState>()((set, get) => ({
  open: false,
  text: '',
  resolved: {},
  resolving: false,
  show(text) {
    set({ open: true, ...(text !== undefined ? { text, resolved: {} } : {}) });
    if (text) void get().resolve();
  },
  hide: () => set({ open: false }),
  setText(text) {
    set({ text, resolved: {} });
    void get().resolve();
  },

  async resolve() {
    const active = activeWorkspace();
    const text = get().text;
    const mine = ++revision;
    if (!active || !text.trim()) return;
    set({ resolving: true });
    const { workspace } = active;
    const roots = workspaceRoots(workspace);
    const prefixOf = new Map(roots.map((r) => [r.root, r.prefix]));
    // One search per file name, shared by the frames of that file.
    const searches = new Map<string, Promise<string[]>>();
    const candidates = (name: string) => {
      let found = searches.get(name.toLowerCase());
      if (!found) {
        found = backend
          .findFiles(
            roots.map((r) => r.root),
            name,
            60,
          )
          .then((r) =>
            r.matches
              .filter((m) => m.path.split('/').pop()!.toLowerCase() === name.toLowerCase())
              .map((m) => `${prefixOf.get(m.root) ?? ''}${m.path}`),
          )
          .catch(() => []);
        searches.set(name.toLowerCase(), found);
      }
      return found;
    };

    const resolved: Record<number, ResolvedFrame> = {};
    const lines = parseTrace(text);
    await Promise.all(
      lines.map(async (line, index) => {
        if (!line.frame || line.external) return;
        if (line.location) {
          const name = line.location.path.replace(/\\/g, '/').split('/').pop()!;
          const path = bestSuffixMatch(line.location.path, await candidates(name));
          if (path) resolved[index] = { text: line.text, path, line: line.location.line ?? 1 };
          return;
        }
        // No location (a Release build without its PDB): the type's file, at the method.
        const symbol = frameSymbol(line.text);
        if (!symbol) return;
        const path = bestSuffixMatch(`${symbol.type}.cs`, await candidates(`${symbol.type}.cs`));
        if (!path) return;
        const source = await backend
          .readFile(...onDisk(workspace.root, path))
          .then((f) => f.text)
          .catch(() => '');
        resolved[index] = { text: line.text, path, line: methodLine(source, symbol.method) };
      }),
    );
    if (mine === revision) set({ resolved, resolving: false });
  },
}));
