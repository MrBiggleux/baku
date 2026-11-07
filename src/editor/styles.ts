// Sass (SCSS and indented syntax) and Less: "Go to definition" (F12, Ctrl+click) on the URL of
// an `@use`, `@forward` or `@import` opens the sheet it points to, with Sass's partials
// (`_name`), `_index` files, `~package` and bare packages of node_modules, and the include paths
// of angular.json (`stylePreprocessorOptions`). The rules are in lib/styles.ts.
import { backend } from '../lib/backend';
import { angularIncludePaths, importAt, importCandidates, joinPath } from '../lib/styles';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;
const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** Include paths per folder of the importing file (angular.json read once a minute). */
const includeCache = new Map<string, { at: number; paths: Promise<string[]> }>();

async function readText(root: string, path: string): Promise<string | null> {
  return backend
    .readFile(root, path)
    .then((f) => f.text)
    .catch(() => null);
}

/** The include paths of the nearest angular.json above the file. */
function includePaths(tabId: string, root: string, file: string): Promise<string[]> {
  const key = `${tabId}\n${dirOf(file)}`;
  const cached = includeCache.get(key);
  if (cached && Date.now() - cached.at < 60_000) return cached.paths;
  const paths = (async () => {
    for (let dir = dirOf(file); ; dir = dirOf(dir)) {
      const text = await readText(root, joinPath(dir, 'angular.json'));
      if (text !== null) {
        try {
          const relative = dir ? file.slice(dir.length + 1) : file;
          return angularIncludePaths(JSON.parse(text), dir, relative);
        } catch {
          return [];
        }
      }
      if (!dir) return [];
    }
  })();
  includeCache.set(key, { at: Date.now(), paths });
  return paths;
}

async function provide(model: monaco.editor.ITextModel, position: monaco.Position) {
  if (model.uri.scheme !== 'baku') return null;
  const tabId = model.uri.authority;
  const file = decodeURIComponent(model.uri.path.slice(1));
  const workspace = workspaceOf(tabId);
  if (!workspace) return null;
  const found = importAt(model.getValue(), model.getOffsetAt(position));
  if (!found) return null;
  const candidates = importCandidates(
    found.url,
    file,
    await includePaths(tabId, workspace.root, file),
  );
  // The first candidate that exists, in the order Sass and Less resolve them.
  for (const path of candidates.slice(0, 60)) {
    if ((await readText(workspace.root, path)) === null) continue;
    const start = model.getPositionAt(found.start);
    const end = model.getPositionAt(found.end);
    return [
      {
        originSelectionRange: new monaco.Range(
          start.lineNumber,
          start.column,
          end.lineNumber,
          end.column,
        ),
        uri: monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` }),
        range: new monaco.Range(1, 1, 1, 1),
      },
    ];
  }
  return null;
}

for (const language of ['scss', 'sass', 'less', 'css'])
  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition: (model, position) => provide(model, position),
  });
