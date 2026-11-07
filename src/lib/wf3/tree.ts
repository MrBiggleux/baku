// The activity tree of a workflow as rows (ADR 0020, WF-M1): the keyboard tree of the workflow
// view, folded or not, and what the views say about an activity in one line. Pure, tested.
import type { Wf3Activity, Wf3Finding, Wf3Workflow } from './types';

export interface ActivityRow {
  /** Path of names from the root (`OrderWorkflow/check/ifBig`): unique, stable. */
  key: string;
  activity: Wf3Activity;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Findings about this activity. */
  findings: Wf3Finding[];
}

/** Rows of the tree, depth first; children of a folded activity are left out. */
export function activityRows(workflow: Wf3Workflow, folded: ReadonlySet<string>): ActivityRow[] {
  const rows: ActivityRow[] = [];
  const byActivity = new Map<string, Wf3Finding[]>();
  for (const finding of workflow.findings)
    if (finding.activity)
      byActivity.set(finding.activity, [...(byActivity.get(finding.activity) ?? []), finding]);
  const walk = (activity: Wf3Activity, depth: number, parent: string) => {
    const key = parent ? `${parent}/${activity.name}` : activity.name;
    const expanded = !folded.has(key);
    rows.push({
      key,
      activity,
      depth,
      hasChildren: activity.children.length > 0,
      expanded,
      findings: byActivity.get(activity.name) ?? [],
    });
    if (expanded) for (const child of activity.children) walk(child, depth + 1, key);
  };
  walk(workflow.root, 0, '');
  return rows;
}

/** Keys of every activity that has children (to fold or unfold everything). */
export function parentKeys(workflow: Wf3Workflow): string[] {
  const keys: string[] = [];
  const walk = (activity: Wf3Activity, parent: string) => {
    const key = parent ? `${parent}/${activity.name}` : activity.name;
    if (activity.children.length) keys.push(key);
    for (const child of activity.children) walk(child, key);
  };
  walk(workflow.root, '');
  return keys;
}

/** The activity of a key (`null`: gone after a new read). */
export function activityAt(workflow: Wf3Workflow, key: string): Wf3Activity | null {
  const names = key.split('/');
  if (names[0] !== workflow.root.name) return null;
  let current: Wf3Activity | undefined = workflow.root;
  for (const name of names.slice(1)) {
    current = current?.children.find((c) => c.name === name);
    if (!current) return null;
  }
  return current ?? null;
}

/** Property names whose value says what an activity does, shown next to its name. */
const SUMMARY: Record<string, string[]> = {
  code: ['ExecuteCode'],
  'if-else-branch': ['Condition'],
  while: ['Condition'],
  delay: ['TimeoutDuration'],
  'set-state': ['TargetStateName'],
  'handle-external-event': ['EventName'],
  'call-external-method': ['MethodName'],
  policy: ['RuleSetReference', 'RuleSetName'],
  'invoke-workflow': ['TargetWorkflow'],
};

/** One line about an activity (`OnValidate`, `IsBigOrder`, `00:30:00`), or `''`. */
export function activitySummary(activity: Wf3Activity): string {
  for (const name of SUMMARY[activity.kind] ?? []) {
    const property = activity.properties.find((p) => p.name === name);
    if (property?.value) return property.value;
  }
  return '';
}

/** Findings of a workflow, warnings first. */
export const sortedFindings = (findings: readonly Wf3Finding[]) =>
  [...findings].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warning' ? -1 : 1));
