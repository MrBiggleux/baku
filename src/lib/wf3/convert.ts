// WF3 conversion, the UI's side (ADR 0020, WF-M2): the defaults of the new project (decision W6),
// the migration report written next to the generated code (decision W8, `MIGRATION.md`), and the
// record of the workspace (`.baku/wf3/migration.json`). Pure, tested (convert.test.ts).
import type { Wf3Conversion, Wf3ConvertRequest, Wf3MigrationRecord, Wf3Todo } from './conversion';
import { toLocation } from './documents';
import type { Wf3Workflow } from './types';

/** Where the record of the conversions is, relative to the workspace root. */
export const MIGRATION_RECORD = '.baku/wf3/migration.json';

/** Frameworks offered for the new project (LTS first). */
export const TARGET_FRAMEWORKS = ['net8.0', 'net10.0', 'net9.0'] as const;

const parentOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');
const nameOf = (path: string) => path.replace(/^.*[\\/]/, '');

/**
 * The new project next to the WF3 one (decision W6): `<Project>.Modern` in a sibling folder,
 * `net8.0`, its name as the root namespace.
 */
export function defaultOutput(wf3Project: string): Wf3ConvertRequest['output'] {
  const name = `${nameOf(wf3Project).replace(/\.\w+proj$/i, '')}.Modern`;
  return {
    name,
    directory: `${parentOf(parentOf(wf3Project))}/${name}`,
    targetFramework: 'net8.0',
    rootNamespace: name,
  };
}

/** Why the output cannot be used (a message key of `wf3.convert.problems`), `null` when it can. */
export function outputProblem(
  output: Wf3ConvertRequest['output'],
  root: string,
): 'name' | 'namespace' | 'outside' | null {
  if (!/^[A-Za-z_][\w.]*$/.test(output.name) || output.name.endsWith('.')) return 'name';
  if (!/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(output.rootNamespace)) return 'namespace';
  const location = toLocation(root, output.directory);
  if (location === output.directory.replace(/\\/g, '/').replace(/\/+$/, '') || !location)
    return 'outside';
  return null;
}

/** TODOs of a conversion by generated file (location), sorted by line. */
export function todosByFile(conversion: Wf3Conversion, root: string): Map<string, Wf3Todo[]> {
  const map = new Map<string, Wf3Todo[]>();
  for (const workflow of conversion.workflows)
    for (const todo of workflow.todos) {
      const file = toLocation(root, todo.file);
      map.set(file, [...(map.get(file) ?? []), todo]);
    }
  for (const list of map.values()) list.sort((a, b) => a.line - b.line);
  return map;
}

/** Texts of the report, in the UI language (given by the caller). */
export interface ReportTexts {
  title: string;
  intro: (source: string, target: string, date: string) => string;
  workflow: (name: string) => string;
  files: string;
  todos: string;
  none: string;
  /** The text of a TODO (its code translated, with its detail). */
  todo: (todo: Wf3Todo) => string;
  findings: string;
  persisted: string;
}

/**
 * `MIGRATION.md` of the new project: what was converted, each step left with its file and line
 * (relative to the new project), and what the persisted instances need (decision W8).
 */
export function migrationReport(
  conversion: Wf3Conversion,
  sourceProject: string,
  texts: ReportTexts,
  date: string,
): string {
  const base = parentOf(conversion.project.path);
  const relative = (file: string) => toLocation(base, file);
  const lines = [
    `# ${texts.title}`,
    '',
    texts.intro(nameOf(sourceProject), nameOf(conversion.project.path), date),
    '',
  ];
  for (const workflow of conversion.workflows) {
    lines.push(`## ${texts.workflow(workflow.fullName)}`, '', `${texts.files}:`, '');
    for (const file of workflow.files) lines.push(`- \`${relative(file)}\``);
    lines.push('', `${texts.todos}:`, '');
    if (!workflow.todos.length) lines.push(`- ${texts.none}`);
    for (const todo of [...workflow.todos].sort((a, b) =>
      a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file),
    ))
      lines.push(
        `- [ ] \`${relative(todo.file)}:${todo.line}\`${todo.activity ? ` (${todo.activity})` : ''}: ${texts.todo(todo)}`,
      );
    lines.push('');
  }
  lines.push(`## ${texts.findings}`, '', texts.persisted, '');
  return lines.join('\n');
}

/** The record with these conversions added (a workflow converted again replaces its entry). */
export function recordConversions(
  record: Wf3MigrationRecord | null,
  entries: Wf3MigrationRecord['conversions'],
): Wf3MigrationRecord {
  const kept = (record?.conversions ?? []).filter(
    (c) => !entries.some((e) => e.project === c.project && e.workflow === c.workflow),
  );
  return { version: 1, conversions: [...kept, ...entries] };
}

/** Reads `.baku/wf3/migration.json` (`null` when absent or not readable). */
export function parseRecord(text: string | null): Wf3MigrationRecord | null {
  if (!text) return null;
  try {
    const json = JSON.parse(text) as Wf3MigrationRecord;
    return json?.version === 1 && Array.isArray(json.conversions) ? json : null;
  } catch {
    return null;
  }
}

/** Workflows of a project that can be converted to a target now (CoreWF comes with WF-M3). */
export const convertible = (workflows: readonly Wf3Workflow[]) =>
  workflows.filter((w) => w.kind !== 'activity');

/** Packages the generated project references (`Name Version`), read from its `.csproj`. */
export function packageReferences(csproj: string): string[] {
  return [
    ...csproj.matchAll(/<PackageReference\s+Include="([^"]+)"(?:\s+Version="([^"]+)")?/g),
  ].map(([, name, version]) => (version ? `${name} ${version}` : name));
}
