// Navigation to a place in the workspace of a main tab (results of find in files, the error
// list, go to definition, go to file…), recorded in the navigation history (issue #41).
import { useEditors } from '../store/editors';
import { useExplorer } from '../store/explorer';
import { recordNavigation } from '../store/navigationHistory';
import { useWorkspace } from '../store/workspace';
import { isDecompiled } from './decompiled';
import { isEfDocument } from './ef/documents';
import { isWf3Document } from './wf3/documents';
import { isCompare } from './compare/documents';
import { markedId } from './locations';
import type { SolutionNode } from './types';

/** Keys of the solution folders leading to a project (`sf:/src`, `sf:/src/api`…), or null. */
function solutionFolders(nodes: SolutionNode[], project: string, parent = ''): string[] | null {
  for (const node of nodes) {
    if (node.type === 'project' && node.path === project) return [];
    if (node.type === 'folder') {
      const key = `${parent}/${node.name}`;
      const inner = solutionFolders(node.children, project, key);
      if (inner) return [`sf:${key}`, ...inner];
    }
  }
  return null;
}

/** Folders of a relative path, outermost first (`a/b/c.cs` → `a`, `a/b`). */
const folders = (path: string, from = '') => {
  const parts = path.split('/').slice(0, -1);
  const out: string[] = [];
  for (let i = 1; i <= parts.length; i++) {
    const dir = parts.slice(0, i).join('/');
    if (dir.length > from.length) out.push(dir);
  }
  return out;
};

/**
 * Reveals a file in the explorer of a tab: selects it and expands what leads to it (the
 * solution folders and the project that contains it in the Solution view, its folders in the
 * Files view; a file outside every project switches to the Files view).
 */
export function revealInExplorer(tabId: string, path: string) {
  // A document of an assembly (issue #78) is in no view of the explorer.
  if (isDecompiled(path) || isEfDocument(path) || isWf3Document(path) || isCompare(path)) return;
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace) return;
  const explorer = useExplorer.getState();
  const state = explorer.of(tabId);
  const keys: string[] = [];
  let view = workspace.kind === 'folder' ? 'files' : state.view;
  const attachedId = markedId(path);
  if (attachedId !== null && workspace.attached?.some((f) => f.id === attachedId)) {
    // An attached folder (issue #38): its row (`d:@<id>`, a root of both views since issue #66)
    // and its folders, the same keys in both views.
    keys.push(...folders(path).map((d) => `d:${d}`));
    for (const key of keys) explorer.toggle(tabId, key, true);
    explorer.select(tabId, `f:${path}`);
    return;
  }
  // The workspace folder is a row of the Files view when folders are attached.
  if (workspace.attached?.length) keys.push('root:');
  if (view === 'solution') {
    // The project whose folder is the deepest one containing the file.
    const project = workspace.solution.nodes.length
      ? findProject(workspace.solution.nodes, path)
      : null;
    const chain = project && solutionFolders(workspace.solution.nodes, project);
    if (project && chain) {
      const dir = project.split('/').slice(0, -1).join('/');
      keys.push('sln:', ...chain, `p:${project}`, ...folders(path, dir).map((d) => `d:${d}`));
    } else view = 'files';
  }
  if (view === 'files') keys.push(...folders(path).map((d) => `d:${d}`));
  if (view !== state.view) explorer.setView(tabId, view);
  for (const key of keys) explorer.toggle(tabId, key, true);
  explorer.select(tabId, `f:${path}`);
}

function findProject(nodes: SolutionNode[], path: string): string | null {
  let best: string | null = null;
  let depth = -1;
  const visit = (list: SolutionNode[]) => {
    for (const node of list) {
      if (node.type === 'folder') visit(node.children);
      else if (node.type === 'project') {
        const dir = node.path.split('/').slice(0, -1).join('/');
        const contains = dir === '' || path.startsWith(`${dir}/`);
        if (contains && dir.length > depth) {
          best = node.path;
          depth = dir.length;
        }
      }
    }
  };
  visit(nodes);
  return best;
}

/**
 * Opens a place of the workspace of a tab: `path` relative to its root, 1-based `line` and
 * `column` (UTF-16 units, as Monaco), `length` of the text to select. The file opens in the
 * editor (preview tab, as a single click in the explorer) and is revealed in the explorer.
 */
export function openLocation(
  tabId: string,
  path: string,
  line: number,
  column: number,
  length = 0,
) {
  recordNavigation(tabId);
  revealInExplorer(tabId, path);
  useEditors.getState().open(tabId, path, { at: { line, column, length } });
}

/**
 * Opens a file of the workspace of a tab from "Go to file" or "go to symbol" (issue #41): a
 * pinned tab with the focus, at a place when given, revealed in the explorer.
 */
export function goToFile(
  tabId: string,
  path: string,
  at?: { line: number; column: number; length?: number },
) {
  recordNavigation(tabId);
  revealInExplorer(tabId, path);
  useEditors.getState().open(tabId, path, { pin: true, focus: true, at });
}
