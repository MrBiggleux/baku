// Angular (issue #51): which documents the Angular server gets, and how its answers merge with
// the TypeScript server's (src/editor/lsp.ts). The server is `@angular/language-server`
// (`baku_core::lsp::angular`): one per main tab and root, like TypeScript's (`angular`,
// `angular@<id>` in an attached folder).
//
// - Activation: a document is in an Angular project when one of its folders, up to the root of
//   its location (the workspace, or an attached folder such as a `/UI` front-end), has an
//   `angular.json` or an Nx `project.json` that builds with Angular. Each folder is listed once.
// - Templates (`.html`): the Angular server is their only server.
// - Components (`.ts`): the TypeScript server stays the server of the document (outline,
//   colours, everything outside Angular), and the Angular server is its **companion**. The
//   Angular server runs in `angularOnly` mode: on a `.ts` file it answers only for Angular.
//   So `routeFor` asks it, besides TypeScript, for references and rename everywhere (its
//   answer adds the template usages of a property to TypeScript's), and for completion, hover,
//   definitions, signatures and code actions only inside a component decorator (inline
//   template, `templateUrl`, `styleUrl`); `mergeAnswers` joins the two answers without
//   duplicates. Diagnostics of both servers are kept apart (one marker owner each), minus the
//   ones the other server already reports (`withoutDuplicates`).
//
// Pure functions, tested (angular.test.ts), except the folder lookups.
import { backend } from '../lib/backend';
import { locate } from '../lib/locations';

/** Trigger characters of `@angular/language-server` (its `initialize` answer, 22.2). */
export const ANGULAR_TRIGGERS = {
  completion: ['<', '.', '*', '[', '(', '$', '|', '@'],
  signature: ['(', ','],
  retrigger: [','],
};

/** Monaco languages of templates and of components. */
const TEMPLATES = new Set(['html', 'angular-html']);
const COMPONENTS = new Set(['typescript', 'angular-ts']);

/** What the Angular server is to a document of a Monaco language, in an Angular project. */
export function angularRole(language: string): 'template' | 'component' | null {
  if (TEMPLATES.has(language)) return 'template';
  return COMPONENTS.has(language) ? 'component' : null;
}

/** Text of an Nx `project.json` whose project builds with Angular (`angular::NX_MARKERS`). */
const NX_MARKERS = ['@angular', '@nx/angular', '@nrwl/angular'];

/**
 * The files of a folder make it the root of an Angular project: `angular.json`, or a
 * `project.json` (read only then) that builds with Angular. Same rule as
 * `angular::is_project_dir`.
 */
export async function isAngularFolder(
  names: readonly string[],
  projectJson: () => Promise<string>,
): Promise<boolean> {
  if (names.includes('angular.json')) return true;
  if (!names.includes('project.json')) return false;
  const text = await projectJson().catch(() => '');
  return NX_MARKERS.some((marker) => text.includes(marker));
}

/** Folders of a relative path, innermost first, down to the root (`''`). */
export function foldersOf(path: string): string[] {
  const out: string[] = [];
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1))
    out.push(path.slice(0, at));
  out.push('');
  return out;
}

/** Answer of each folder, by `root\nfolder`. */
const folders = new Map<string, Promise<boolean>>();

function angularFolder(root: string, dir: string) {
  const key = `${root}\n${dir}`;
  let found = folders.get(key);
  if (!found) {
    found = backend
      .listFiles(root, dir, [], true)
      .then((entries) =>
        isAngularFolder(
          entries.filter((e) => !e.isDir).map((e) => e.name),
          async () =>
            (await backend.readFile(root, dir ? `${dir}/project.json` : 'project.json')).text,
        ),
      )
      .catch(() => false);
    folders.set(key, found);
  }
  return found;
}

/** The document at `location` (main root `mainRoot`) is in an Angular project. */
export async function inAngularProject(mainRoot: string, location: string): Promise<boolean> {
  const { root, path } = locate(mainRoot, location);
  if (/(^|\/)node_modules\//.test(path)) return false;
  const answers = await Promise.all(foldersOf(path).map((dir) => angularFolder(root, dir)));
  return answers.includes(true);
}

// --- Routing of the requests of a component ---------------------------------------------------

/** Angular decorators whose argument holds templates, styles and bindings. */
const DECORATOR = /@(?:Component|Directive)\s*\(/g;

/** Index of the `)` closing the `(` at `open`, strings and comments skipped (end of text if none). */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '/' && text[i + 1] === '/') {
      i = text.indexOf('\n', i);
      if (i < 0) return text.length;
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i < 0) return text.length;
      i++;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return text.length;
}

/** The offset is inside the argument of a `@Component(…)` or `@Directive(…)` decorator. */
export function inDecorator(text: string, offset: number): boolean {
  for (const match of text.matchAll(DECORATOR)) {
    const open = match.index + match[0].length - 1;
    if (open >= offset) return false;
    if (offset <= closing(text, open)) return true;
  }
  return false;
}

/** Asked to both servers on a component, wherever the position is. */
const BOTH = new Set([
  'textDocument/references',
  'textDocument/rename',
  'textDocument/prepareRename',
]);
/** Asked to both servers on a component inside a decorator only. */
const IN_DECORATOR = new Set([
  'textDocument/completion',
  'textDocument/hover',
  'textDocument/definition',
  'textDocument/typeDefinition',
  'textDocument/signatureHelp',
  'textDocument/codeAction',
]);

/** Field that marks a completion item of the companion: its resolution goes back to it. */
export const COMPANION_ITEM = 'bakuCompanion';

export type Route = 'primary' | 'companion' | 'both';

interface Params {
  position?: { line: number; character: number };
  range?: { start: { line: number; character: number } };
  context?: { triggerCharacter?: string };
  [COMPANION_ITEM]?: boolean;
}

/**
 * Servers of a request on a component that has a companion: `offsetOf` turns an LSP position
 * into an offset of `text`; a completion triggered by a character only the Angular server
 * knows (`(`, `[`, `|`…) goes to it alone.
 */
export function routeFor(
  method: string,
  params: Params,
  text: () => string,
  offsetOf: (position: { line: number; character: number }) => number,
  primaryTriggers: readonly string[],
): Route {
  if (method === 'completionItem/resolve') return params[COMPANION_ITEM] ? 'companion' : 'primary';
  if (BOTH.has(method)) return 'both';
  const position = params.position ?? params.range?.start;
  if (!IN_DECORATOR.has(method) || !position || !inDecorator(text(), offsetOf(position)))
    return 'primary';
  const trigger = params.context?.triggerCharacter;
  return method === 'textDocument/completion' && trigger && !primaryTriggers.includes(trigger)
    ? 'companion'
    : 'both';
}

// --- Merging --------------------------------------------------------------------------------

type Json = Record<string, unknown>;
type Range = { start: { line: number; character: number }; end: unknown };

const asArray = (value: unknown): unknown[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

const isEmpty = (value: unknown) =>
  value == null ||
  (Array.isArray(value) && !value.length) ||
  (typeof value === 'object' &&
    'items' in (value as Json) &&
    !asArray((value as Json).items).length);

/** Items of a completion answer, each with its own edit range (the list's default applied). */
function completionList(answer: unknown): { items: Json[]; incomplete: boolean } {
  if (Array.isArray(answer)) return { items: answer as Json[], incomplete: false };
  const list = answer as {
    items?: Json[];
    isIncomplete?: boolean;
    itemDefaults?: { editRange?: Range | { insert: Range; replace: Range } };
  };
  const range = list.itemDefaults?.editRange;
  const items = (list.items ?? []).map((item) =>
    range && !item.textEdit
      ? {
          ...item,
          textEdit: {
            ...('insert' in range ? range : { range }),
            newText: item.textEditText ?? item.insertText ?? item.label,
          },
        }
      : item,
  );
  return { items, incomplete: !!list.isIncomplete };
}

/** Marks the completion items of the companion's answer (`COMPANION_ITEM`). */
export function markCompanion(method: string, answer: unknown): unknown {
  if (method !== 'textDocument/completion' || isEmpty(answer)) return answer;
  const { items, incomplete } = completionList(answer);
  return { isIncomplete: incomplete, items: items.map((i) => ({ ...i, [COMPANION_ITEM]: true })) };
}

/** A request's parameters for the server they go to (the companion's mark removed). */
export function unmarked<T extends object>(params: T): T {
  if (!(COMPANION_ITEM in params)) return params;
  const copy = { ...params } as Json;
  delete copy[COMPANION_ITEM];
  return copy as T;
}

/** Key of a place (`Location` or `LocationLink`): its file and the start of its range. */
function placeKey(place: Json) {
  const range = (place.targetSelectionRange ?? place.targetRange ?? place.range) as
    Range | undefined;
  const uri = place.targetUri ?? place.uri;
  return `${String(uri)}#${range?.start.line}:${range?.start.character}`;
}

/** Items of both lists whose key was not seen yet (the primary's first). */
function unique<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Two `WorkspaceEdit`s (engine-normalised: `documentChanges`) as one, each edit once. */
function mergeEdits(a: Json, b: Json): Json {
  type Change = { textDocument: { uri: string }; edits: { range: Range; newText: string }[] };
  const byUri = new Map<string, Change>();
  for (const change of [...asArray(a.documentChanges), ...asArray(b.documentChanges)] as Change[]) {
    const uri = change.textDocument?.uri;
    if (!uri || !change.edits) continue;
    const known = byUri.get(uri);
    if (!known) byUri.set(uri, { ...change, edits: [...change.edits] });
    else
      known.edits = unique([...known.edits, ...change.edits], (e) =>
        JSON.stringify([e.range.start, e.range.end]),
      );
  }
  return { ...a, documentChanges: [...byUri.values()] };
}

/**
 * One answer from the answers of the document's server (`primary`) and of its companion, for
 * a request routed to both: lists joined without duplicates, the first answer otherwise
 * (signature help, prepare rename).
 */
export function mergeAnswers(method: string, primary: unknown, companion: unknown): unknown {
  if (isEmpty(companion)) return primary ?? companion;
  if (isEmpty(primary)) return companion;
  const a = primary as Json;
  const b = companion as Json;
  switch (method) {
    case 'textDocument/completion': {
      const first = completionList(a);
      const second = completionList(b);
      return {
        isIncomplete: first.incomplete || second.incomplete,
        items: unique([...first.items, ...second.items], (i) => `${String(i.label)}\n${i.kind}`),
      };
    }
    case 'textDocument/hover': {
      const contents = unique([...asArray(a.contents), ...asArray(b.contents)], (c) =>
        JSON.stringify(c),
      ).filter((c) => c !== '');
      return { ...a, contents };
    }
    case 'textDocument/definition':
    case 'textDocument/typeDefinition':
    case 'textDocument/references':
      return unique([...asArray(a), ...asArray(b)] as Json[], placeKey);
    case 'textDocument/rename':
      return mergeEdits(a, b);
    case 'textDocument/codeAction':
      return unique([...asArray(a), ...asArray(b)] as Json[], (c) => String(c.title));
    default:
      return primary;
  }
}

/** Diagnostic as compared between the servers: range and message. */
interface Diagnostic {
  range: Range & { end: { line: number; character: number } };
  message: string;
}

const diagnosticKey = (d: Diagnostic) =>
  `${d.range.start.line}:${d.range.start.character}-${d.range.end.line}:${d.range.end.character}\n${d.message}`;

/** The diagnostics of a server, minus those another server already reports on the document. */
export function withoutDuplicates<T extends Diagnostic>(own: T[], others: readonly Diagnostic[]) {
  if (!others.length) return own;
  const known = new Set(others.map(diagnosticKey));
  return own.filter((d) => !known.has(diagnosticKey(d)));
}
