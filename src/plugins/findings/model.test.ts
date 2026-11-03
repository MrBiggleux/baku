import { describe, expect, it } from 'vitest';
import type { Finding, FindingRule } from '@baku/plugin-api';
import {
  countBySeverity,
  editorLevel,
  findingRows,
  fingerprintOf,
  itemsOf,
  plainMessage,
  severityOf,
  SEVERITIES,
  type Collection,
  type Filters,
} from './model';
import type { Dismissal } from '../types';

const rules: FindingRule[] = [
  { id: 'cs/sql-injection', securitySeverity: 8.8, shortDescription: 'SQL injection' },
  { id: 'cs/useless', level: 'warning' },
  { id: 'S1135', level: 'note' },
];
const finding = (
  id: string,
  ruleId: string,
  path: string,
  line: number,
  extra: Partial<Finding> = {},
): Finding => ({
  id,
  ruleId,
  message: `${ruleId} at ${line}`,
  locations: [{ path, startLine: line }],
  ...extra,
});
const collection: Collection = {
  key: 'acme.codeql/codeql',
  pluginId: 'acme.codeql',
  label: 'CodeQL',
  rules,
  findings: [
    finding('1', 'cs/sql-injection', 'src/B.cs', 9, {
      fingerprints: { primaryLocationLineHash: 'h1' },
    }),
    finding('2', 'cs/useless', 'src/A.cs', 3),
    finding('3', 'S1135', 'src/A.cs', 1),
    finding('4', 'cs/sql-injection', 'src/A.cs', 20, { securitySeverity: 9.5 }),
  ],
};
const all: Filters = {
  severities: new Set(SEVERITIES),
  provider: 'all',
  query: '',
  showDismissed: false,
};

describe('findings', () => {
  it('derives the severity from security-severity, then the level', () => {
    expect(severityOf(collection.findings[0], rules[0])).toBe('high');
    expect(severityOf(collection.findings[3], rules[0])).toBe('critical');
    expect(severityOf(collection.findings[1], rules[1])).toBe('warning');
    expect(severityOf(collection.findings[2], rules[2])).toBe('note');
    expect(severityOf({ ...collection.findings[1], securitySeverity: 2 }, rules[1])).toBe('low');
    expect(editorLevel('critical')).toBe('error');
    expect(editorLevel('medium')).toBe('warning');
    expect(editorLevel('note')).toBe('info');
  });

  it('removes the links of SARIF messages to related locations', () => {
    expect(plainMessage('Depends on a [user-provided value](1) and [x](https://a.b).')).toBe(
      'Depends on a user-provided value and [x](https://a.b).',
    );
  });

  it('fingerprints a finding so that a dismissal survives moved code', () => {
    expect(fingerprintOf(collection.findings[0])).toBe('cs/sql-injection:h1');
    const moved = { ...collection.findings[1], locations: [{ path: 'src/A.cs', startLine: 30 }] };
    expect(fingerprintOf(moved)).toBe(fingerprintOf(collection.findings[1]));
  });

  it('groups by severity (worst first) and hides dismissed findings', () => {
    const dismissed: Dismissal[] = [
      {
        fingerprint: fingerprintOf(collection.findings[1]),
        collection: collection.key,
        ruleId: 'cs/useless',
        path: 'src/A.cs',
        reason: 'wont-fix',
        date: '2026-11-03',
      },
    ];
    const items = itemsOf([collection], dismissed);
    expect(items.find((i) => i.finding.id === '2')?.dismissed?.reason).toBe('wont-fix');
    expect(countBySeverity(items)).toMatchObject({ critical: 1, high: 1, warning: 0, note: 1 });
    const rows = findingRows(items, all, 'severity', new Set());
    expect(rows.map((r) => (r.kind === 'group' ? `#${r.label}` : r.item.finding.id))).toEqual([
      '#critical',
      '4',
      '#high',
      '1',
      '#note',
      '3',
    ]);
    const shown = findingRows(items, { ...all, showDismissed: true }, 'none', new Set());
    expect(shown.map((r) => r.key.split('\n')[1])).toEqual(['4', '1', '2', '3']);
  });

  it('groups by rule or file, collapses, filters by text and severity', () => {
    const items = itemsOf([collection], []);
    const byFile = findingRows(items, all, 'file', new Set(['file:src/B.cs']));
    expect(
      byFile.filter((r) => r.kind === 'group').map((r) => r.kind === 'group' && r.label),
    ).toEqual(['src/A.cs', 'src/B.cs']);
    expect(byFile.filter((r) => r.kind === 'finding')).toHaveLength(3);
    const byRule = findingRows(items, all, 'rule', new Set());
    expect(byRule[0]).toMatchObject({ kind: 'group', label: 'SQL injection', count: 2 });
    expect(findingRows(items, { ...all, query: 'S1135' }, 'none', new Set())).toHaveLength(1);
    expect(
      findingRows(items, { ...all, severities: new Set(['warning']) }, 'none', new Set()),
    ).toHaveLength(1);
  });
});
