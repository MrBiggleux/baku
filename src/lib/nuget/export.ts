// NuGet package manager: export of the installed packages with their conditions (issue #35).
// Pure (tested in export.test.ts): the window gives the rows of its list, their status and the
// translated labels; the backend saves the text (`saveText`).
import { relativeProject, severityName, type InstalledRow, type RowStatus } from './packages';
import type { NugetPackageMetadata, NugetProject, NugetProjectStyle } from './types';

export type ExportFormat = 'csv' | 'json' | 'markdown';
export const EXPORT_FORMATS: readonly ExportFormat[] = ['csv', 'json', 'markdown'];

/** One line per package (projects joined), or one per project using it. */
export type ExportGrouping = 'package' | 'project';

export type ExportColumn =
  | 'package'
  | 'projects'
  | 'frameworks'
  | 'installed'
  | 'latest'
  | 'available'
  | 'updateAvailable'
  | 'updateKind'
  | 'latestIncompatible'
  | 'vulnerable'
  | 'severity'
  | 'advisories'
  | 'deprecated'
  | 'deprecationReasons'
  | 'deprecationMessage'
  | 'alternate'
  | 'prerelease'
  | 'style'
  | 'file'
  | 'source';

export const EXPORT_COLUMNS: readonly ExportColumn[] = [
  'package',
  'projects',
  'frameworks',
  'installed',
  'available',
  'latest',
  'updateAvailable',
  'updateKind',
  'latestIncompatible',
  'vulnerable',
  'severity',
  'advisories',
  'deprecated',
  'deprecationReasons',
  'deprecationMessage',
  'alternate',
  'prerelease',
  'style',
  'file',
  'source',
];

export const DEFAULT_EXPORT_COLUMNS: readonly ExportColumn[] = [
  'package',
  'projects',
  'frameworks',
  'installed',
  'available',
  'latest',
  'updateAvailable',
  'vulnerable',
  'severity',
  'advisories',
  'deprecated',
  'deprecationReasons',
  'alternate',
];

/** Translated texts of the export (the window gives them: the lib has no `t`). */
export interface ExportLabels {
  columns: Record<ExportColumn, string>;
  yes: string;
  no: string;
  /** By `severityName`. */
  severities: Record<string, string>;
  /** `major`, `minor`, `patch`. */
  updateKinds: Record<string, string>;
  /** `packageReference`, `central`, `packagesConfig`. */
  styles: Record<string, string>;
  title: string;
  generated: string;
}

export interface ExportRow {
  row: InstalledRow;
  status: RowStatus;
}

export interface ExportOptions {
  format: ExportFormat;
  columns: readonly ExportColumn[];
  grouping: ExportGrouping;
  labels: ExportLabels;
  /** Name shown in the Markdown title. */
  scopeName: string;
  root: string;
  projects: readonly NugetProject[];
  metadata: Readonly<Record<string, NugetPackageMetadata>>;
  now?: Date;
}

export type CellValue = string | number | boolean | null | string[];

const projectName = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()!
    .replace(/\.\w+proj$/, '');

/** A line of the export: a package in every project of the row, or in one of them. */
interface Line {
  row: InstalledRow;
  status: RowStatus;
  projects: string[];
  versions: string[];
  frameworks: string[];
  files: string[];
  styles: string[];
}

function lines(rows: readonly ExportRow[], options: ExportOptions): Line[] {
  const byPath = new Map(options.projects.map((p) => [p.path, p]));
  const out: Line[] = [];
  for (const { row, status } of rows) {
    const uses =
      options.grouping === 'project'
        ? row.uses.map((u) => [u])
        : [row.uses.filter((u, i, all) => all.findIndex((x) => x.project === u.project) === i)];
    for (const group of uses) {
      const projects = group.map((u) => byPath.get(u.project));
      out.push({
        row,
        status,
        projects: group.map((u) => projectName(u.project)),
        versions:
          options.grouping === 'project' ? [group[0].version ?? ''].filter(Boolean) : row.versions,
        frameworks: [...new Set(projects.flatMap((p) => p?.targetFrameworks ?? []))],
        files: [...new Set(group.map((u) => u.file).filter((f): f is string => !!f))].map((f) =>
          relativeProject(options.root, f),
        ),
        styles: [
          ...new Set(projects.map((p) => p?.style).filter((s): s is NugetProjectStyle => !!s)),
        ],
      });
    }
  }
  return out;
}

/** The deprecation and vulnerabilities of the installed versions of a row. */
function problems(line: Line, options: ExportOptions) {
  const meta = options.metadata[line.row.id.toLowerCase()];
  const states = (meta?.states ?? []).filter((s) =>
    line.versions.some((v) => v === s.version || v === s.version.trim()),
  );
  return {
    advisories: [
      ...new Set(
        states.flatMap((s) => s.vulnerabilities.map((v) => v.advisoryUrl).filter(Boolean)),
      ),
    ] as string[],
    deprecation: states.find((s) => s.deprecation)?.deprecation,
  };
}

/** Raw value of a cell (typed, for JSON). */
export function cellValue(line: Line, column: ExportColumn, options: ExportOptions): CellValue {
  const { row, status } = line;
  const { advisories, deprecation } = problems(line, options);
  switch (column) {
    case 'package':
      return row.id;
    case 'projects':
      return line.projects;
    case 'frameworks':
      return line.frameworks;
    case 'installed':
      return line.versions;
    case 'latest':
      return status.latestIncompatible ?? status.latest ?? null;
    case 'available':
      return status.latest ?? null;
    case 'updateAvailable':
      return status.outdated;
    case 'updateKind':
      return status.outdated ? (status.updateKind ?? null) : null;
    case 'latestIncompatible':
      return !!status.latestIncompatible;
    case 'vulnerable':
      return status.severity >= 0;
    case 'severity':
      return status.severity >= 0 ? severityName(status.severity) : null;
    case 'advisories':
      return advisories;
    case 'deprecated':
      return status.deprecated;
    case 'deprecationReasons':
      return deprecation?.reasons ?? [];
    case 'deprecationMessage':
      return deprecation?.message ?? null;
    case 'alternate':
      return deprecation?.alternateId
        ? `${deprecation.alternateId}${deprecation.alternateRange ? ` ${deprecation.alternateRange}` : ''}`
        : null;
    case 'prerelease':
      return status.prerelease;
    case 'style':
      return line.styles;
    case 'file':
      return line.files;
    case 'source':
      return options.metadata[row.id.toLowerCase()]?.source ?? null;
  }
}

/** Text of a cell (translated booleans and names). */
export function cellText(line: Line, column: ExportColumn, options: ExportOptions): string {
  const value = cellValue(line, column, options);
  const { labels } = options;
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? labels.yes : labels.no;
  if (Array.isArray(value))
    return (column === 'style' ? value.map((s) => labels.styles[s] ?? s) : value).join('; ');
  if (column === 'severity') return labels.severities[value] ?? String(value);
  if (column === 'updateKind') return labels.updateKinds[value] ?? String(value);
  return String(value);
}

const csvCell = (text: string) => (/[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

export function toCsv(all: Line[], options: ExportOptions): string {
  const { columns, labels } = options;
  const head = columns.map((c) => csvCell(labels.columns[c])).join(',');
  const body = all.map((line) => columns.map((c) => csvCell(cellText(line, c, options))).join(','));
  // The BOM: Excel opens the file as UTF-8.
  return `\uFEFF${[head, ...body].join('\r\n')}\r\n`;
}

export function toJson(all: Line[], options: ExportOptions): string {
  const packages = all.map((line) =>
    Object.fromEntries(options.columns.map((c) => [c, cellValue(line, c, options)])),
  );
  return `${JSON.stringify(
    {
      scope: options.scopeName,
      generatedAt: (options.now ?? new Date()).toISOString(),
      count: packages.length,
      packages,
    },
    null,
    2,
  )}\n`;
}

const mdCell = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function toMarkdown(all: Line[], options: ExportOptions): string {
  const { columns, labels } = options;
  const date = (options.now ?? new Date()).toISOString().slice(0, 16).replace('T', ' ');
  return [
    `# ${labels.title} — ${options.scopeName}`,
    '',
    `_${labels.generated} ${date}_`,
    '',
    `| ${columns.map((c) => mdCell(labels.columns[c])).join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...all.map(
      (line) => `| ${columns.map((c) => mdCell(cellText(line, c, options))).join(' | ')} |`,
    ),
    '',
  ].join('\n');
}

/** The export text of the rows. */
export function exportPackages(rows: readonly ExportRow[], options: ExportOptions): string {
  const all = lines(rows, options);
  switch (options.format) {
    case 'csv':
      return toCsv(all, options);
    case 'json':
      return toJson(all, options);
    case 'markdown':
      return toMarkdown(all, options);
  }
}

export const exportExtension = (format: ExportFormat) =>
  ({ csv: 'csv', json: 'json', markdown: 'md' })[format];

/** `Contoso.Shop-packages-2026-11-04.csv`. */
export function exportFileName(scopeName: string, format: ExportFormat, now = new Date()) {
  const safe = scopeName.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'packages';
  return `${safe}-packages-${now.toISOString().slice(0, 10)}.${exportExtension(format)}`;
}
