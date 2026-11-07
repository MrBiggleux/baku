// The migration report of a solution (ADR 0020, WF-M4, decision W8): its WF3 workflows and their
// conversion (from `.baku/wf3/migration.json`), the host code found by `Baku.Wf3 hosts` with what
// replaces it for the chosen target, and what the persisted instances need. Shown by the report
// view, exported as Markdown. Pure, tested (report.test.ts).
import type { Wf3ConvertTarget, Wf3MigrationRecord } from './conversion';
import { toLocation } from './documents';
import type { Wf3HostKind, Wf3HostsResult, Wf3HostUsage } from './host';
import type { Wf3Workflow } from './types';

/** The report document of the editor area (one per workspace). */
export const WF3_REPORT = 'wf3:report';
export const isWf3Report = (path: string) => path === WF3_REPORT;

/** Where the exported report goes, relative to the workspace root. */
export const REPORT_FILE = 'WF3-MIGRATION.md';

/** Order of the kinds in the report: how a host starts, runs, then what it plugs in. */
export const HOST_KINDS: readonly Wf3HostKind[] = [
  'runtime',
  'config',
  'start-runtime',
  'create-workflow',
  'start-instance',
  'instance-control',
  'runtime-event',
  'external-data-exchange',
  'local-service-event',
  'add-service',
  'sql-persistence',
  'sql-tracking',
  'scheduler',
  'dynamic-update',
  'wcf-workflow',
  'stop-runtime',
];

/** A workflow of the solution and its conversion, if any. */
export interface ReportWorkflow {
  /** Location of its WF3 project. */
  project: string;
  workflow: Wf3Workflow;
  conversion?: Wf3MigrationRecord['conversions'][number];
}

/** Workflows of the read projects with their record entry. */
export function reportWorkflows(
  projects: readonly { project: string; workflows: readonly Wf3Workflow[] }[],
  record: Wf3MigrationRecord | null,
): ReportWorkflow[] {
  return projects.flatMap(({ project, workflows }) =>
    workflows
      .filter((w) => w.kind !== 'activity')
      .map((workflow) => ({
        project,
        workflow,
        conversion: record?.conversions.find(
          (c) => c.project === project && c.workflow === workflow.fullName,
        ),
      })),
  );
}

/**
 * The target the advice is given for: the one most workflows were converted to, else the one
 * most of them are recommended.
 */
export function adviceTarget(workflows: readonly ReportWorkflow[]): Wf3ConvertTarget {
  const count = (target: Wf3ConvertTarget, pick: (w: ReportWorkflow) => string | undefined) =>
    workflows.filter((w) => pick(w) === target).length;
  const converted = (w: ReportWorkflow) => w.conversion?.target;
  if (workflows.some(converted))
    return count('corewf', converted) > count('csharp', converted) ? 'corewf' : 'csharp';
  const recommended = (w: ReportWorkflow) => w.workflow.recommended;
  return count('corewf', recommended) > count('csharp', recommended) ? 'corewf' : 'csharp';
}

/** Host usages by file (workspace locations), files in order, usages by line. */
export function usagesByFile(
  result: Wf3HostsResult,
  root: string,
): { file: string; usages: Wf3HostUsage[] }[] {
  const map = new Map<string, Wf3HostUsage[]>();
  for (const usage of result.usages) {
    const file = toLocation(root, usage.file);
    map.set(file, [...(map.get(file) ?? []), usage]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, usages]) => ({ file, usages: [...usages].sort((a, b) => a.line - b.line) }));
}

/** Texts of the exported report, in the UI language (given by the caller). */
export interface HostReportTexts {
  title: string;
  intro: (date: string, target: string) => string;
  workflows: string;
  /** Header cells: workflow, project, kind, complexity, recommended, status. */
  columns: [string, string, string, string, string, string];
  kind: (workflow: Wf3Workflow) => string;
  target: (target: Wf3ConvertTarget) => string;
  converted: (conversion: NonNullable<ReportWorkflow['conversion']>) => string;
  notConverted: string;
  hosts: string;
  noHosts: string;
  usage: (usage: Wf3HostUsage) => string;
  advice: (kind: Wf3HostKind) => string;
  persistenceTitle: string;
  persistence: (persistence: NonNullable<Wf3HostsResult['persistence']>) => string;
}

/** `WF3-MIGRATION.md`: the whole solution, to share with the team. */
export function hostReport(
  workflows: readonly ReportWorkflow[],
  hosts: Wf3HostsResult | null,
  root: string,
  target: Wf3ConvertTarget,
  texts: HostReportTexts,
  date: string,
): string {
  const cell = (text: string) => text.replace(/\|/g, '\\|');
  const lines = [`# ${texts.title}`, '', texts.intro(date, texts.target(target)), ''];
  lines.push(`## ${texts.workflows}`, '');
  lines.push(
    `| ${texts.columns.join(' | ')} |`,
    `| ${texts.columns.map(() => '---').join(' | ')} |`,
  );
  for (const w of workflows)
    lines.push(
      `| ${[
        `\`${w.workflow.name}\``,
        `\`${w.project}\``,
        texts.kind(w.workflow),
        `${w.workflow.complexity}/5`,
        texts.target(w.workflow.recommended),
        w.conversion ? texts.converted(w.conversion) : texts.notConverted,
      ]
        .map(cell)
        .join(' | ')} |`,
    );
  lines.push('', `## ${texts.hosts}`, '');
  const files = hosts ? usagesByFile(hosts, root) : [];
  if (!files.length) lines.push(texts.noHosts, '');
  for (const { file, usages } of files) {
    lines.push(`### \`${file}\``, '');
    for (const usage of usages)
      lines.push(
        `- [ ] \`${file}:${usage.line}\`: ${texts.usage(usage)}`,
        `  \`${usage.code.replace(/`/g, "'")}\``,
        `  → ${texts.advice(usage.kind)}`,
      );
    lines.push('');
  }
  if (hosts?.persistence)
    lines.push(`## ${texts.persistenceTitle}`, '', texts.persistence(hosts.persistence), '');
  return lines.join('\n');
}
