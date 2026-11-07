// Workflow documents of the editor area (ADR 0020, WF-M1): a workflow of a WF3 project opened as
// a tab, like the EF models (`lib/ef/documents.ts`). Their paths are virtual (`wf3:` prefix): the
// editor shows the workflow view for them, never Monaco, and they are not restored with the
// session (the model is read again by `Baku.Wf3`). `wf3:report` is the migration report of the
// solution (WF-M4).

import { t } from '../../i18n';

export const WF3_PREFIX = 'wf3:';

/** `wf3:<project location>#<full name of the workflow>`. */
export interface Wf3Document {
  /** The project file, as a location of the workspace. */
  project: string;
  fullName: string;
}

export const isWf3Document = (path: string) => path.startsWith(WF3_PREFIX);

export const wf3DocumentPath = (doc: Wf3Document) => `${WF3_PREFIX}${doc.project}#${doc.fullName}`;

export function parseWf3Document(path: string): Wf3Document | null {
  if (!isWf3Document(path)) return null;
  const body = path.slice(WF3_PREFIX.length);
  const at = body.lastIndexOf('#');
  if (at <= 0 || at === body.length - 1) return null;
  return { project: body.slice(0, at), fullName: body.slice(at + 1) };
}

/** Title of the tab: the class name of the workflow, or the migration report's title. */
export function wf3DocumentTitle(path: string): string {
  // The report of the solution (lib/wf3/report.ts, `wf3:report`).
  if (path === `${WF3_PREFIX}report`) return t('wf3.hosts.title');
  const doc = parseWf3Document(path);
  if (!doc) return path;
  return doc.fullName.slice(doc.fullName.lastIndexOf('.') + 1);
}

/**
 * An absolute path of the reader as a location of the workspace (`/w/src/A.cs` with the root
 * `/w` → `src/A.cs`); the path itself when it is outside the root. Windows separators are
 * accepted on both sides.
 */
export function toLocation(root: string, absolute: string): string {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = norm(root);
  const path = norm(absolute);
  const windows = /^[a-z]:\//i.test(base);
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (
    path.length > base.length &&
    same(path.slice(0, base.length), base) &&
    path[base.length] === '/'
  )
    return path.slice(base.length + 1);
  return path;
}
