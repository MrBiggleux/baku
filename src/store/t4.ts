// Generation of the T4 text templates with dotnet-t4 (Mono.TextTemplating, MIT): the project's
// local tool (`.config/dotnet-tools.json`) or the global `t4`; on Windows, a template of a
// .NET Framework project runs with Visual Studio's own `TextTransform.exe` when it is installed
// (Entity Framework 4 to 6 templates need the .NET Framework: `System.Data.Entity.Design`,
// `EnvDTE`), and both get Visual Studio's include folders (`EF.Utility.CS.ttinclude`). A
// template is transformed when it is saved, by a command (one, or all of the workspace), and
// before a .NET build for those its project declares with Visual Studio's custom tool
// (`TextTemplatingFileGenerator`; a runtime template, `TextTemplatingFilePreprocessor`,
// becomes a class) when it is newer than what it generated. A failure stops the build only when
// the generated file is missing (else it is compiled as it is, with a warning). Its errors are
// shown on the template (markers) and, before a build, in the Error List. Loaded by `import()`
// on first use.
import { isEngineError, t } from '../i18n';
import { backend } from '../lib/backend';
import type { Diagnostic } from '../lib/diagnostics';
import { allProjects } from '../lib/solutionEdit';
import {
  declaredTemplates,
  generatedFile,
  isLegacyProject,
  parseT4Error,
  t4Args,
  textTransformArgs,
  type DeclaredTemplate,
  type T4Error,
} from '../lib/t4';
import type { VisualStudioT4 } from '../lib/types';
import { reportT4Errors } from '../lib/t4Errors';
import { joinPath } from '../lib/tasks';
import { useDotnet } from './dotnet';
import { useOutput } from './output';
import { useSettingsDialog } from './settingsDialog';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;
const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

async function readText(root: string, path: string) {
  return backend
    .readFile(root, path)
    .then((f) => f.text)
    .catch(() => null);
}

/** A declared template with what its project says (root namespace, .NET Framework). */
type TemplateInfo = DeclaredTemplate & { rootNamespace?: string; legacy?: boolean };

/** Visual Studio's T4 tools, asked once. */
let visualStudio: Promise<VisualStudioT4 | null> | null = null;
const visualStudioT4 = () => (visualStudio ??= backend.t4VisualStudio().catch(() => null));

/**
 * Templates of each project file by absolute path, with its modification time: a build of a large
 * solution reads only the project files that changed (one `files_modified` for all).
 */
const projectTemplates = new Map<
  string,
  { modified: number; templates: DeclaredTemplate[]; legacy: boolean }
>();

/** The templates the projects declare, with the root namespace of their project. */
async function declared(tabId: string): Promise<TemplateInfo[]> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return [];
  const evaluated = useDotnet.getState().tabs[tabId]?.projects ?? {};
  const projects = allProjects(workspace.solution.nodes);
  const absolute = projects.map((p) => joinPath(workspace.root, p.path));
  const times = await backend.filesModified(absolute).catch(() => absolute.map(() => null));
  const lists = await Promise.all(
    projects.map(async (project, k) => {
      const modified = times[k];
      let known = modified === null ? undefined : projectTemplates.get(absolute[k]);
      if (!known || known.modified !== modified) {
        const text = await readText(workspace.root, project.path);
        known = {
          modified: modified ?? -1,
          templates:
            text && /TextTemplatingFile/i.test(text) ? declaredTemplates(text, project.path) : [],
          legacy: !!text && isLegacyProject(text),
        };
        if (modified !== null) projectTemplates.set(absolute[k], known);
      }
      if (!known.templates.length) return [];
      const rootNamespace =
        evaluated[project.path]?.rootNamespace ||
        project.path
          .split('/')
          .pop()!
          .replace(/\.\w+$/, '');
      return known.templates.map((d) => ({ ...d, rootNamespace, legacy: known.legacy }));
    }),
  );
  return lists.flat();
}

/** `dotnet tool run t4` when the workspace's tool manifest has dotnet-t4, else the global `t4`. */
async function tool(root: string): Promise<{ program: string; prefix: string[] }> {
  const manifest = await readText(root, '.config/dotnet-tools.json');
  return manifest && /"dotnet-t4"/i.test(manifest)
    ? { program: 'dotnet', prefix: ['tool', 'run', 't4', '--'] }
    : { program: 't4', prefix: [] };
}

/** The command of a template: Visual Studio's for a .NET Framework project, else dotnet-t4. */
async function commandOf(
  root: string,
  template: string,
  info?: TemplateInfo,
): Promise<{ program: string; args: string[] }> {
  const vs = await visualStudioT4();
  const includes = vs?.includeFolders ?? [];
  if (vs?.textTransform && info?.legacy && !info.preprocessed)
    return { program: vs.textTransform, args: textTransformArgs(template, includes) };
  const { program, prefix } = await tool(root);
  return {
    program,
    args: [...prefix, ...t4Args(template, info, info?.rootNamespace, includes)],
  };
}

export interface TransformResult {
  ok: boolean;
  errors: T4Error[];
}

/** Transforms one template (workspace path) in the Output panel. */
export async function transform(
  tabId: string,
  path: string,
  info?: TemplateInfo,
): Promise<TransformResult> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return { ok: false, errors: [] };
  const name = path.split('/').pop() ?? path;
  const absolute = joinPath(workspace.root, path);
  const found = info ?? (await declared(tabId)).find((d) => d.path === path);
  const { program, args } = await commandOf(workspace.root, absolute, found);
  const errors: T4Error[] = [];
  const ok = await new Promise<boolean>((resolve) => {
    void useOutput
      .getState()
      .run({
        tabId,
        key: `t4:${path}`,
        kind: 'task',
        label: t('t4.channel', { file: name }),
        cwd: joinPath(workspace.root, dirOf(path)),
        start: () =>
          backend.startProcess(tabId, {
            program,
            args,
            cwd: joinPath(workspace.root, dirOf(path)),
            profile: 'raw',
          }),
        onEntries(entries) {
          for (const entry of entries) {
            const error = parseT4Error(entry.text);
            if (error) errors.push(error);
          }
        },
        onExit: (exit) => resolve(exit?.code === 0),
      })
      .then((failure) => {
        if (!failure) return;
        // dotnet-t4 found neither on the PATH nor in `~/.dotnet/tools`: where to install it.
        if (isEngineError(failure) && failure.code === 'not-found')
          notify.action(t('t4.failed', { file: name }), t('t4.toolMissing'), {
            label: t('t4.installTool'),
            run: () => useSettingsDialog.getState().show('prerequisites'),
          });
        else notify.error(t('t4.failed', { file: name }), failure);
        resolve(false);
      });
  });
  reportT4Errors(tabId, path, errors);
  return { ok, errors };
}

/** After a save (editor/index.ts): the template saved. */
export async function transformOnSave(tabId: string, path: string) {
  if (!/\.tt$/i.test(path)) return;
  await transform(tabId, path);
}

/** Every `.tt` of the workspace ("transform all templates", as Visual Studio). */
export async function transformAll(tabId: string) {
  const workspace = workspaceOf(tabId);
  if (!workspace) return;
  const files = await backend
    .findFiles([workspace.root], '.tt', 500)
    .then((r) => r.matches.map((m) => m.path).filter((p) => /\.tt$/i.test(p)))
    .catch(() => [] as string[]);
  if (!files.length) {
    notify.info(t('t4.none'));
    return;
  }
  const infos = await declared(tabId);
  let done = 0;
  for (const path of files)
    if (
      (
        await transform(
          tabId,
          path,
          infos.find((d) => d.path === path),
        )
      ).ok
    )
      done++;
  if (done) notify.success(t('t4.transformed', { count: String(done) }));
}

/**
 * Before a .NET build (store/build.ts): the templates the projects declare that are newer than
 * what they generated (Visual Studio transforms on save, not on build). Their errors as
 * diagnostics of the Error List; `ok` false stops the build when a generated file is missing.
 */
export async function beforeBuild(
  tabId: string,
): Promise<{ ok: boolean; diagnostics: Diagnostic[] }> {
  const workspace = workspaceOf(tabId);
  const infos = await declared(tabId);
  const diagnostics: Diagnostic[] = [];
  if (!workspace || !infos.length) return { ok: true, diagnostics };
  const outputs = infos.map(generatedFile);
  const times = await backend
    .filesModified(
      infos.flatMap((info, k) => [
        joinPath(workspace.root, info.path),
        joinPath(workspace.root, outputs[k] ?? info.path),
      ]),
    )
    .catch(() => infos.flatMap(() => [null, null]));
  let ok = true;
  for (const [k, info] of infos.entries()) {
    const [template, output] = [times[2 * k], times[2 * k + 1]];
    const generated = outputs[k] !== null && output !== null;
    // Up to date: compiled as it is.
    if (generated && template !== null && template <= output) continue;
    const result = await transform(tabId, info.path, info);
    // A generated file is there: the build goes on with it, the failure as warnings.
    ok &&= result.ok || generated;
    const severity = (s: T4Error['severity']) => (result.ok || !generated ? s : 'warning');
    for (const error of result.errors)
      diagnostics.push({
        key: ['t4', info.path, error.line, error.column, error.message].join('\n'),
        severity: severity(error.severity),
        code: 'T4',
        message: error.message,
        project: null,
        projectName: '',
        file: info.path,
        printedFile: info.path,
        line: error.line,
        column: error.column,
      });
    if (!result.ok && generated)
      diagnostics.push({
        key: ['t4', info.path, 'kept'].join('\n'),
        severity: 'warning',
        code: 'T4',
        message: t('t4.keptOutput', { file: outputs[k]!.split('/').pop()! }),
        project: null,
        projectName: '',
        file: info.path,
        printedFile: info.path,
        line: 1,
        column: 1,
      });
  }
  return { ok, diagnostics };
}
