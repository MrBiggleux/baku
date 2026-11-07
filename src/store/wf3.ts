// Windows Workflow Foundation 3 migration assistant of each main tab (ADR 0020, WF-M1): the WF3
// projects of the workspace (found by the compile check's plan when it opens, `wf3` counts), the
// workflow model of each project read statically by `Baku.Wf3` (`wf3_read`, no build needed),
// and the workflows opened as documents (`wf3:` paths). Only this store is on the start-up path
// (palette command, explorer menu); the panel and the workflow view load on first use.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { toLocation, wf3DocumentPath } from '../lib/wf3/documents';
import type { Wf3ReadResult } from '../lib/wf3/types';
import type { CompileCheckProject } from '../lib/types';
import { useCompileCheck } from './compileCheck';
import { useEditors } from './editors';
import { useLayout } from './layout';
import { useWorkspace } from './workspace';

/** Reading a project: its model, or why it failed. */
export interface ProjectRead {
  status: 'reading' | 'done' | 'failed';
  result?: Wf3ReadResult;
  error?: unknown;
  readAt?: number;
}

interface Wf3State {
  /** By tab, then by project location. */
  tabs: Record<string, Record<string, ProjectRead>>;
  /** Reads (again) the workflows of a project of a tab (its location in the workspace). */
  read(tabId: string, project: string): Promise<void>;
  /** Reads every WF3 project of a tab not read yet (`force`: all again). */
  readAll(tabId: string, force?: boolean): Promise<void>;
  /** Opens a workflow as a document (reading its project first if needed). */
  openWorkflow(tabId: string, project: string, fullName: string): void;
  /** Shows the WF3 panel and reads the projects. */
  showPanel(tabId: string): void;
}

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** WF3 projects of a tab, as the compile check's plan found them (`[]` without a plan). */
export function wf3Projects(tabId: string): CompileCheckProject[] {
  return (useCompileCheck.getState().tabs[tabId]?.projects ?? []).filter((p) => p.wf3);
}

/** The location of a project of the plan (absolute in the plan) in the workspace of a tab. */
export const projectLocation = (tabId: string, project: CompileCheckProject) =>
  toLocation(workspaceOf(tabId)?.root ?? '', project.path);

export const useWf3 = create<Wf3State>()((set, get) => {
  const update = (tabId: string, project: string, read: ProjectRead) =>
    set((s) => ({ tabs: { ...s.tabs, [tabId]: { ...s.tabs[tabId], [project]: read } } }));
  return {
    tabs: {},
    async read(tabId, project) {
      const workspace = workspaceOf(tabId);
      if (!workspace || get().tabs[tabId]?.[project]?.status === 'reading') return;
      const previous = get().tabs[tabId]?.[project];
      // The last model stays shown while it is read again.
      update(tabId, project, { ...previous, status: 'reading' });
      const absolute = `${workspace.root.replace(/[\\/]+$/, '')}/${project}`;
      try {
        const result = await backend.wf3Read(absolute);
        update(tabId, project, { status: 'done', result, readAt: Date.now() });
      } catch (error) {
        update(tabId, project, { status: 'failed', error, result: previous?.result });
      }
    },
    async readAll(tabId, force) {
      const projects = wf3Projects(tabId).map((p) => projectLocation(tabId, p));
      const reads = get().tabs[tabId] ?? {};
      await Promise.all(
        projects.filter((p) => force || !reads[p]).map((p) => get().read(tabId, p)),
      );
    },
    openWorkflow(tabId, project, fullName) {
      useEditors.getState().open(tabId, wf3DocumentPath({ project, fullName }), { pin: true });
      if (!get().tabs[tabId]?.[project]) void get().read(tabId, project);
    },
    showPanel(tabId) {
      useLayout.getState().show('wf3');
      void get().readAll(tabId);
    },
  };
});

// A closed tab forgets its models.
useWorkspace.subscribe((state) => {
  const tabs = useWf3.getState().tabs;
  const open = new Set(state.tabs.map((tab) => tab.id));
  if (Object.keys(tabs).every((id) => open.has(id))) return;
  useWf3.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});
