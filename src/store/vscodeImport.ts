// VS Code's launch configurations and tasks of a workspace, imported into Baku's own files
// (lib/import/vscodeWorkspace.ts). Offered once per workspace when it is opened (a notification
// with an Import button, if Baku has no configuration or task of its own yet), and on demand:
// the Launch Configurations editor and the Tasks panel have an "Import from VS Code" button,
// the palette a command.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { startupProjects } from '../lib/debug/launch';
import {
  currentPlatform,
  importLaunch,
  importTasks,
  VSCODE_LAUNCH,
  VSCODE_TASKS,
  withImported,
  type LaunchImport,
  type Note,
  type Skipped,
  type TasksImport,
} from '../lib/import/vscodeWorkspace';
import { isObject, parseJsonc } from '../lib/import/jsonc';
import type { LaunchFile, Workspace } from '../lib/types';
import { useDotnet } from './dotnet';
import { useLaunchConfigs } from './launchConfigs';
import { useTasks } from './tasks';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** The VS Code files a workspace has (`null`: absent or unreadable). */
export interface VscodeFiles {
  launch: string | null;
  tasks: string | null;
}

const readOrNull = (root: string, path: string) =>
  backend
    .readFile(root, path)
    .then((file) => file.text)
    .catch(() => null);

export const readVscodeFiles = async (root: string): Promise<VscodeFiles> => {
  const [launch, tasks] = await Promise.all([
    readOrNull(root, VSCODE_LAUNCH),
    readOrNull(root, VSCODE_TASKS),
  ]);
  return { launch, tasks };
};

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

const projectsOf = (tabId: string, workspace: Workspace) =>
  startupProjects(workspace, useDotnet.getState().tabs[tabId]?.projects);

/**
 * Configurations of a workspace's `.vscode/launch.json` that Baku's file (`existing`, the
 * editor's draft or the file on disk) does not have yet. `null`: no such file.
 */
export async function convertLaunch(
  tabId: string,
  existing: LaunchFile,
): Promise<LaunchImport | null> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return null;
  const text = await readOrNull(workspace.root, VSCODE_LAUNCH);
  if (text === null) return null;
  return importLaunch(text, {
    root: workspace.root,
    projects: projectsOf(tabId, workspace),
    existing,
    platform: currentPlatform(),
  });
}

/** One line per entry left out, and per entry imported without some of its fields. */
export function importDetail(skipped: readonly Skipped[], notes: readonly Note[]): string {
  const lines = skipped.map((s) =>
    t(`imports.workspace.skipped.${s.reason}`, { name: s.name, detail: s.detail ?? '' }),
  );
  for (const note of notes)
    lines.push(t('imports.workspace.notes', { name: note.name, fields: note.fields.join(', ') }));
  return lines.join('\n');
}

/** "2 launch configurations, 3 tasks" (the counts that are not zero). */
const counts = (configurations: number, tasks: number) =>
  [
    configurations ? t('imports.workspace.configurations', { count: configurations }) : '',
    tasks ? t('imports.workspace.tasks', { count: tasks }) : '',
  ]
    .filter(Boolean)
    .join(', ');

/** The result as a notification: what was imported, what was left out and why. */
function report(launch: LaunchImport | null, tasks: TasksImport | null, source: string): number {
  const configurations = (launch?.configurations.length ?? 0) + (launch?.compounds.length ?? 0);
  const custom = tasks?.tasks.length ?? 0;
  const detail = importDetail(
    [...(launch?.skipped ?? []), ...(tasks?.skipped ?? [])],
    [...(launch?.notes ?? []), ...(tasks?.notes ?? [])],
  );
  if (!configurations && !custom)
    notify.info(t('imports.workspace.nothing'), detail || undefined, { source });
  else
    (detail ? notify.warning : notify.success)(
      t('imports.workspace.done', { what: counts(configurations, custom) }),
      detail || undefined,
      { source },
    );
  return configurations + custom;
}

/**
 * Imports both files of a tab's workspace into `.baku/launch.json` and `.baku/tasks.json`
 * (written at once; an entry already in Baku's files is kept as it is).
 */
export async function importVscodeWorkspace(
  tabId: string,
  only?: 'launch' | 'tasks',
): Promise<void> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return;
  const root = workspace.root;
  try {
    const files = await readVscodeFiles(root);
    let launch: LaunchImport | null = null;
    let tasks: TasksImport | null = null;
    if (files.launch !== null && only !== 'tasks') {
      const existing = await useLaunchConfigs.getState().load(root);
      launch = importLaunch(files.launch, {
        root,
        projects: projectsOf(tabId, workspace),
        existing,
        platform: currentPlatform(),
      });
      if (launch.configurations.length || launch.compounds.length)
        await useLaunchConfigs.getState().save(root, withImported(existing, launch));
    }
    if (files.tasks !== null && only !== 'launch') {
      const existing = await backend.readCustomTasks(root).catch(() => []);
      tasks = importTasks(files.tasks, { root, existing, platform: currentPlatform() });
      if (tasks.tasks.length) {
        await backend.writeCustomTasks(root, [...existing, ...tasks.tasks]);
        void useTasks.getState().load(tabId, true);
      }
    }
    if (launch === null && tasks === null) {
      notify.info(t('imports.workspace.none'), undefined, { source: workspace.name });
      return;
    }
    report(launch, tasks, workspace.name);
  } catch (error) {
    notify.error(t('imports.workspace.failed'), error, { source: workspace.name });
  }
}

interface OfferState {
  /** Workspaces (their `path`) whose offer was answered or dismissed: not asked again. */
  answered: string[];
  answer: (path: string) => void;
}

/** Remembers the workspaces already asked (the offer comes once per workspace). */
export const useVscodeOffer = create<OfferState>()(
  persist(
    (set) => ({
      answered: [],
      answer: (path) =>
        set((s) => ({
          // The most recent 200 are enough (a list, not a growing set).
          answered: [path, ...s.answered.filter((p) => p !== path)].slice(0, 200),
        })),
    }),
    { name: 'baku.vscodeImport', version: 1 },
  ),
);

/** Counts of what a file would bring, for the offer's text. */
function countEntries(text: string | null, key: 'configurations' | 'tasks'): number {
  if (text === null) return 0;
  try {
    const json = parseJsonc(text);
    const list = isObject(json) ? json[key] : undefined;
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Automated browser (Playwright: screenshots, benchmarks): no offer over the page, unless
 * `?import` is in the address.
 */
const automated = () => {
  if (typeof navigator === 'undefined' || !navigator.webdriver) return false;
  try {
    return !new URLSearchParams(location.search).has('import');
  } catch {
    return true;
  }
};

/**
 * A workspace just opened in a tab: when it has VS Code configurations or tasks and Baku has
 * neither of its own, a notification offers to import them (once per workspace).
 */
export async function offerVscodeImport(tabId: string): Promise<void> {
  if (automated()) return;
  const workspace = workspaceOf(tabId);
  if (!workspace || useVscodeOffer.getState().answered.includes(workspace.path)) return;
  const files = await readVscodeFiles(workspace.root);
  const configurations = countEntries(files.launch, 'configurations');
  const tasks = countEntries(files.tasks, 'tasks');
  if (!configurations && !tasks) return;
  const [launchFile, custom] = await Promise.all([
    backend.readLaunchConfigurations(workspace.root).catch(() => null),
    backend.readCustomTasks(workspace.root).catch(() => null),
  ]);
  // Baku is already set up for this workspace (or its files cannot be read): nothing to offer.
  if (!launchFile || !custom || launchFile.configurations.length || custom.length) return;
  if (workspaceOf(tabId)?.path !== workspace.path) return;
  useVscodeOffer.getState().answer(workspace.path);
  notify.action(
    t('imports.workspace.offer'),
    t('imports.workspace.offerDetail', { what: counts(configurations, tasks) }),
    { label: t('imports.workspace.import'), run: () => void importVscodeWorkspace(tabId) },
  );
}

// A workspace opened in a tab (or another one in the same tab): the offer, once.
const seen = new Map<string, string>();
useWorkspace.subscribe((state) => {
  for (const tab of state.tabs) {
    const path = tab.workspace?.path;
    if (!path || seen.get(tab.id) === path) continue;
    seen.set(tab.id, path);
    void offerVscodeImport(tab.id);
  }
  for (const id of [...seen.keys()]) if (!state.tabs.some((tab) => tab.id === id)) seen.delete(id);
});
