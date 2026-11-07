import { describe, expect, it } from 'vitest';
import type { Wf3HostsResult } from './host';
import {
  adviceTarget,
  hostReport,
  isWf3Report,
  reportWorkflows,
  usagesByFile,
  type HostReportTexts,
  WF3_REPORT,
} from './report';
import type { Wf3Workflow } from './types';

const workflow = (name: string, recommended: 'csharp' | 'corewf', kind = 'sequential') =>
  ({
    name,
    fullName: `App.${name}`,
    kind,
    recommended,
    complexity: 2,
  }) as Wf3Workflow;

const hosts: Wf3HostsResult = {
  formatVersion: 1,
  usages: [
    {
      kind: 'create-workflow',
      project: '/w/H/H.csproj',
      file: '/w/H/Program.cs',
      line: 51,
      column: 9,
      code: 'runtime.CreateWorkflow(typeof(OrderWorkflow), order)',
      workflow: 'App.OrderWorkflow',
    },
    {
      kind: 'runtime',
      project: '/w/H/H.csproj',
      file: '/w/H/Program.cs',
      line: 22,
      column: 20,
      code: 'using (WorkflowRuntime runtime = new WorkflowRuntime())',
    },
    {
      kind: 'local-service-event',
      project: '/w/H/H.csproj',
      file: '/w/H/OrderService.cs',
      line: 12,
      column: 5,
      code: 'OrderApproved(null, `e`);',
      detail: 'IOrderService.OrderApproved',
    },
  ],
  persistence: { persistence: true, tracking: false, connectionStrings: ['WorkflowStore'] },
  problems: [],
  durationMs: 40,
};

const texts: HostReportTexts = {
  title: 'Report',
  intro: (date, target) => `On ${date}, advice for ${target}.`,
  workflows: 'Workflows',
  columns: ['Workflow', 'Project', 'Kind', 'Complexity', 'Recommended', 'Status'],
  kind: (w) => w.kind,
  target: (t) => t,
  converted: (c) => `converted to ${c.target}`,
  notConverted: 'to convert',
  hosts: 'Host code',
  noHosts: 'None.',
  usage: (u) => `${u.kind}${u.detail ? ` (${u.detail})` : ''}`,
  advice: (k) => `replace ${k}`,
  persistenceTitle: 'Persisted instances',
  persistence: (p) => `Connection strings: ${p.connectionStrings.join(', ')}`,
};

describe('WF3 migration report', () => {
  const record = {
    version: 1 as const,
    conversions: [
      {
        project: 'W/W.csproj',
        workflow: 'App.OrderWorkflow',
        target: 'corewf' as const,
        output: 'W.Modern/W.Modern.csproj',
        files: [],
        convertedAt: '2026-11-07T10:00:00.000Z',
      },
    ],
  };
  const workflows = reportWorkflows(
    [
      {
        project: 'W/W.csproj',
        workflows: [
          workflow('OrderWorkflow', 'corewf'),
          workflow('ShippingWorkflow', 'csharp'),
          workflow('Audit', 'csharp', 'activity'),
        ],
      },
    ],
    record,
  );

  it('lists the workflows with their conversion, composite activities left out', () => {
    expect(isWf3Report(WF3_REPORT)).toBe(true);
    expect(workflows.map((w) => [w.workflow.name, w.conversion?.target])).toEqual([
      ['OrderWorkflow', 'corewf'],
      ['ShippingWorkflow', undefined],
    ]);
  });

  it('gives the advice for the target the conversions chose, else the recommended one', () => {
    expect(adviceTarget(workflows)).toBe('corewf');
    const none = workflows.map((w) => ({ ...w, conversion: undefined }));
    expect(adviceTarget(none)).toBe('csharp');
    expect(adviceTarget([])).toBe('csharp');
  });

  it('groups the host code by file, by line', () => {
    const files = usagesByFile(hosts, '/w');
    expect(files.map((f) => f.file)).toEqual(['H/OrderService.cs', 'H/Program.cs']);
    expect(files[1].usages.map((u) => u.line)).toEqual([22, 51]);
  });

  it('writes the report of the solution', () => {
    const report = hostReport(workflows, hosts, '/w', 'corewf', texts, '2026-11-07');
    expect(report).toContain('On 2026-11-07, advice for corewf.');
    expect(report).toContain(
      '| `OrderWorkflow` | `W/W.csproj` | sequential | 2/5 | corewf | converted to corewf |',
    );
    expect(report).toContain(
      '| `ShippingWorkflow` | `W/W.csproj` | sequential | 2/5 | csharp | to convert |',
    );
    expect(report).toContain(
      "- [ ] `H/OrderService.cs:12`: local-service-event (IOrderService.OrderApproved)\n  `OrderApproved(null, 'e');`\n  → replace local-service-event",
    );
    expect(report.indexOf('Program.cs:22')).toBeLessThan(report.indexOf('Program.cs:51'));
    expect(report).toContain('## Persisted instances\n\nConnection strings: WorkflowStore');
    expect(hostReport(workflows, null, '/w', 'csharp', texts, 'd')).toContain('None.');
  });
});
