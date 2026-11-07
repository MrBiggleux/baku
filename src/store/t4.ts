// Generation of the T4 text templates with dotnet-t4 (Mono.TextTemplating, MIT): the project's
// local tool (`.config/dotnet-tools.json`) or the global `t4`. A template is transformed when it
// is saved, by a command (one, or all of the workspace), and before a .NET build for those its
// project declares with Visual Studio's custom tool (`TextTemplatingFileGenerator`; a runtime
// template, `TextTemplatingFilePreprocessor`, becomes a class). Its errors are shown on the
// template (markers) and, before a build, in the Error List. Loaded by `import()` on first use.
import { isEngineError, t } from '../i18n';
import { backend } from '../lib/backend';
import type { Diagnostic } from '../lib/diagnostics';
import { allProjects } from '../lib/solutionEdit';
import {
  declaredTemplates,
  parseT4Error,
  t4Args,
  type DeclaredTemplate,
  type T4Error,
} from '../lib/t4';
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

/** The templates the projects declare, with the root namespace of their project. */
async function declared(tabId: string): Promise<(DeclaredTemplate & { rootNamespace?: string })[]> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return [];
  const evaluated = useDotnet.getState().tabs[tabId]?.projects ?? {};
  const lists = await Promise.all(
    allProjects(workspace.solution.nodes).map(async (project) => {
      const text = await readText(workspace.root, project.path);
      if (!text || !/TextTemplatingFile/i.test(text)) return [];
      const rootNamespace =
        evaluated[project.path]?.rootNamespace ||
        project.path
          .split('/')
          .pop()!
          .replace(/\.\w+$/, '');
      return declaredTemplates(text, project.path).map((d) => ({ ...d, rootNamespace }));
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

export interface TransformResult {
  ok: boolean;
  errors: T4Error[];
}

/** Transforms one template (workspace path) in the Output panel. */
export async function transform(
  tabId: string,
  path: string,
  info?: DeclaredTemplate & { rootNamespace?: string },
): Promise<TransformResult> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return { ok: false, errors: [] };
  const name = path.split('/').pop() ?? path;
  const absolute = joinPath(workspace.root, path);
  const found = info ?? (await declared(tabId)).find((d) => d.path === path);
  const { program, prefix } = await tool(workspace.root);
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
            args: [...prefix, ...t4Args(absolute, found, found?.rootNamespace)],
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
 * Before a .NET build (store/build.ts): the templates the projects declare. Their errors as
 * diagnostics of the Error List; `ok` false stops the build, as Visual Studio's TransformAll.
 */
export async function beforeBuild(
  tabId: string,
): Promise<{ ok: boolean; diagnostics: Diagnostic[] }> {
  const infos = await declared(tabId);
  const diagnostics: Diagnostic[] = [];
  let ok = true;
  for (const info of infos) {
    const result = await transform(tabId, info.path, info);
    ok &&= result.ok;
    for (const error of result.errors)
      diagnostics.push({
        key: ['t4', info.path, error.line, error.column, error.message].join('\n'),
        severity: error.severity,
        code: 'T4',
        message: error.message,
        project: null,
        projectName: '',
        file: info.path,
        printedFile: info.path,
        line: error.line,
        column: error.column,
      });
  }
  return { ok, diagnostics };
}
