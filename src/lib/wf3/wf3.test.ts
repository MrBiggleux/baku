import { describe, expect, it } from 'vitest';
import {
  isWf3Document,
  parseWf3Document,
  toLocation,
  wf3DocumentPath,
  wf3DocumentTitle,
} from './documents';
import { activityAt, activityRows, activitySummary, parentKeys, sortedFindings } from './tree';
import type { Wf3Activity, Wf3Workflow } from './types';

const activity = (
  name: string,
  kind: Wf3Activity['kind'],
  children: Wf3Activity[] = [],
  properties: Wf3Activity['properties'] = [],
): Wf3Activity => ({ name, type: `${name}Type`, kind, properties, children });

const workflow: Wf3Workflow = {
  name: 'OrderWorkflow',
  fullName: 'Contoso.Orders.OrderWorkflow',
  kind: 'sequential',
  source: 'code',
  file: '/w/OrderWorkflow.designer.cs',
  root: activity('OrderWorkflow', 'sequential-workflow', [
    activity(
      'validate',
      'code',
      [],
      [{ name: 'ExecuteCode', value: 'OnValidate', kind: 'handler' }],
    ),
    activity('check', 'if-else', [
      activity(
        'ifBig',
        'if-else-branch',
        [activity('approve', 'custom')],
        [{ name: 'Condition', value: 'IsBigOrder', kind: 'rule-condition' }],
      ),
      activity('ifSmall', 'if-else-branch'),
    ]),
  ]),
  fields: [],
  ruleSets: [],
  conditions: [],
  findings: [
    { code: 'xoml-code-beside', severity: 'info' },
    { code: 'custom-activity', severity: 'warning', activity: 'approve', detail: 'Approve' },
  ],
  activityCount: 6,
  complexity: 2,
  recommended: 'csharp',
  recommendedBecause: ['simple'],
};

describe('WF3 documents', () => {
  it('round-trips the virtual path of a workflow', () => {
    const path = wf3DocumentPath({ project: 'src/W/W.csproj', fullName: 'A.B.OrderWorkflow' });
    expect(path).toBe('wf3:src/W/W.csproj#A.B.OrderWorkflow');
    expect(isWf3Document(path)).toBe(true);
    expect(parseWf3Document(path)).toEqual({
      project: 'src/W/W.csproj',
      fullName: 'A.B.OrderWorkflow',
    });
    expect(wf3DocumentTitle(path)).toBe('OrderWorkflow');
    expect(parseWf3Document('wf3:nothing')).toBeNull();
    expect(parseWf3Document('src/a.cs')).toBeNull();
  });

  it('turns absolute paths of the reader into workspace locations', () => {
    expect(toLocation('/w', '/w/src/A.cs')).toBe('src/A.cs');
    expect(toLocation('/w/', '/w/src/A.cs')).toBe('src/A.cs');
    expect(toLocation('/w', '/web/A.cs')).toBe('/web/A.cs');
    expect(toLocation('C:\\Repo', 'c:\\repo\\src\\A.cs')).toBe('src/A.cs');
  });
});

describe('WF3 activity tree', () => {
  it('lists the activities depth first, folded ones without their children', () => {
    const rows = activityRows(workflow, new Set());
    expect(rows.map((r) => `${r.depth}:${r.activity.name}`)).toEqual([
      '0:OrderWorkflow',
      '1:validate',
      '1:check',
      '2:ifBig',
      '3:approve',
      '2:ifSmall',
    ]);
    expect(rows[4].findings.map((f) => f.code)).toEqual(['custom-activity']);
    const folded = activityRows(workflow, new Set(['OrderWorkflow/check']));
    expect(folded.map((r) => r.activity.name)).toEqual(['OrderWorkflow', 'validate', 'check']);
    expect(folded[2].expanded).toBe(false);
    expect(parentKeys(workflow)).toEqual([
      'OrderWorkflow',
      'OrderWorkflow/check',
      'OrderWorkflow/check/ifBig',
    ]);
  });

  it('finds an activity by key and says what it does', () => {
    expect(activityAt(workflow, 'OrderWorkflow/check/ifBig')?.name).toBe('ifBig');
    expect(activityAt(workflow, 'OrderWorkflow/gone')).toBeNull();
    expect(activityAt(workflow, 'Other')).toBeNull();
    expect(activitySummary(workflow.root.children[0])).toBe('OnValidate');
    expect(activitySummary(workflow.root.children[1].children[0])).toBe('IsBigOrder');
    expect(activitySummary(workflow.root)).toBe('');
    expect(sortedFindings(workflow.findings)[0].severity).toBe('warning');
  });
});
