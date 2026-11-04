// Rows of the EF panel (ADR 0018), pure and tested: projects of contexts, their contexts (found
// in the sources, or read by the probe), each context's entity types and migrations (with their
// status once listed by `dotnet ef`), a project's problem (build failed, cannot be probed), and
// the `.edmx` files. Flattened for keyboard navigation: a row's children follow it.
import { contextKey } from './documents';
import { entityLabel, storeName } from './graph';
import type { EfDiscovery, EfMigration, EfProject, SourceContext } from './types';
import type { ContextModel, MigrationsState, ProbeState } from '../../store/ef';

export type EfRow =
  | { kind: 'project'; key: string; depth: 0; project: EfProject; expanded: boolean }
  | {
      kind: 'context';
      key: string;
      depth: 1;
      project: string;
      name: string;
      source?: SourceContext;
      model?: ContextModel;
      expanded: boolean;
    }
  | {
      kind: 'entities' | 'migrations';
      key: string;
      depth: 2;
      project: string;
      context: string;
      count: number | null;
      expanded: boolean;
      loading: boolean;
    }
  | {
      kind: 'entity';
      key: string;
      depth: 3;
      project: string;
      context: string;
      name: string;
      label: string;
      detail?: string;
      file?: string;
      line?: number;
    }
  | {
      kind: 'migration';
      key: string;
      depth: 3;
      project: string;
      context: string;
      migration: EfMigration;
      file?: string;
    }
  | { kind: 'problem'; key: string; depth: 1; project: string; probe: ProbeState }
  | { kind: 'edmx-group'; key: string; depth: 0; count: number; expanded: boolean }
  | { kind: 'edmx'; key: string; depth: 1; path: string };

export interface TreeState {
  models: Readonly<Record<string, ContextModel>>;
  migrations: Readonly<Record<string, MigrationsState>>;
  probes: Readonly<Record<string, ProbeState>>;
  /** Rows whose default expansion the user changed. */
  toggled: ReadonlySet<string>;
  viewLabel: string;
}

/** Projects, contexts and the `.edmx` group start open; entity and migration lists closed. */
const openByDefault = (kind: EfRow['kind']) =>
  kind === 'project' || kind === 'context' || kind === 'edmx-group';

export const isExpanded = (kind: EfRow['kind'], key: string, toggled: ReadonlySet<string>) =>
  openByDefault(kind) !== toggled.has(key);

export function efRows(discovery: EfDiscovery, state: TreeState): EfRow[] {
  const rows: EfRow[] = [];
  const open = (kind: EfRow['kind'], key: string) => isExpanded(kind, key, state.toggled);
  for (const project of discovery.projects) {
    if (!project.framework) continue;
    const key = `p:${project.path}`;
    const expanded = open('project', key);
    rows.push({ kind: 'project', key, depth: 0, project, expanded });
    if (!expanded) continue;
    const probe = state.probes[project.path];
    if (probe?.status === 'failed')
      rows.push({
        kind: 'problem',
        key: `x:${project.path}`,
        depth: 1,
        project: project.path,
        probe,
      });
    // Contexts of the sources, then those only the probe found (a referenced assembly's).
    const names = project.contexts.map((c) => c.name);
    for (const model of Object.values(state.models))
      if (model.project === project.path && !names.includes(model.context))
        names.push(model.context);
    for (const name of names) {
      const id = contextKey(project.path, name);
      const ckey = `c:${id}`;
      const model = state.models[id];
      const source = project.contexts.find((c) => c.name === name);
      const cexpanded = open('context', ckey);
      rows.push({
        kind: 'context',
        key: ckey,
        depth: 1,
        project: project.path,
        name,
        source,
        model,
        expanded: cexpanded,
      });
      if (!cexpanded) continue;

      const entities: Extract<EfRow, { kind: 'entity' }>[] = model?.model
        ? model.model.entities.map((e) => ({
            kind: 'entity',
            key: `e:${id}:${e.name}`,
            depth: 3,
            project: project.path,
            context: name,
            name: e.name,
            label: entityLabel(e),
            detail: storeName(e, { view: state.viewLabel }),
          }))
        : (source?.entitySets ?? []).map((s) => ({
            kind: 'entity',
            key: `e:${id}:${s.entity}`,
            depth: 3,
            project: project.path,
            context: name,
            name: s.entity,
            label: s.entity,
            detail: s.name,
            file: s.file,
            line: s.line,
          }));
      const ekey = `g:${id}:entities`;
      const eexpanded = open('entities', ekey);
      rows.push({
        kind: 'entities',
        key: ekey,
        depth: 2,
        project: project.path,
        context: name,
        count: entities.length,
        expanded: eexpanded,
        loading: false,
      });
      if (eexpanded) rows.push(...entities);

      const listed = state.migrations[id];
      const sourceMigrations = project.migrations.filter(
        (m) => !m.context || m.context === name || names.length === 1,
      );
      const migrations: EfMigration[] = listed?.list
        ? [...listed.list]
        : sourceMigrations.map((m) => ({ id: m.id, name: m.name, applied: undefined }));
      const mkey = `g:${id}:migrations`;
      const mexpanded = open('migrations', mkey);
      rows.push({
        kind: 'migrations',
        key: mkey,
        depth: 2,
        project: project.path,
        context: name,
        count: listed?.list ? listed.list.length : sourceMigrations.length,
        expanded: mexpanded,
        loading: !!listed?.loading,
      });
      if (mexpanded)
        for (const migration of migrations)
          rows.push({
            kind: 'migration',
            key: `m:${id}:${migration.id}`,
            depth: 3,
            project: project.path,
            context: name,
            migration,
            file: project.migrations.find((m) => m.id === migration.id)?.file,
          });
    }
  }
  if (discovery.edmx.length) {
    const key = 'edmx';
    const expanded = open('edmx-group', key);
    rows.push({ kind: 'edmx-group', key, depth: 0, count: discovery.edmx.length, expanded });
    if (expanded)
      for (const path of discovery.edmx)
        rows.push({ kind: 'edmx', key: `f:${path}`, depth: 1, path });
  }
  return rows;
}

/** The project and context a row belongs to (the toolbar's actions apply to them). */
export function rowScope(
  row: EfRow | undefined,
): { project: string; context: string | null } | null {
  if (!row) return null;
  switch (row.kind) {
    case 'project':
      return {
        project: row.project.path,
        context: row.project.contexts.length === 1 ? row.project.contexts[0].name : null,
      };
    case 'context':
      return { project: row.project, context: row.name };
    case 'entities':
    case 'migrations':
    case 'entity':
    case 'migration':
      return { project: row.project, context: row.context };
    case 'problem':
      return { project: row.project, context: null };
    default:
      return null;
  }
}
