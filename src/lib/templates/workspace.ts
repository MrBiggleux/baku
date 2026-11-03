// What the "New from pattern" dialog reads around the pure engine (issue #55): the templates of
// every source, the facts of the folder of creation (`.editorconfig`, C# project, Angular
// workspace), the registration sites, and the files that already exist. Every read goes through
// the engine (`backend`), with the locations of the attached folders (lib/locations.ts).
import { backend } from '../backend';
import { projectOf } from '../fileTemplates';
import { joinName } from '../fileOps';
import { onDisk, relocate } from '../locations';
import type { Workspace } from '../types';
import { angularFacts, csharpFacts, type AngularFacts, type CSharpFacts } from './context';
import { configDirs, styleFor, type EditorConfigFile, type TextStyle } from './editorconfig';
import { registrationSites, type RegistrationSite } from './registration';
import {
  builtinTemplates,
  loadTemplate,
  loadTemplates,
  mergeTemplates,
  problemMessage,
  type RegisteredTemplate,
  type TemplateProblem,
  type TemplateReader,
} from './registry';

/** Folder of the workspace's own templates. */
export const WORKSPACE_TEMPLATES = '.baku/templates';

/** Reader of a root of the disk (workspace, attached folder, user folder, plugin folder). */
function readerAt(root: string): TemplateReader {
  return {
    list: (dir) =>
      backend.listFiles(root, dir, [], true).then(
        (entries) => entries.map((e) => ({ name: e.name, isDir: e.isDir })),
        () => [],
      ),
    read: (path) => backend.readFile(root, path).then((f) => f.text),
  };
}

/** Every template: built-in, plugins', user's and workspace's (the later ones win). */
export async function loadCatalogue(
  workspace: Workspace,
): Promise<{ templates: RegisteredTemplate[]; problems: TemplateProblem[] }> {
  const problems: TemplateProblem[] = [];
  const builtin = await builtinTemplates();
  problems.push(...builtin.problems);
  const [plugins, user, local] = await Promise.all([
    backend.plugins.list(workspace.path).then(
      async (list) => {
        const out: RegisteredTemplate[] = [];
        for (const plugin of list.plugins.filter((p) => p.active))
          for (const contribution of plugin.manifest.contributes?.templates ?? []) {
            const origin = `${plugin.manifest.id}/${contribution.path}`;
            try {
              out.push(
                await loadTemplate(readerAt(plugin.dir), contribution.path, 'plugin', {
                  plugin: plugin.manifest.id,
                  locales: plugin.locales,
                }),
              );
            } catch (error) {
              problems.push({ source: 'plugin', origin, message: problemMessage(error) });
            }
          }
        return out;
      },
      () => [],
    ),
    backend.templatesUserDir().then(
      async (dir) => {
        const loaded = await loadTemplates(readerAt(dir), '', 'user');
        problems.push(...loaded.problems.map((p) => ({ ...p, origin: `${dir}/${p.origin}` })));
        return loaded.templates;
      },
      () => [],
    ),
    loadTemplates(readerAt(workspace.root), WORKSPACE_TEMPLATES, 'workspace').then((loaded) => {
      problems.push(...loaded.problems);
      return loaded.templates;
    }),
  ]);
  return { templates: mergeTemplates(builtin.templates, plugins, user, local), problems };
}

/** Text of a location, `undefined` when it cannot be read. */
const textAt = (root: string, location: string) =>
  backend.readFile(...onDisk(root, location)).then(
    (f) => f.text,
    () => undefined,
  );

/** Folders from `dir` up to its root (an attached folder stops at its own root). */
function parents(dir: string): string[] {
  const attached = /^@[^/]+/.exec(dir)?.[0];
  if (!attached) return configDirs(dir);
  return configDirs(dir.slice(attached.length + 1)).map((d) => (d ? `${attached}/${d}` : attached));
}

/** Facts of the folder where the files go. */
export interface FolderFacts {
  /** `.editorconfig` files above the folder (paths relative to the folder's root). */
  editorconfig: EditorConfigFile[];
  csharp: CSharpFacts;
  /** C# project of the folder (path of the project file). */
  project?: string;
  /** Angular conventions, when an `angular.json` is above the folder. */
  angular: AngularFacts | null;
  /** Folder of `angular.json` (a location). */
  angularRoot?: string;
}

/**
 * Reads the facts of a folder: `.editorconfig` files, its C# project (the facts without the
 * MSBuild evaluation, which the dialog adds from store/dotnet.ts), its Angular workspace.
 */
export async function folderFacts(workspace: Workspace, dir: string): Promise<FolderFacts> {
  const root = workspace.root;
  const dirs = parents(dir);
  const configs = await Promise.all(
    dirs.map(async (d) => {
      const text = await textAt(root, joinName(d, '.editorconfig'));
      return text === undefined ? null : { dir: d.replace(/^@[^/]+\/?/, ''), text };
    }),
  );
  const project = projectOf(workspace.solution.nodes, dir);
  const isCSharp = project?.kind === 'c-sharp';
  const csharp = csharpFacts(isCSharp ? project : undefined, undefined, dir);
  let angular: AngularFacts | null = null;
  let angularRoot: string | undefined;
  for (const d of dirs) {
    const angularJson = await textAt(root, joinName(d, 'angular.json'));
    if (angularJson === undefined) continue;
    const packageJson = await textAt(root, joinName(d, 'package.json'));
    const relative = dir.slice(d.length).replace(/^\//, '');
    // File names around: the folder and the usual `src/app` of the project.
    const existing = (
      await Promise.all(
        [dir, joinName(d, 'src/app')].map((folder) =>
          backend.listFiles(...onDisk(root, folder), [], false).then(
            (entries) => entries.map((e) => e.name),
            () => [] as string[],
          ),
        ),
      )
    ).flat();
    angular = angularFacts({ angularJson, packageJson, dir: relative, existing });
    angularRoot = d;
    break;
  }
  return {
    editorconfig: configs.filter((c): c is EditorConfigFile => !!c),
    csharp,
    project: isCSharp ? project.path : undefined,
    angular,
    angularRoot,
  };
}

/** Style of a generated file (`path` relative to the folder of creation). */
export function styleOf(
  facts: FolderFacts,
  dir: string,
  path: string,
  language: 'csharp' | 'typescript',
): TextStyle {
  const relative = joinName(dir.replace(/^@[^/]+\/?/, ''), path);
  const fallback: TextStyle = {
    indent: 'space',
    size: language === 'csharp' || path.endsWith('.cs') ? 4 : 2,
    eol: '\n',
    finalNewline: true,
  };
  return styleFor(facts.editorconfig, relative, fallback);
}

/** Search results of the engine for a regular expression in some files, as paths. */
function searchPaths(
  root: string,
  query: string,
  include: string[],
  limit: number,
): Promise<string[]> {
  return new Promise((resolve) => {
    const paths: string[] = [];
    let cancel: (() => void) | null = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      cancel?.();
      resolve(paths);
    };
    const timer = setTimeout(finish, 5000);
    void backend
      .startSearch(
        root,
        {
          query,
          regex: true,
          caseSensitive: true,
          wholeWord: false,
          include,
          exclude: ['bin', 'obj', 'node_modules'],
          includeIgnored: false,
          maxResults: 200,
        },
        (update) => {
          if ('files' in update) {
            for (const file of update.files) if (paths.length < limit) paths.push(file.path);
            if (paths.length >= limit) finish();
          } else {
            clearTimeout(timer);
            finish();
          }
        },
      )
      .then(
        (stop) => {
          cancel = stop;
          if (done) stop();
        },
        () => finish(),
      );
  });
}

/**
 * Registration sites of the workspace for files created in `dir`: extension methods and
 * `Program.cs` files of the C# projects (the folder's project first).
 */
export async function findRegistrationSites(
  workspace: Workspace,
  dir: string,
): Promise<RegistrationSite[]> {
  const [root, relative] = onDisk(workspace.root, dir);
  const paths = await searchPaths(
    root,
    'IServiceCollection\\s+\\w+|\\.Services\\.Add|Create(Slim)?(Application)?Builder\\(',
    ['*.cs'],
    24,
  );
  const files = await Promise.all(
    paths.map(async (path) => {
      const text = await backend.readFile(root, path).then(
        (f) => f.text,
        () => '',
      );
      return { path: relocate(dir, path), text };
    }),
  );
  const project = projectOf(workspace.solution.nodes, dir);
  const projectDir = project ? project.path.split('/').slice(0, -1).join('/') : relative;
  return registrationSites(
    files.filter((f) => f.text),
    projectDir,
  );
}

/** Generated paths (locations) that already exist. */
export async function existingPaths(
  workspace: Workspace,
  paths: readonly string[],
): Promise<Set<string>> {
  const found = new Set<string>();
  const byDir = new Map<string, string[]>();
  for (const path of paths) {
    const at = path.lastIndexOf('/');
    const dir = at < 0 ? '' : path.slice(0, at);
    byDir.set(dir, [...(byDir.get(dir) ?? []), path]);
  }
  await Promise.all(
    [...byDir].map(async ([dir, inDir]) => {
      const names = await backend.listFiles(...onDisk(workspace.root, dir), [], true).then(
        (entries) => new Set(entries.map((e) => e.name.toLowerCase())),
        () => new Set<string>(),
      );
      for (const path of inDir)
        if (names.has(path.slice(path.lastIndexOf('/') + 1).toLowerCase())) found.add(path);
    }),
  );
  return found;
}
