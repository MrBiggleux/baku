// Windows Workflow Foundation 3 migration assistant of each main tab (ADR 0020, WF-M1): the WF3
// projects of the workspace (found by the compile check's plan when it opens, `wf3` counts), the
// workflow model of each project read statically by `Baku.Wf3` (`wf3_read`, no build needed),
// the workflows opened as documents (`wf3:` paths), and their conversion (WF-M2): the dialog, the
// generated files written once previewed, the new project added to the solution and built, and
// the record of the workspace (`.baku/wf3/migration.json`). Only this store is on the start-up
// path (palette command); the panel, the workflow view and the dialog load on first use.
import { create } from 'zustand';
import { useWf3Dialog } from './wf3Dialog';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { createFiles } from '../lib/fileActions';
import { onDisk } from '../lib/locations';
import { editSolution } from '../lib/solutionActions';
import { hasSolutionFile } from '../lib/solutionEdit';
import type { Wf3Conversion, Wf3MigrationRecord } from '../lib/wf3/conversion';
import type { Wf3HostsResult } from '../lib/wf3/host';
import { REPORT_FILE, WF3_REPORT } from '../lib/wf3/report';
import { evaluableProjects } from './dotnet';
import { MIGRATION_RECORD, parseRecord, recordConversions } from '../lib/wf3/convert';
import { toLocation, wf3DocumentPath } from '../lib/wf3/documents';
import type { Wf3ReadResult } from '../lib/wf3/types';
import type { CompileCheckProject } from '../lib/types';
import { useBuild } from './build';
import { useCompileCheck } from './compileCheck';
import { notify } from './toasts';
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

/** Scanning the host code of a solution. */
export interface HostsScan {
  status: 'scanning' | 'done' | 'failed';
  result?: Wf3HostsResult;
  error?: unknown;
}

/** The conversion dialog: a project and the workflows chosen first. */
export interface ConvertDialog {
  tabId: string;
  /** Location of the WF3 project. */
  project: string;
  workflows: string[];
}

/** A conversion applied in this session (the record keeps the rest across sessions). */
export interface AppliedConversion {
  conversion: Wf3Conversion;
  /** Location of the generated project and of its report. */
  output: string;
  report: string;
  at: number;
}

interface Wf3State {
  /** By tab, then by project location. */
  tabs: Record<string, Record<string, ProjectRead>>;
  /** By tab: `.baku/wf3/migration.json` (`null`: none yet). */
  records: Record<string, Wf3MigrationRecord | null>;
  /** By tab, then by full name of the workflow. */
  applied: Record<string, Record<string, AppliedConversion>>;
  /** By tab: the host code of its solution (WF-M4). */
  hosts: Record<string, HostsScan>;
  /** Finds the host code of the solution of a tab (every C# project). */
  scanHosts(tabId: string): Promise<void>;
  /** Opens the migration report of the solution (reading what it needs). */
  openReport(tabId: string): void;
  /** Writes the report as Markdown at the root (`WF3-MIGRATION.md`) and opens it. */
  exportReport(tabId: string, markdown: string): Promise<void>;
  dialog: ConvertDialog | null;
  /** The dialog was opened once: its chunk stays mounted. */
  dialogLoaded: boolean;
  openConvert(dialog: ConvertDialog): void;
  closeConvert(): void;
  /** Reads the record of the workspace of a tab. */
  loadRecord(tabId: string): Promise<void>;
  /**
   * Writes a previewed conversion: the files (the first opened), the new project added to the
   * solution when asked, the record, then a build of the new project. False when it failed.
   */
  apply(
    tabId: string,
    project: string,
    conversion: Wf3Conversion,
    report: string,
    addToSolution: boolean,
  ): Promise<boolean>;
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
    records: {},
    applied: {},
    hosts: {},
    async scanHosts(tabId) {
      const workspace = workspaceOf(tabId);
      if (!workspace || get().hosts[tabId]?.status === 'scanning') return;
      const previous = get().hosts[tabId];
      set((s) => ({ hosts: { ...s.hosts, [tabId]: { ...previous, status: 'scanning' } } }));
      const root = workspace.root.replace(/[\\/]+$/, '');
      const projects = evaluableProjects(workspace.solution.nodes).map((p) => `${root}/${p}`);
      try {
        const result = await backend.wf3Hosts({ projects });
        set((s) => ({ hosts: { ...s.hosts, [tabId]: { status: 'done', result } } }));
      } catch (error) {
        set((s) => ({
          hosts: { ...s.hosts, [tabId]: { status: 'failed', error, result: previous?.result } },
        }));
      }
    },
    openReport(tabId) {
      useEditors.getState().open(tabId, WF3_REPORT, { pin: true });
      void get().readAll(tabId);
      void get().loadRecord(tabId);
      if (!get().hosts[tabId]) void get().scanHosts(tabId);
    },
    async exportReport(tabId, markdown) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      const location = onDisk(workspace.root, REPORT_FILE);
      try {
        await backend.writeFile(...location, markdown);
      } catch {
        try {
          await backend.createFile(...location, markdown);
        } catch (error) {
          notify.error(t('wf3.hosts.exportFailed'), error);
          return;
        }
      }
      useEditors.getState().open(tabId, REPORT_FILE, { pin: true, focus: true });
      notify.success(t('wf3.hosts.exported', { file: REPORT_FILE }));
    },
    dialog: null,
    dialogLoaded: false,
    openConvert: (dialog) => {
      useWf3Dialog.setState({ loaded: true });
      set({ dialog, dialogLoaded: true });
    },
    closeConvert: () => set({ dialog: null }),
    async loadRecord(tabId) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      const text = await backend
        .readFile(...onDisk(workspace.root, MIGRATION_RECORD))
        .then((f) => f.text)
        .catch(() => null);
      set((s) => ({ records: { ...s.records, [tabId]: parseRecord(text) } }));
    },
    async apply(tabId, project, conversion, report, addToSolution) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return false;
      const root = workspace.root;
      const output = toLocation(root, conversion.project.path);
      const dir = output.replace(/\/[^/]*$/, '');
      const reportPath = `${dir}/MIGRATION.md`;
      // The workflows first: the first file is opened.
      const files = [
        ...conversion.files
          .filter((f) => f.kind === 'workflow')
          .concat(conversion.files.filter((f) => f.kind !== 'workflow'))
          .map((f) => ({ path: toLocation(root, f.path), text: f.text })),
        { path: output, text: conversion.project.text },
        { path: reportPath, text: report },
      ];
      if (!(await createFiles(tabId, '', files))) return false;
      if (addToSolution && hasSolutionFile(workspace))
        await editSolution(
          tabId,
          [{ op: 'addProject', project: output }],
          t('wf3.convert.solutionFailed'),
          `p:${output}`,
        );
      // The record of the workspace (decision W6), shared through git.
      await get().loadRecord(tabId);
      const now = new Date().toISOString();
      const record = recordConversions(
        get().records[tabId] ?? null,
        conversion.workflows.map((w) => ({
          project,
          workflow: w.fullName,
          target: conversion.target,
          output,
          files: w.files.map((f) => toLocation(root, f)),
          convertedAt: now,
        })),
      );
      const text = `${JSON.stringify(record, null, 2)}\n`;
      try {
        await backend.writeFile(...onDisk(root, MIGRATION_RECORD), text);
      } catch {
        await backend
          .createFolder(...onDisk(root, '.baku/wf3'))
          .catch(() => undefined)
          .then(() => backend.createFile(...onDisk(root, MIGRATION_RECORD), text))
          .catch((error) => notify.error(t('wf3.convert.recordFailed'), error));
      }
      set((s) => ({
        records: { ...s.records, [tabId]: record },
        applied: {
          ...s.applied,
          [tabId]: {
            ...s.applied[tabId],
            ...Object.fromEntries(
              conversion.workflows.map((w) => [
                w.fullName,
                { conversion, output, report: reportPath, at: Date.now() },
              ]),
            ),
          },
        },
      }));
      notify.success(t('wf3.convert.done', { count: files.length }), output);
      // The compile check of the result: its errors go to the Error List.
      void useBuild.getState().build(tabId, 'build', output);
      return true;
    },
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
  const keep = <T>(by: Record<string, T>) =>
    Object.fromEntries(Object.entries(by).filter(([id]) => open.has(id)));
  const s = useWf3.getState();
  useWf3.setState({
    tabs: keep(tabs),
    records: keep(s.records),
    applied: keep(s.applied),
    hosts: keep(s.hosts),
  });
});
