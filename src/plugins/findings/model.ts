// Findings of the plugins (SARIF-shaped, `@baku/plugin-api`): severity, fingerprint of a
// dismissal, filters, and the rows of the Findings panel (groups by rule, severity or file,
// flattened with their findings into one virtualised list, as the Error List). Pure functions,
// tested in model.test.ts; the panel is ui/FindingsPanel.tsx, the editor markers
// src/editor/plugins.ts.
import type { Finding, FindingRule } from '@baku/plugin-api';
import type { Dismissal } from '../types';

/** Security severities (from `security-severity`, as GitHub), then the plain levels. */
export const SEVERITIES = [
  'critical',
  'high',
  'medium',
  'low',
  'error',
  'warning',
  'note',
] as const;
export type Severity = (typeof SEVERITIES)[number];

const RANK: Record<Severity, number> = Object.fromEntries(
  SEVERITIES.map((s, i) => [s, i]),
) as Record<Severity, number>;

export function severityOf(finding: Finding, rule: FindingRule | undefined): Severity {
  const score = finding.securitySeverity ?? rule?.securitySeverity;
  if (typeof score === 'number' && score > 0) {
    if (score >= 9) return 'critical';
    if (score >= 7) return 'high';
    if (score >= 4) return 'medium';
    return 'low';
  }
  const level = finding.level ?? rule?.level ?? 'warning';
  return level === 'error' ? 'error' : level === 'warning' ? 'warning' : 'note';
}

/** Marker severity in the editor: errors for critical / high / error, and so on. */
export function editorLevel(severity: Severity): 'error' | 'warning' | 'info' {
  if (severity === 'critical' || severity === 'high' || severity === 'error') return 'error';
  if (severity === 'medium' || severity === 'warning') return 'warning';
  return 'info';
}

/**
 * What follows a finding when the code moves: the tool's primary location hash (CodeQL's
 * `primaryLocationLineHash`), another fingerprint, else the rule, the file and the message.
 */
export function fingerprintOf(finding: Finding): string {
  const prints = finding.fingerprints ?? {};
  const primary =
    prints.primaryLocationLineHash ??
    Object.keys(prints)
      .sort()
      .map((k) => prints[k])[0];
  if (primary) return `${finding.ruleId}:${primary}`;
  return `${finding.ruleId}|${finding.locations[0]?.path ?? ''}|${finding.message}`;
}

/** A SARIF message without its links to related locations (`[value](1)` → `value`). */
export const plainMessage = (message: string) => message.replace(/\[([^\]]+)\]\(\d+\)/g, '$1');

/** A collection of findings published by a plugin, in a workspace. */
export interface Collection {
  /** `<plugin id>/<collection>`. */
  key: string;
  pluginId: string;
  /** Plugin and collection names, translated. */
  label: string;
  rules: FindingRule[];
  findings: Finding[];
}

/** A finding as the panel shows it. */
export interface Item {
  key: string;
  collection: string;
  provider: string;
  finding: Finding;
  rule: FindingRule | undefined;
  severity: Severity;
  path: string;
  line: number;
  column: number;
  fingerprint: string;
  dismissed: Dismissal | undefined;
}

export function itemsOf(
  collections: readonly Collection[],
  dismissed: readonly Dismissal[],
): Item[] {
  const byPrint = new Map(dismissed.map((d) => [`${d.collection}\n${d.fingerprint}`, d]));
  const items: Item[] = [];
  for (const c of collections) {
    const rules = new Map(c.rules.map((r) => [r.id, r]));
    for (const finding of c.findings) {
      const rule = rules.get(finding.ruleId);
      const fingerprint = fingerprintOf(finding);
      const at = finding.locations[0];
      items.push({
        key: `${c.key}\n${finding.id}`,
        collection: c.key,
        provider: c.label,
        finding,
        rule,
        severity: severityOf(finding, rule),
        path: at?.path ?? '',
        line: at?.startLine ?? 0,
        column: at?.startColumn ?? 1,
        fingerprint,
        dismissed: byPrint.get(`${c.key}\n${fingerprint}`),
      });
    }
  }
  return items;
}

export type GroupBy = 'rule' | 'severity' | 'file' | 'none';
export const GROUP_BY: readonly GroupBy[] = ['severity', 'rule', 'file', 'none'];

export interface Filters {
  severities: ReadonlySet<Severity>;
  /** A collection key, or `all`. */
  provider: string;
  query: string;
  showDismissed: boolean;
}

export type Row =
  | {
      kind: 'group';
      key: string;
      label: string;
      count: number;
      severity: Severity;
      expanded: boolean;
    }
  | { kind: 'finding'; key: string; item: Item; grouped: boolean };

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byPlace = (a: Item, b: Item) =>
  RANK[a.severity] - RANK[b.severity] ||
  collator.compare(a.path, b.path) ||
  a.line - b.line ||
  a.column - b.column;

/** Items kept by the filters (the query searches rule, message, file and rule name). */
export function filterItems(items: readonly Item[], filters: Filters): Item[] {
  const query = filters.query.trim().toLowerCase();
  return items.filter(
    (i) =>
      filters.severities.has(i.severity) &&
      (filters.provider === 'all' || i.collection === filters.provider) &&
      (filters.showDismissed || !i.dismissed) &&
      (!query ||
        i.finding.ruleId.toLowerCase().includes(query) ||
        i.finding.message.toLowerCase().includes(query) ||
        i.path.toLowerCase().includes(query) ||
        (i.rule?.name ?? '').toLowerCase().includes(query)),
  );
}

/** Counts by severity, of the items not dismissed (toggles of the toolbar). */
export function countBySeverity(items: readonly Item[]): Record<Severity, number> {
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const i of items) if (!i.dismissed) counts[i.severity]++;
  return counts;
}

function groupOf(item: Item, groupBy: GroupBy): [string, string] {
  switch (groupBy) {
    case 'rule':
      return [
        `rule:${item.collection}:${item.finding.ruleId}`,
        item.rule?.shortDescription ?? item.rule?.name ?? item.finding.ruleId,
      ];
    case 'severity':
      return [`severity:${item.severity}`, item.severity];
    case 'file':
      return [`file:${item.path}`, item.path];
    default:
      return ['', ''];
  }
}

/** Rows of the panel: groups (worst severity first) and their findings, or the flat list. */
export function findingRows(
  items: readonly Item[],
  filters: Filters,
  groupBy: GroupBy,
  collapsed: ReadonlySet<string>,
): Row[] {
  const kept = filterItems(items, filters).sort(byPlace);
  if (groupBy === 'none')
    return kept.map((item) => ({ kind: 'finding', key: item.key, item, grouped: false }));
  const groups = new Map<string, { label: string; items: Item[] }>();
  for (const item of kept) {
    const [key, label] = groupOf(item, groupBy);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { label, items: [] }));
    group.items.push(item);
  }
  const ordered = [...groups].sort(
    ([, a], [, b]) =>
      RANK[a.items[0].severity] - RANK[b.items[0].severity] ||
      (groupBy === 'severity' ? 0 : collator.compare(a.label, b.label)),
  );
  const rows: Row[] = [];
  for (const [key, group] of ordered) {
    const expanded = !collapsed.has(key);
    rows.push({
      kind: 'group',
      key,
      label: group.label,
      count: group.items.length,
      severity: group.items[0].severity,
      expanded,
    });
    if (expanded)
      for (const item of group.items)
        rows.push({ kind: 'finding', key: item.key, item, grouped: true });
  }
  return rows;
}
