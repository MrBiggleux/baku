// Trees of values of the debugger (issue #42): scopes and their variables (Variables panel),
// watch expressions (Watch panel), expanded lazily (a node's children are asked for when it
// opens, by its `variablesReference`, valid until the program runs again) and flattened into
// rows for a virtualised list. Pure functions, tested in variables.test.ts.
import type { DapVariable } from '../types';

/** Children of a reference: loaded, being loaded, or failed. */
export type Children = readonly DapVariable[] | 'loading' | { error: string };

/** A root of a tree: a scope (Locals), or a watch expression. */
export interface TreeRoot {
  /** Unique among the roots. */
  key: string;
  name: string;
  value?: string;
  type?: string;
  /** > 0: has children. */
  ref: number;
  /** An evaluation that failed (watch): its message. */
  error?: string;
  /** Opened by default (the first scope). */
  open?: boolean;
}

/** A row of the flattened tree. */
export interface ValueRow {
  /** Path of names from the root (`l:Locals/order/Lines`): stays the same between stops. */
  key: string;
  depth: number;
  name: string;
  value: string;
  type?: string;
  ref: number;
  expanded: boolean;
  /** Its children are being loaded, or failed (`error`). */
  loading?: boolean;
  error?: string;
  /** The row of a root (scope or watch). */
  root?: boolean;
  /** Expression to evaluate it again (watch "add", copy). */
  evaluateName?: string;
}

/** Rows shown at most under one node (an array of a million items stays usable). */
export const MAX_CHILDREN = 1000;

/**
 * Rows of the trees: roots, then the children of the expanded nodes, depth first. A node is
 * expanded when its key is in `expanded` (or, for a root marked `open`, unless its key is in
 * `collapsed`).
 */
export function flatten(
  roots: readonly TreeRoot[],
  children: ReadonlyMap<number, Children>,
  expanded: ReadonlySet<string>,
  collapsed: ReadonlySet<string> = new Set(),
): ValueRow[] {
  const rows: ValueRow[] = [];
  const visit = (ref: number, prefix: string, depth: number) => {
    const list = children.get(ref);
    if (list === undefined || list === 'loading') {
      rows[rows.length - 1].loading = true;
      return;
    }
    if (!Array.isArray(list)) {
      rows[rows.length - 1].error = (list as { error: string }).error;
      return;
    }
    for (const variable of list.slice(0, MAX_CHILDREN)) {
      const key = `${prefix}/${variable.name}`;
      const open = variable.variablesReference > 0 && expanded.has(key);
      rows.push({
        key,
        depth,
        name: variable.name,
        value: variable.value,
        type: variable.type,
        ref: variable.variablesReference,
        expanded: open,
        evaluateName: variable.evaluateName,
      });
      if (open) visit(variable.variablesReference, key, depth + 1);
    }
  };
  for (const root of roots) {
    const open =
      root.ref > 0 && (expanded.has(root.key) || (!!root.open && !collapsed.has(root.key)));
    rows.push({
      key: root.key,
      depth: 0,
      name: root.name,
      value: root.value ?? '',
      type: root.type,
      ref: root.ref,
      expanded: open,
      root: true,
      error: root.error,
      evaluateName: root.name,
    });
    if (open) visit(root.ref, root.key, 1);
  }
  return rows;
}

/** References whose children are needed and not asked for yet (expanded, not in `children`). */
export const missing = (rows: readonly ValueRow[], children: ReadonlyMap<number, Children>) =>
  rows.filter((r) => r.expanded && r.ref > 0 && !children.has(r.ref)).map((r) => r.ref);

/** Method of a frame without its parameters' namespaces (`Create(CreateOrderRequest request…)`). */
export function shortName(name: string): string {
  const open = name.indexOf('(');
  const method = open < 0 ? name : name.slice(0, open);
  const params = open < 0 ? '' : name.slice(open);
  const simple = params.replace(/[\w.]+\.(\w+)/g, '$1');
  return `${method.split('.').slice(-2).join('.')}${simple}`;
}
