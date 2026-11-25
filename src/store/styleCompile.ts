// Compilation of Sass and Less sheets for the sites without a CLI that does it (ASP.NET MVC,
// AngularJS): the `compilerconfig.json` files of the "Web Compiler" Visual Studio extension say
// which source gives which CSS file. Saving a listed sheet (or a partial the entries may import)
// compiles it with `npx sass` or `npx lessc` (the machine's Node.js, packages from npm's cache)
// in the Output panel; a command compiles them all, another adds a sheet to the file.
// Angular projects need none of this: the Angular CLI compiles their styles.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { projectOf } from '../lib/fileTemplates';
import {
  addCompilerEntry,
  compileCommand,
  entriesFor,
  joinPath,
  parseCompilerConfig,
  styleLanguageOf,
  type CompileEntry,
} from '../lib/styles';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

const CONFIG = 'compilerconfig.json';
const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** The entries of every compilerconfig.json of a workspace, read again after 30 s or an edit. */
const cache = new Map<string, { at: number; entries: Promise<CompileEntry[]> }>();

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

function entriesOf(tabId: string, root: string): Promise<CompileEntry[]> {
  const cached = cache.get(tabId);
  if (cached && Date.now() - cached.at < 30_000) return cached.entries;
  const entries = (async () => {
    const configs = await backend
      .findFiles([root], CONFIG, 50)
      .then((r) =>
        r.matches
          .map((m) => m.path)
          .filter((p) => p.split('/').pop() === CONFIG && !p.includes('node_modules/')),
      )
      .catch(() => [] as string[]);
    const lists = await Promise.all(
      configs.map((path) =>
        backend
          .readFile(root, path)
          .then((f) => parseCompilerConfig(f.text, path))
          .catch(() => [] as CompileEntry[]),
      ),
    );
    return lists.flat();
  })();
  cache.set(tabId, { at: Date.now(), entries });
  return entries;
}

/** Compiles entries one after the other in the Output panel; true when all succeeded. */
async function compile(tabId: string, root: string, entries: readonly CompileEntry[]) {
  let ok = true;
  for (const entry of entries) {
    const { program, args } = compileCommand(entry);
    ok &&= await new Promise<boolean>((resolve) => {
      void useOutput
        .getState()
        .run({
          tabId,
          key: `styles:${entry.output}`,
          kind: 'task',
          label: t('styles.channel', { file: entry.input.split('/').pop() ?? entry.input }),
          cwd: root,
          start: () =>
            backend.startProcess(tabId, {
              program,
              args,
              cwd: root,
              env: { FORCE_COLOR: '0' },
              profile: 'npm',
            }),
          onExit: (exit) => resolve(exit?.code === 0),
        })
        .then((failure) => {
          if (failure) resolve(false);
        });
    });
  }
  return ok;
}

/** After a save (editor/index.ts): the entries of the sheet, or of the sheets that may import it. */
export async function compileOnSave(tabId: string, root: string, path: string) {
  if (path.split('/').pop() === CONFIG) {
    cache.delete(tabId);
    return;
  }
  if (!styleLanguageOf(path)) return;
  const targets = entriesFor(await entriesOf(tabId, root), path);
  if (targets.length) await compile(tabId, root, targets);
}

/** "Compile all style sheets": every entry of the workspace. */
export async function compileAll(tabId: string) {
  const workspace = workspaceOf(tabId);
  if (!workspace) return;
  cache.delete(tabId);
  const entries = await entriesOf(tabId, workspace.root);
  if (!entries.length) {
    notify.info(t('styles.none'), t('styles.noneHint'));
    return;
  }
  if (await compile(tabId, workspace.root, entries))
    notify.success(t('styles.compiled', { count: String(entries.length) }));
}

/**
 * "Add to the style compilation": the entry goes into the nearest compilerconfig.json above
 * the sheet, else a new one in the folder of its project (else beside it); then compiled.
 */
export async function addToCompilation(tabId: string, path: string) {
  const workspace = workspaceOf(tabId);
  const language = styleLanguageOf(path);
  if (!workspace || !language || language === 'css') return;
  const root = workspace.root;
  let config: string | null = null;
  let text: string | null = null;
  for (let dir = dirOf(path); ; dir = dirOf(dir)) {
    const candidate = joinPath(dir, CONFIG);
    const found = await backend
      .readFile(root, candidate)
      .then((f) => f.text)
      .catch(() => null);
    if (found !== null) {
      config = candidate;
      text = found;
      break;
    }
    if (!dir) break;
  }
  if (!config) {
    const project = projectOf(workspace.solution.nodes, dirOf(path));
    config = joinPath(project ? dirOf(project.path) : dirOf(path), CONFIG);
  }
  try {
    await backend.writeFile(root, config, addCompilerEntry(text, config, path));
  } catch (error) {
    notify.error(t('styles.addFailed'), error);
    return;
  }
  cache.delete(tabId);
  notify.success(t('styles.added', { file: path.split('/').pop() ?? path, config }));
  const entry = parseCompilerConfig(addCompilerEntry(text, config, path), config).find(
    (e) => e.input === path,
  );
  if (entry) await compile(tabId, root, [entry]);
}
