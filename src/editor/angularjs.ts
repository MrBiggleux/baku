// AngularJS (1.x) "Go to definition" in templates and scripts (lib/angularjs.ts): the
// registrations of the workspace come from one search (cached a little), the templates of a
// `templateUrl` from "Go to file". Only answers in a workspace that registers something.
import {
  REGISTRATION_QUERY,
  registrationsIn,
  resolveSymbol,
  scriptTarget,
  templateCandidates,
  templateTarget,
  type AngularSymbol,
} from '../lib/angularjs';
import { backend } from '../lib/backend';
import { bestSuffixMatch } from '../lib/stackTrace';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

/** How long an index is reused before the workspace is searched again. */
const INDEX_TTL = 30_000;

const indexes = new Map<string, { at: number; symbols: Promise<AngularSymbol[]> }>();

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

function index(tabId: string): Promise<AngularSymbol[]> {
  const cached = indexes.get(tabId);
  if (cached && Date.now() - cached.at < INDEX_TTL) return cached.symbols;
  const workspace = workspaceOf(tabId);
  if (!workspace) return Promise.resolve([]);
  const symbols = new Promise<AngularSymbol[]>((resolve) => {
    const found: AngularSymbol[] = [];
    void backend
      .startSearch(
        workspace.root,
        {
          query: REGISTRATION_QUERY,
          regex: true,
          caseSensitive: true,
          wholeWord: false,
          include: ['**/*.js', '**/*.ts'],
          exclude: ['**/node_modules/**', '**/*.min.js', '**/bin/**', '**/obj/**', '**/dist/**'],
          includeIgnored: false,
          maxResults: 5000,
        },
        (update) => {
          if ('files' in update) {
            for (const file of update.files)
              for (const match of file.matches)
                found.push(...registrationsIn(match.text, file.path, match.line));
          } else resolve(found);
        },
      )
      .catch(() => resolve(found));
  });
  indexes.set(tabId, { at: Date.now(), symbols });
  return symbols;
}

const docOf = (model: monaco.editor.ITextModel) =>
  model.uri.scheme === 'baku'
    ? { tabId: model.uri.authority, path: decodeURIComponent(model.uri.path.slice(1)) }
    : null;

const location = (tabId: string, path: string, line: number, column: number) => ({
  uri: monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` }),
  range: new monaco.Range(line, column, line, column),
});

/** The file of a `templateUrl` / `ng-include`, among the workspace's files of that name. */
async function templateFile(tabId: string, url: string, from: string): Promise<string | null> {
  const workspace = workspaceOf(tabId);
  if (!workspace) return null;
  const name = url.split(/[?#]/)[0].split('/').pop() ?? '';
  const found = await backend
    .findFiles([workspace.root], name, 50)
    .then((r) => r.matches.map((m) => m.path))
    .catch(() => [] as string[]);
  const candidates = templateCandidates(url, from);
  return (
    found.find((f) => candidates.includes(f)) ?? bestSuffixMatch(url.replace(/^~?\//, ''), found)
  );
}

async function provide(model: monaco.editor.ITextModel, position: monaco.Position, html: boolean) {
  const doc = docOf(model);
  if (!doc) return null;
  const text = model.getValue();
  const offset = model.getOffsetAt(position);
  const target = html ? templateTarget(text, offset) : scriptTarget(text, offset);
  if (!target) return null;
  if (target.kind === 'template') {
    const path = await templateFile(doc.tabId, target.url, doc.path);
    return path ? [location(doc.tabId, path, 1, 1)] : null;
  }
  const symbols = await index(doc.tabId);
  const found = resolveSymbol(symbols, target).filter(
    // In a script, the word under the cursor at its own registration is not a jump.
    (s) => html || s.path !== doc.path || s.line !== position.lineNumber,
  );
  return found.length ? found.map((s) => location(doc.tabId, s.path, s.line, s.column)) : null;
}

for (const language of ['html', 'javascript', 'typescript'])
  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition: (model, position) => provide(model, position, language === 'html'),
  });
