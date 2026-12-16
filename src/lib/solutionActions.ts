// Solution editing (issue #34) around the engine call: confirmations, the workspace read again
// (the Rust fast stage parses the new solution), the MSBuild evaluations refreshed, failures
// notified. The host writes the `.sln` / `.slnx`; files on disk are only deleted when the user
// ticks "also delete the files", and then to the trash.
import { t } from '../i18n';
import { useDotnet } from '../store/dotnet';
import { useExplorer } from '../store/explorer';
import { useLayout } from '../store/layout';
import { useOutput } from '../store/output';
import { attempt, notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { backend } from './backend';
import { askConfirm, askConfirmOption } from './confirm';
import { dirOf } from './explorerTree';
import { renameEntry } from './fileActions';
import { createViteSpec, esprojText } from './frontendTemplates';
import { folderNames, hasSolutionFile, type SolutionItemRef } from './solutionEdit';
import type { NewProjectSpec, SolutionOperation, Workspace } from './types';

const workspaceOf = (tabId: string): Workspace | undefined =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? undefined;

/** Reads the workspace again, shows `reveal` (a row key) and evaluates the new projects. */
async function refresh(tabId: string, reveal?: string, path?: string) {
  await useWorkspace.getState().reload(tabId, path);
  const workspace = workspaceOf(tabId);
  if (!workspace) return;
  if (reveal) {
    // The folders leading to it open, so that it shows.
    const explorer = useExplorer.getState();
    explorer.toggle(tabId, 'sln:', true);
    explorer.select(tabId, reveal);
  }
  useDotnet.getState().evaluate(tabId, workspace, true);
}

/** Applies operations to the tab's solution; false when it failed (notified). */
export async function editSolution(
  tabId: string,
  operations: SolutionOperation[],
  failure: string,
  reveal?: string,
): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  if (!hasSolutionFile(workspace)) return false;
  const done = await attempt(failure, async () => {
    await backend.editSolution(tabId, workspace!.path, operations);
    return true;
  });
  if (!done) return false;
  await attempt(failure, () => refresh(tabId, reveal));
  return true;
}

/** Opens the folders of a solution folder path in the tree (keys `sf:/a`, `sf:/a/b`). */
export function expandFolder(tabId: string, folder: string) {
  const names = folderNames(folder);
  const explorer = useExplorer.getState();
  explorer.toggle(tabId, 'sln:', true);
  for (let i = 1; i <= names.length; i++)
    explorer.toggle(tabId, `sf:/${names.slice(0, i).join('/')}`, true);
}

/**
 * Removes a project from the solution after a confirmation; its files stay on disk unless
 * "also delete the files" is ticked (its folder then goes to the trash).
 */
export async function removeProject(tabId: string, path: string, name: string) {
  const { ok, option } = await askConfirmOption({
    title: t('dotnet.solution.removeProjectTitle', { name }),
    message: t('dotnet.solution.removeProjectMessage'),
    option: t('dotnet.solution.alsoDeleteFiles', { folder: dirOf(path) || '.' }),
    confirmLabel: t('dotnet.solution.remove'),
    danger: true,
  });
  if (!ok) return;
  const removed = await editSolution(
    tabId,
    [{ op: 'removeProject', project: path }],
    t('dotnet.solution.failed.remove', { name }),
  );
  if (!removed || !option) return;
  const workspace = workspaceOf(tabId);
  const dir = dirOf(path);
  if (!workspace) return;
  // A project at the root of the solution: its file alone, never the whole workspace.
  await attempt(t('dotnet.solution.failed.trash', { name }), () =>
    backend.trashFiles(workspace.root, [dir || path]),
  );
}

/** Removes a solution folder and what it holds from the solution (files stay on disk). */
export async function removeFolder(tabId: string, folder: string, name: string) {
  const ok = await askConfirm({
    title: t('dotnet.solution.removeFolderTitle', { name }),
    message: t('dotnet.solution.removeFolderMessage'),
    confirmLabel: t('dotnet.solution.remove'),
    danger: true,
  });
  if (!ok) return;
  await editSolution(
    tabId,
    [{ op: 'removeFolder', folder }],
    t('dotnet.solution.failed.remove', { name }),
  );
}

/** Removes a solution item from its folder (the file stays on disk). */
export function removeItem(tabId: string, folder: string, file: string) {
  return editSolution(
    tabId,
    [{ op: 'removeFile', folder, file }],
    t('dotnet.solution.failed.remove', { name: file.split('/').pop() ?? file }),
  );
}

/** Moves a project or a solution folder into a folder ('' = the root): a drop in the tree. */
export function moveItem(tabId: string, item: SolutionItemRef, to: string) {
  const operation: SolutionOperation =
    item.type === 'project'
      ? { op: 'move', project: item.path, ...(to ? { to } : {}) }
      : { op: 'move', folder: item.path, ...(to ? { to } : {}) };
  if (to) expandFolder(tabId, to);
  return editSolution(tabId, [operation], t('dotnet.solution.failed.move'));
}

/** `dotnet new` then the project in the solution; opens its folder in the tree. */
export async function createProject(tabId: string, spec: NewProjectSpec): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  if (!hasSolutionFile(workspace)) return false;
  const path = await attempt(t('dotnet.solution.failed.newProject', { name: spec.name }), () =>
    backend.newProject(tabId, workspace!.path, spec),
  );
  if (!path) return false;
  if (spec.folder) expandFolder(tabId, spec.folder);
  await attempt(t('dotnet.solution.failed.newProject', { name: spec.name }), () =>
    refresh(tabId, `p:${path}`),
  );
  notify.success(t('dotnet.solution.created', { name: spec.name }));
  return true;
}

/**
 * A front-end project (React with Vite, lib/frontendTemplates.ts): `npm create vite`, then
 * `npm install`, in the Output panel; then its `.esproj` is written and added to the solution.
 * Returns once started (the window closes; the Output panel follows the steps).
 */
export async function createFrontendProject(tabId: string, spec: NewProjectSpec): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return false;
  const label = t('dotnet.solution.frontend.channel', { name: spec.name });
  const key = `frontend:${spec.directory}`;
  const output = useOutput.getState();
  const directory = `${workspace.root}/${spec.directory}`;
  const finish = async () => {
    const project = `${spec.directory}/${spec.name}.esproj`;
    await attempt(t('dotnet.solution.failed.newProject', { name: spec.name }), () =>
      backend.createFile(workspace.root, project, esprojText()),
    );
    if (hasSolutionFile(workspace))
      await editSolution(
        tabId,
        [{ op: 'addProject', project, ...(spec.folder ? { to: spec.folder } : {}) }],
        t('dotnet.solution.failed.newProject', { name: spec.name }),
        `p:${project}`,
      );
    notify.success(t('dotnet.solution.created', { name: spec.name }));
  };
  useLayout.getState().show('output');
  const failed = await output.run({
    tabId,
    key,
    kind: 'task',
    label,
    cwd: workspace.root,
    start: () =>
      backend.startProcess(tabId, createViteSpec(spec.template, spec.directory, workspace.root)),
    onExit: (exit) => {
      if (exit?.code !== 0) return;
      // The dependencies, in the same channel.
      void output.run({
        tabId,
        key,
        kind: 'task',
        label,
        cwd: directory,
        keepOutput: true,
        start: () =>
          backend.startProcess(tabId, {
            program: 'npm',
            args: ['install'],
            cwd: directory,
            env: { FORCE_COLOR: '1' },
            profile: 'npm',
          }),
        onExit: (installed) => {
          if (installed?.code === 0) void finish();
        },
      });
    },
  });
  if (failed) notify.error(t('dotnet.solution.failed.newProject', { name: spec.name }), failed);
  return !failed;
}

/** Converts the `.sln` of the tab into a `.slnx` next to it, then opens the `.slnx` in the tab. */
export async function migrateSolution(tabId: string) {
  const workspace = workspaceOf(tabId);
  if (workspace?.kind !== 'sln') return;
  const ok = await askConfirm({
    title: t('dotnet.solution.migrateTitle'),
    message: t('dotnet.solution.migrateMessage', { name: workspace.name }),
    confirmLabel: t('dotnet.solution.migrate'),
  });
  if (!ok) return;
  const path = await attempt(t('dotnet.solution.failed.migrate'), () =>
    backend.migrateSolution(tabId, workspace.path),
  );
  if (!path) return;
  await attempt(t('dotnet.solution.failed.migrate'), () => refresh(tabId, 'sln:', path));
  notify.success(t('dotnet.solution.migrated', { name: path.split(/[\\/]/).pop() ?? path }));
}

/** Moves the entry `from` of a record keyed by workspace path to `to` (same record if absent). */
function moveKey<T>(record: Record<string, T>, from: string, to: string): Record<string, T> {
  if (!(from in record)) return record;
  const next = { ...record, [to]: record[from] };
  delete next[from];
  return next;
}

/**
 * Renames the tab's `.sln` / `.slnx` to `name` (its extension kept), with the files nested under
 * it when the user agrees, then reads the workspace again from its new path. What Baku keeps by
 * workspace path follows: its name in Baku, its recent entry, the debug choice, the AI history.
 */
export async function renameSolution(tabId: string, name: string): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  if (!workspace || !hasSolutionFile(workspace)) return false;
  const from = workspace.path;
  const file = from.split(/[\\/]/).pop() ?? from;
  const target = name.trim() + file.slice(file.lastIndexOf('.'));
  if (target === file) return true;
  if (!(await renameEntry(tabId, file, target))) return false;
  const to = from.slice(0, from.length - file.length) + target;
  useWorkspace.getState().followRename(from, to);
  // React tip: `setState` with a function outside React, on stores loaded with their features.
  void import('../store/debug').then(({ useDebug }) =>
    useDebug.setState((s) => ({ choices: moveKey(s.choices, from, to) })),
  );
  void import('../store/aiChat').then(({ useAiHistory }) =>
    useAiHistory.setState((s) => ({ byWorkspace: moveKey(s.byWorkspace, from, to) })),
  );
  const done = await attempt(t('dotnet.solution.failed.rename'), async () => {
    await refresh(tabId, 'sln:', to);
    return true;
  });
  if (done) notify.success(t('dotnet.solution.renamed', { name: target }));
  return !!done;
}
