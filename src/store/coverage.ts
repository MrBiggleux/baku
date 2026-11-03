// Code coverage of each main tab (issue #77, ADR 0014): the reports of the last run with
// coverage, by test project (paths of the reports mapped to workspace locations), merged by
// location for the editor (bands and line tints, editor/coverage.ts), whether the editor shows
// them, the coverage of the lines changed on the branch, and coverlet.console's download. The
// runs themselves are store/tests.ts's (`run(…, { coverage: true })`).
import {
  diffCoverage,
  fileTotals,
  mergeReports,
  reportTotals,
  toCobertura,
  type CoverageReport,
  type DiffCoverage,
  type FileCoverage,
  type Totals,
} from '@bestiaire/coverage';
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { coverageHtml, themePalette } from '../lib/coverage/html';
import { toWorkspacePath } from '../lib/diagnostics';
import type { ProjectView } from '../lib/tests/tree';
import type { InstallProgress, TestFramework } from '../lib/types';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** A covered file of a project, with its place in the workspace. */
export interface CoveredFile {
  /** Workspace location (`src/App/A.cs`, `@id/…` in an attached folder); `null`: outside. */
  location: string | null;
  file: FileCoverage;
  totals: Totals;
}

/** Coverage of one test project's run. */
export interface ProjectCoverage {
  /** Key of the test project (lib/tests/tree.ts). */
  key: string;
  name: string;
  framework: TestFramework;
  files: CoveredFile[];
  totals: Totals;
  report: CoverageReport;
}

export interface TabCoverage {
  /** Projects of the last run with coverage, in the order they ran. */
  projects: readonly ProjectCoverage[];
  /** Every project merged, by workspace location (the editor's view). */
  byLocation: Readonly<Record<string, FileCoverage>>;
  /** End of the last run with coverage (ms). */
  at: number | null;
  /** The editor shows the coverage (bands and tints). */
  show: boolean;
  /** Coverage of the lines changed on the branch, once asked for. */
  diff: { base: string; result: DiffCoverage } | null;
  diffLoading: boolean;
  /** coverlet.console being downloaded for this tab. */
  download: { tool: string; progress: InstallProgress | null } | null;
}

const EMPTY: TabCoverage = {
  projects: [],
  byLocation: {},
  at: null,
  show: true,
  diff: null,
  diffLoading: false,
  download: null,
};

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);

/** Report whose paths are the workspace locations (files outside the workspace left out). */
function byLocation(projects: readonly ProjectCoverage[]): Record<string, FileCoverage> {
  const reports = projects.map((project): CoverageReport => ({
    files: project.files.flatMap((f) =>
      f.location === null ? [] : [{ ...f.file, path: f.location }],
    ),
  }));
  return Object.fromEntries(mergeReports(reports).files.map((file) => [file.path, file]));
}

interface CoverageState {
  tabs: Record<string, TabCoverage>;
  /** A run with coverage starts: the previous results go. */
  begin(tabId: string): void;
  /** Coverage of a project's run (`cwd`: where it ran, for relative paths). */
  add(tabId: string, view: ProjectView, cwd: string, report: CoverageReport): void;
  clear(tabId: string): void;
  setShow(tabId: string, show: boolean): void;
  /** Coverage of the lines changed on the branch (git, main root). */
  loadDiff(tabId: string): Promise<void>;
  closeDiff(tabId: string): void;
  setDownload(tabId: string, download: TabCoverage['download']): void;
  /** Every project merged, paths as the reports give them (export). */
  merged(tabId: string): CoverageReport | null;
  exportCobertura(tabId: string): Promise<void>;
  exportHtml(tabId: string): Promise<void>;
}

export const useCoverage = create<CoverageState>()((set, get) => {
  const update = (tabId: string, change: (c: TabCoverage) => Partial<TabCoverage>) =>
    set((s) => {
      if (!tabOf(tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });
  return {
    tabs: {},

    begin: (tabId) =>
      update(tabId, (c) => ({ projects: [], byLocation: {}, at: null, diff: null, show: c.show })),

    add(tabId, view, cwd, report) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      const files = report.files.map((file): CoveredFile => ({
        location: toWorkspacePath(workspace.root, cwd, file.path, workspace.attached),
        file,
        totals: fileTotals(file),
      }));
      const project: ProjectCoverage = {
        key: view.key,
        name: view.project.name,
        framework: view.project.framework,
        files,
        totals: reportTotals(report),
        report,
      };
      update(tabId, (c) => {
        const projects = [...c.projects.filter((p) => p.key !== view.key), project];
        return { projects, byLocation: byLocation(projects), at: Date.now(), show: true };
      });
      // A diff already shown follows the new results.
      if (get().tabs[tabId]?.diff) void get().loadDiff(tabId);
    },

    clear: (tabId) => update(tabId, () => ({ projects: [], byLocation: {}, at: null, diff: null })),

    setShow: (tabId, show) => update(tabId, () => ({ show })),

    async loadDiff(tabId) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      update(tabId, () => ({ diffLoading: true }));
      try {
        const changes = await backend.coverageBranchChanges(workspace.root);
        const tab = get().tabs[tabId] ?? EMPTY;
        if (!changes) {
          update(tabId, () => ({ diffLoading: false, diff: null }));
          notify.info(t('coverage.diff.noRepository'));
          return;
        }
        // Locations of the main root are its relative paths: the report by location matches.
        const report: CoverageReport = { files: Object.values(tab.byLocation) };
        report.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
        update(tabId, () => ({
          diffLoading: false,
          diff: { base: changes.base, result: diffCoverage(report, changes.files) },
        }));
      } catch (error) {
        update(tabId, () => ({ diffLoading: false }));
        notify.error(t('coverage.diff.failed'), error);
      }
    },

    closeDiff: (tabId) => update(tabId, () => ({ diff: null })),

    setDownload: (tabId, download) => update(tabId, () => ({ download })),

    merged(tabId) {
      const projects = get().tabs[tabId]?.projects ?? [];
      return projects.length ? mergeReports(projects.map((p) => p.report)) : null;
    },

    async exportCobertura(tabId) {
      const report = get().merged(tabId);
      if (!report) return;
      const text = toCobertura(report, null, Math.floor(Date.now() / 1000));
      try {
        if (await backend.saveText('coverage.cobertura.xml', text))
          notify.flash(t('coverage.export.saved'));
      } catch (error) {
        notify.error(t('coverage.export.failed'), error);
      }
    },

    async exportHtml(tabId) {
      const tab = get().tabs[tabId];
      const workspace = tabOf(tabId)?.workspace;
      if (!tab?.projects.length || !workspace) return;
      const html = coverageHtml(
        workspace.name,
        tab.projects,
        tab.at ?? Date.now(),
        t,
        themePalette(),
      );
      try {
        if (await backend.saveText('coverage.html', html)) notify.flash(t('coverage.export.saved'));
      } catch (error) {
        notify.error(t('coverage.export.failed'), error);
      }
    },
  };
});

/** Coverage of a tab (React tip: a narrow selector, a stable empty value). */
export const useTabCoverage = (tabId: string) => useCoverage((s) => s.tabs[tabId] ?? EMPTY);

/** Coverage of a document of a tab for the editor (`null`: none, or hidden). */
export function coverageOf(tabId: string, location: string): FileCoverage | null {
  const tab = useCoverage.getState().tabs[tabId];
  return (tab?.show && tab.byLocation[location]) || null;
}

/* ── Microsoft.Testing.Extensions.CodeCoverage: its terms, once (ADR 0014, decision 9) ── */

const TERMS_KEY = 'baku-coverage-ms-terms';

export function termsSeen(): boolean {
  try {
    return localStorage.getItem(TERMS_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTermsSeen() {
  try {
    localStorage.setItem(TERMS_KEY, '1');
  } catch {
    // Private mode: the note comes again next time.
  }
}

/* ── coverlet.console's download, shown by the panels of its tab ─────────── */

let listening = false;
/** Follows the downloads of coverlet.console (once, on the first run with coverage). */
export function followDownloads() {
  if (listening) return;
  listening = true;
  backend.onTestsEvent((event) => {
    if (event.kind !== 'download') return;
    useCoverage
      .getState()
      .setDownload(event.tabId, { tool: event.tool, progress: event.progress ?? null });
  });
}

// A closed tab forgets its coverage.
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const tabs = useCoverage.getState().tabs;
  const kept = Object.fromEntries(
    Object.entries(tabs).filter(([id]) => {
      const now = state.tabs.find((tab) => tab.id === id)?.workspace;
      const before = previous.tabs.find((tab) => tab.id === id)?.workspace;
      return now && now === before;
    }),
  );
  if (Object.keys(kept).length !== Object.keys(tabs).length) useCoverage.setState({ tabs: kept });
});
