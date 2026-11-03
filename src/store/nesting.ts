// File nesting of the explorer (issue #61), per main tab: the sources read by the engine
// (`.filenesting.json` of the root and of the projects, `DependentUpon` of the project files),
// read once per workspace and again when a project file or a rules file changes on disk, plus
// the `DependentUpon` of the MSBuild evaluations (store/dotnet.ts). `nestFolderOf` gives the
// nesting function of a tab, the same object while its sources do not change (its cache of
// folders is kept), for the tree and for the file operations.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import {
  folderNesting,
  parseNestingConfig,
  type NestFolder,
  type NestingConfig,
} from '../lib/nesting';
import type { EvaluatedProject, NestingInfo, SolutionNode, Workspace } from '../lib/types';
import { useDotnet } from './dotnet';
import { onFilesChanged } from './fsWatch';
import { useSettings } from './settings';
import { useWorkspace } from './workspace';

interface NestingTab {
  root: string;
  info: NestingInfo;
}

interface NestingState {
  tabs: Record<string, NestingTab>;
  /** Reads the sources of a workspace (once, unless `force`). */
  load(tabId: string, workspace: Workspace, force?: boolean): void;
}

const projectsOf = (nodes: readonly SolutionNode[]): string[] =>
  nodes.flatMap((n) =>
    n.type === 'project' ? [n.path] : n.type === 'folder' ? projectsOf(n.children) : [],
  );

const loading = new Set<string>();

export const useNesting = create<NestingState>()((set, get) => ({
  tabs: {},
  load(tabId, workspace, force) {
    const key = `${tabId}\n${workspace.root}`;
    const current = get().tabs[tabId];
    if ((!force && current?.root === workspace.root) || loading.has(key)) return;
    loading.add(key);
    void backend
      .nestingRead(workspace.root, projectsOf(workspace.solution.nodes))
      .then(
        (info) => set((s) => ({ tabs: { ...s.tabs, [tabId]: { root: workspace.root, info } } })),
        // Unreadable: the built-in rules alone.
        () =>
          set((s) => ({
            tabs: { ...s.tabs, [tabId]: { root: workspace.root, info: { projects: [] } } },
          })),
      )
      .finally(() => loading.delete(key));
  },
}));

const parse = (text: string | undefined): NestingConfig | null =>
  text ? parseNestingConfig(text) : null;
const dirOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** Nesting function of each tab, rebuilt when one of its sources changes. */
const built = new WeakMap<object, { evaluated: unknown; nest: NestFolder }>();
const BUILT_IN_ONLY: NestFolder = folderNesting({});

/**
 * Nesting of the folders of a tab (`null` when nesting is off). Pure on its inputs: the
 * explorer passes the store values it subscribes to.
 */
export function nestFolder(
  enabled: boolean,
  tab: NestingTab | undefined,
  evaluated: Readonly<Record<string, EvaluatedProject>> | undefined,
): NestFolder | null {
  if (!enabled) return null;
  if (!tab) return BUILT_IN_ONLY;
  const cached = built.get(tab);
  if (cached && cached.evaluated === evaluated) return cached.nest;
  const { info } = tab;
  const nest = folderNesting({
    solution: parse(info.solutionRules),
    projects: Object.fromEntries(
      info.projects.filter((p) => p.rules).map((p) => [dirOf(p.path), parse(p.rules)]),
    ),
    // The evaluation last: it wins over the Rust parse (same folder, same file).
    dependentUpon: [
      ...info.projects.flatMap((p) => p.dependentUpon),
      ...Object.values(evaluated ?? {}).flatMap((p) => p.dependentUpon ?? []),
    ],
  });
  built.set(tab, { evaluated, nest });
  return nest;
}

/** Nesting function of a tab from the stores (file operations, reveal). */
export function nestFolderOf(tabId: string): NestFolder | null {
  return nestFolder(
    useSettings.getState().fileNesting,
    useNesting.getState().tabs[tabId],
    useDotnet.getState().tabs[tabId]?.projects,
  );
}

// A project file or a rules file changed: the sources are read again.
onFilesChanged((tabId, root, files) => {
  const tab = useNesting.getState().tabs[tabId];
  if (!tab || tab.root !== root) return;
  if (files && !files.some((f) => /(\.(cs|fs|vb)proj|\.filenesting\.json)$/i.test(f))) return;
  const workspace = useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace;
  if (workspace) useNesting.getState().load(tabId, workspace, true);
});

// A closed tab forgets its sources.
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useNesting.getState().tabs;
  if (Object.keys(tabs).some((id) => !open.has(id)))
    useNesting.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});
