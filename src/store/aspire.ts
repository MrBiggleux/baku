// .NET Aspire panel of each main tab: the AppHost projects of the solution and their app model
// read from the code (lib/aspire/appModel.ts), started as F5 / Ctrl+F5 would start them (the
// AppHost made the startup project), the dashboard's address read from the run's output, and
// the processes of the project resources, for "Attach the debugger" (lib/aspire/runtime.ts).
import { create } from 'zustand';
import { t } from '../i18n';
import {
  APP_HOST_FILES,
  isAppHost,
  parseAppModel,
  projectOfResource,
  type AppModel,
  type AspireResource,
} from '../lib/aspire/appModel';
import { isAppHostOutput, processesOf } from '../lib/aspire/runtime';
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import { openLocation } from '../lib/navigation';
import type { ProcessInfo, SolutionNode, Workspace } from '../lib/types';
import { useDebug } from './debug';
import { useDotnet } from './dotnet';
import type { OutputChannel } from './output';
import { useRun } from './run';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export interface AppHost {
  /** Project file, relative to the workspace root. */
  project: string;
  name: string;
  /** Folder of the project (relative, `/`). */
  folder: string;
  /** The file holding the model (`…/AppHost.cs`), or `null` when none was found. */
  file: string | null;
  model: AppModel;
  /** Solution project of each project resource (by resource name). */
  projects: Record<string, string>;
  /** Addresses of each project resource (its launch profile: the endpoints Aspire proxies). */
  urls: Record<string, string[]>;
}

interface TabAspire {
  appHosts: AppHost[] | null;
  loading: boolean;
  error: unknown;
  /** The AppHost shown (project path). */
  selected: string | null;
  /** Processes of the project resources (by resource name), while the AppHost runs. */
  processes: Record<string, ProcessInfo[]>;
}

const EMPTY: TabAspire = {
  appHosts: null,
  loading: false,
  error: null,
  selected: null,
  processes: {},
};

const workspaceOf = (tabId: string): Workspace | null =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** The C# projects of a solution (path, name). */
function projectsOf(workspace: Workspace): { name: string; path: string }[] {
  const out: { name: string; path: string }[] = [];
  const visit = (nodes: readonly SolutionNode[]) => {
    for (const node of nodes)
      if (node.type === 'folder') visit(node.children);
      else if (node.type === 'project' && /\.csproj$/i.test(node.path))
        out.push({
          name:
            node.name ||
            node.path
              .split('/')
              .pop()!
              .replace(/\.csproj$/i, ''),
          path: node.path,
        });
  };
  visit(workspace.solution.nodes);
  return out;
}

const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

async function readText(workspace: Workspace, path: string): Promise<string | null> {
  try {
    return (await backend.readFile(...onDisk(workspace.root, path))).text;
  } catch {
    return null;
  }
}

/** An AppHost's model and what it points to in the solution. */
async function loadAppHost(
  workspace: Workspace,
  project: { name: string; path: string },
  projects: readonly { name: string; path: string }[],
): Promise<AppHost> {
  const folder = folderOf(project.path);
  let file: string | null = null;
  let model: AppModel = { resources: [] };
  for (const name of APP_HOST_FILES) {
    const text = await readText(workspace, join(folder, name));
    if (text === null || !/DistributedApplication\.CreateBuilder/.test(text)) continue;
    file = join(folder, name);
    model = parseAppModel(text);
    break;
  }
  const resolved: Record<string, string> = {};
  for (const resource of model.resources) {
    const path = projectOfResource(resource, folder, projects);
    if (path) resolved[resource.name] = path;
  }
  const urls: Record<string, string[]> = {};
  await Promise.all(
    Object.entries(resolved).map(async ([name, path]) => {
      const profiles = await backend.launchProfiles(`${workspace.root}/${path}`).catch(() => []);
      const profile = profiles.find((p) => p.commandName === 'Project') ?? profiles[0];
      const list = (profile?.applicationUrl ?? '')
        .split(';')
        .map((u) => u.trim())
        .filter(Boolean);
      if (list.length) urls[name] = list;
    }),
  );
  return {
    project: project.path,
    name: project.name,
    folder,
    file,
    model,
    projects: resolved,
    urls,
  };
}

/** The Output channel of the tab's running (or last) AppHost, if any. */
export function appHostChannel(channels: readonly OutputChannel[]): OutputChannel | null {
  const found = channels.filter((c) => c.kind !== 'build' && isAppHostOutput(c.lines));
  return (
    found.find((c) => c.status === 'running' || c.status === 'starting') ?? found.at(-1) ?? null
  );
}

interface AspireState {
  tabs: Record<string, TabAspire>;
  of(tabId: string): TabAspire;
  /** Finds the AppHost projects of the solution and reads their models. */
  discover(tabId: string, force?: boolean): Promise<void>;
  select(tabId: string, project: string): void;
  /** Makes the AppHost the startup project, then runs it (Ctrl+F5) or debugs it (F5). */
  start(tabId: string, project: string, debug: boolean): Promise<void>;
  /** Reads again which project resources run (while the AppHost runs). */
  refreshProcesses(tabId: string): Promise<void>;
  /** Attaches the debugger to a project resource's process. */
  attach(tabId: string, resource: string): Promise<void>;
  /** Shows where a resource is added in the AppHost's code. */
  reveal(tabId: string, resource: AspireResource): void;
}

export const useAspire = create<AspireState>()((set, get) => {
  const update = (tabId: string, change: (s: TabAspire) => Partial<TabAspire>) =>
    set((s) => {
      if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });
  const selectedOf = (tabId: string) => {
    const state = get().of(tabId);
    return state.appHosts?.find((h) => h.project === state.selected) ?? state.appHosts?.[0] ?? null;
  };
  const assemblyOf = (tabId: string, project: string) =>
    useDotnet.getState().tabs[tabId]?.projects[project]?.assemblyName ??
    project
      .split('/')
      .pop()!
      .replace(/\.csproj$/i, '');

  return {
    tabs: {},
    of: (tabId) => get().tabs[tabId] ?? EMPTY,

    async discover(tabId, force) {
      const workspace = workspaceOf(tabId);
      const state = get().of(tabId);
      if (!workspace || state.loading || (state.appHosts && !force)) return;
      update(tabId, () => ({ loading: true, error: null }));
      try {
        const projects = projectsOf(workspace);
        const texts = await Promise.all(projects.map((p) => readText(workspace, p.path)));
        const hosts = projects.filter((_, i) => texts[i] !== null && isAppHost(texts[i]!));
        const appHosts = await Promise.all(hosts.map((h) => loadAppHost(workspace, h, projects)));
        update(tabId, (s) => ({
          appHosts,
          loading: false,
          selected: appHosts.some((h) => h.project === s.selected)
            ? s.selected
            : (appHosts[0]?.project ?? null),
        }));
      } catch (error) {
        update(tabId, () => ({ loading: false, error }));
      }
    },

    select: (tabId, project) => update(tabId, () => ({ selected: project })),

    async start(tabId, project, debug) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      useDebug.getState().setChoice(workspace.path, { project, profile: null, launch: 'startup' });
      if (debug) await useDebug.getState().start(tabId);
      else await useRun.getState().run(tabId);
    },

    async refreshProcesses(tabId) {
      const host = selectedOf(tabId);
      if (!host || !Object.keys(host.projects).length) return;
      let all: ProcessInfo[];
      try {
        all = await backend.listProcesses();
      } catch {
        return;
      }
      const processes: Record<string, ProcessInfo[]> = {};
      for (const [name, project] of Object.entries(host.projects)) {
        const found = processesOf(assemblyOf(tabId, project), all);
        if (found.length) processes[name] = found;
      }
      update(tabId, () => ({ processes }));
    },

    async attach(tabId, resource) {
      await get().refreshProcesses(tabId);
      const process = get().of(tabId).processes[resource]?.[0];
      if (!process) {
        notify.warning(t('aspire.notRunning', { name: resource }), t('aspire.notRunningHint'));
        return;
      }
      if (useDebug.getState().tabs[tabId]?.sessions.length) {
        notify.warning(t('aspire.debugBusy'), t('aspire.debugBusyHint'));
        return;
      }
      await useDebug.getState().attach(tabId, process);
    },

    reveal(tabId, resource) {
      const host = selectedOf(tabId);
      if (host?.file) openLocation(tabId, host.file, resource.line, 1);
    },
  };
});
