/*
 * Demo engine: a simulated Angular server (issue #51), answering like `@angular/language-server`
 * 22.2 (LSP shapes, its messages and codes: `ngtsc` 2339, `-998004` for an unknown pipe) from
 * the text of the demo front-end (demoUiFiles.ts): in a template, completion of the members of
 * its component (read from the `.ts` file next to it), of a `@for` variable (a `Product`), of
 * the pipes after `|`, of the blocks after `@` and of the elements after `<`; hovers and
 * definitions of the members; diagnostics of unknown properties and pipes. On a component
 * (`angularOnly`, as the real server), only the `templateUrl` / `styleUrl` definitions. No
 * semantic tokens, as the real server. Server keys `angular` and `angular@<folder id>`.
 * Only depends on types (ENGINE_DEPENDENCIES, vite.config.ts).
 */
import type { LspEvent, LspTextChange, ToolStatus } from '../types';
import { demoContent } from './demoFs';
import { applyChanges, offsetAt, positionAt } from './demoLsp';

interface Position {
  line: number;
  character: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rangeOf = (text: string, start: number, length: number) => ({
  start: positionAt(text, start),
  end: positionAt(text, start + length),
});

/** Open documents by `tab\nkey\npath`; started servers by `tab\nkey`. */
const docs = new Map<string, { text: string; root: string }>();
const servers = new Map<string, Promise<void>>();
const listeners = new Set<(event: LspEvent) => void>();
let downloaded = false;
const emit = (event: LspEvent) => listeners.forEach((listener) => listener(event));
const docKey = (tabId: string, key: string, path: string) => `${tabId}\n${key}\n${path}`;

const isTemplate = (path: string) => /\.html?$/i.test(path);

/** A member of a component: name, kind (LSP `CompletionItemKind`), signature, offset. */
interface Member {
  name: string;
  kind: number;
  detail: string;
  private: boolean;
  at: number;
}

/** Types of the demo's members without an annotation (what the real server infers). */
const INFERRED: Record<string, string> = {
  items: 'Signal<Product[]>',
  lowStock: 'WritableSignal<number>',
  title: "'Contoso back-office'",
};

/** Class name and members of a component's source. */
function componentOf(source: string): { name: string; members: Member[] } {
  const name = /export class (\w+)/.exec(source)?.[1] ?? 'Component';
  const body = source.indexOf('{', source.indexOf(`class ${name}`));
  const members: Member[] = [];
  const member =
    /^ {2}((?:(?:private|protected|public|readonly|static)\s+)*)(\w+)\s*(\([^)]*\)\s*:\s*[^{]+|:\s*[^=;]+|=)/gm;
  for (const m of source.slice(body).matchAll(member)) {
    const method = m[3].startsWith('(');
    const type = method ? '' : m[3].startsWith(':') ? m[3].slice(1).trim() : INFERRED[m[2]];
    members.push({
      name: m[2],
      kind: method ? 2 : 10,
      detail: method
        ? `(method) ${name}.${m[2]}${m[3].trim()}`
        : `(property) ${name}.${m[2]}${type ? `: ${type}` : ''}`,
      private: /\bprivate\b/.test(m[1]),
      at: body + m.index + m[0].indexOf(m[2], m[1].length),
    });
  }
  return { name, members };
}

/** Fields of `Product` (src/app/products/product.ts): what a `@for` variable completes to. */
const PRODUCT = [
  ['id', 'string'],
  ['name', 'string'],
  ['price', 'number'],
  ['stock', 'number'],
];
// `translate`: ngx-translate's pipe, which the Contoso shop's front-end uses.
const PIPES = [
  'async',
  'currency',
  'date',
  'json',
  'keyvalue',
  'lowercase',
  'number',
  'percent',
  'slice',
  'translate',
];
const BLOCKS = ['if', 'for', 'switch', 'defer', 'let'];
const ELEMENTS = ['contoso-product-list', 'router-outlet', 'ng-container', 'ng-template'];
const KNOWN = new Set(
  'true false null undefined this $event $index $first $last $even $odd $count of track as let'.split(
    ' ',
  ),
);

/** Variables declared by the template (`@for (x of …)`, `#ref`, `@let x`). */
const templateVariables = (text: string) =>
  new Set(
    [...text.matchAll(/@for\s*\(\s*(\w+)\s+of|#(\w+)|@let\s+(\w+)/g)].map(
      (m) => m[1] ?? m[2] ?? m[3],
    ),
  );

/** Expressions of a template with their offsets: interpolations, bindings, block parameters. */
function expressions(text: string): { start: number; code: string }[] {
  const out: { start: number; code: string }[] = [];
  const add = (start: number, code: string) => out.push({ start, code });
  for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) add(m.index + 2, m[1]);
  for (const m of text.matchAll(/[[(*][\w.-]+[\])]?="([^"]*)"/g))
    add(m.index + m[0].indexOf('"') + 1, m[1]);
  for (const m of text.matchAll(/@(?:if|for|switch)\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g))
    add(m.index + m[0].indexOf('(') + 1, m[1]);
  return out;
}

/** Diagnostics of a template: unknown or private properties, unknown pipes. */
function diagnostics(text: string, component: { name: string; members: Member[] }) {
  const variables = templateVariables(text);
  const out: unknown[] = [];
  const error = (start: number, length: number, message: string, code: number) =>
    out.push({ range: rangeOf(text, start, length), message, severity: 1, code, source: 'ngtsc' });
  for (const { start, code } of expressions(text)) {
    // Strings blanked, keeping offsets.
    const plain = code.replace(/'[^']*'/g, (s) => ' '.repeat(s.length));
    const [head, ...pipes] = plain.split(/\|(?!\|)/);
    let offset = head.length + 1;
    for (const pipe of pipes) {
      const name = /^\s*(\w+)/.exec(pipe);
      if (name && !PIPES.includes(name[1]))
        error(
          start + offset + pipe.indexOf(name[1]),
          name[1].length,
          `No pipe found with name '${name[1]}'.`,
          -998004,
        );
      offset += pipe.length + 1;
    }
    for (const m of head.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)) {
      const word = m[0];
      if (KNOWN.has(word) || variables.has(word) || /^\s*:/.test(head.slice(m.index + word.length)))
        continue;
      const member = component.members.find((x) => x.name === word);
      if (member?.private)
        error(
          start + m.index,
          word.length,
          `Property '${word}' is private and only accessible within class '${component.name}'.`,
          2341,
        );
      else if (!member)
        error(
          start + m.index,
          word.length,
          `Property '${word}' does not exist on type '${component.name}'.`,
          2339,
        );
    }
  }
  return out;
}

/** The cursor is in an expression of the template (not in its markup). */
function inExpression(text: string, offset: number) {
  const before = text.slice(0, offset);
  const open = before.lastIndexOf('{{');
  if (open >= 0 && before.lastIndexOf('}}') < open) return true;
  const line = before.slice(before.lastIndexOf('\n') + 1);
  return /[[(*][\w.-]+[\])]?="[^"]*$/.test(line) || /@(?:if|for|switch)\s*\([^)]*$/.test(line);
}

function completion(text: string, offset: number, component: { members: Member[] }) {
  const line = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
  const prefix = /[\w$-]*$/.exec(line)?.[0] ?? '';
  const range = rangeOf(text, offset - prefix.length, prefix.length);
  const items = (entries: [string, number, string][]) => ({
    isIncomplete: false,
    items: entries.map(([label, kind, detail], i) => ({
      label,
      kind,
      detail,
      sortText: String(i).padStart(3, '0'),
      textEdit: { range, newText: label },
    })),
  });
  if (/<[\w-]*$/.test(line)) return items(ELEMENTS.map((e) => [e, 7, 'element']));
  if (/@\w*$/.test(line) && !inExpression(text, offset))
    return items(BLOCKS.map((b) => [b, 14, 'block']));
  if (!inExpression(text, offset)) return null;
  if (/\|\s*\w*$/.test(line)) return items(PIPES.map((p) => [p, 3, 'pipe']));
  const member = /(\w+)\s*\.\s*\w*$/.exec(line);
  if (member)
    return templateVariables(text).has(member[1])
      ? items(PRODUCT.map(([name, type]) => [name, 10, `(property) Product.${name}: ${type}`]))
      : null;
  return items([
    ...component.members
      .filter((m) => !m.private)
      .map((m): [string, number, string] => [m.name, m.kind, m.detail]),
    ...[...templateVariables(text)].map((v): [string, number, string] => [v, 6, 'variable']),
  ]);
}

/** Source of the component of a template (`x.component.html` → `x.component.ts`). */
const componentPath = (template: string) => template.replace(/\.html?$/i, '.ts');

async function componentFor(root: string, key: string, tabId: string, template: string) {
  const path = componentPath(template);
  const text = docs.get(docKey(tabId, key, path))?.text ?? (await demoContent(root, path)) ?? '';
  return { path, text, ...componentOf(text) };
}

const wordAt = (text: string, offset: number) => {
  let start = offset;
  let end = offset;
  while (start > 0 && /[\w$]/.test(text[start - 1])) start--;
  while (end < text.length && /[\w$]/.test(text[end])) end++;
  return { word: text.slice(start, end), start };
};

function scheduleDiagnostics(tabId: string, key: string, path: string) {
  if (!isTemplate(path)) return;
  setTimeout(async () => {
    const doc = docs.get(docKey(tabId, key, path));
    if (!doc) return;
    const component = await componentFor(doc.root, key, tabId, path);
    emit({
      kind: 'diagnostics',
      tabId,
      language: key,
      path,
      diagnostics: diagnostics(doc.text, component),
    });
  }, 450);
}

/** First document of a root: simulated download of the two tools (once), start. */
function start(tabId: string, key: string) {
  const id = `${tabId}\n${key}`;
  let started = servers.get(id);
  if (!started) {
    started = (async () => {
      const state = (state: 'downloading' | 'starting' | 'ready', extra = {}) =>
        emit({
          kind: 'state',
          tabId,
          language: key,
          state,
          server: 'Angular',
          restarted: false,
          ...extra,
        });
      for (const [server, total] of [
        ['Angular Language Server', 2_085_307],
        ['Angular Language Service', 2_958_742],
      ] as const)
        for (let i = 0; i <= 4 && !downloaded; i++) {
          state('downloading', {
            server,
            download: { phase: 'download', received: Math.round((total * i) / 4), total },
          });
          await sleep(60);
        }
      downloaded = true;
      state('starting');
      await sleep(250);
      state('ready');
    })();
    servers.set(id, started);
  }
  return started;
}

export const demoAngular = {
  async open(tabId: string, key: string, root: string, path: string, text: string) {
    docs.set(docKey(tabId, key, path), { text, root });
    await start(tabId, key);
    scheduleDiagnostics(tabId, key, path);
  },
  async change(tabId: string, key: string, path: string, changes: LspTextChange[]) {
    const doc = docs.get(docKey(tabId, key, path));
    if (!doc) return;
    doc.text = applyChanges(doc.text, changes);
    scheduleDiagnostics(tabId, key, path);
  },
  async close(tabId: string, key: string, path: string) {
    docs.delete(docKey(tabId, key, path));
  },
  async request(tabId: string, key: string, path: string | null, method: string, params: unknown) {
    const doc = path ? docs.get(docKey(tabId, key, path)) : undefined;
    if (method === 'completionItem/resolve') return params;
    if (!doc || !path) return null;
    const position = (params as { position?: Position }).position;
    const offset = position ? offsetAt(doc.text, position) : 0;
    if (!isTemplate(path)) {
      // `angularOnly`: on a component, only its resources (`templateUrl: './x.html'`).
      if (method !== 'textDocument/definition') return null;
      const line = doc.text.slice(doc.text.lastIndexOf('\n', offset - 1) + 1);
      const url = /(?:templateUrl|styleUrl):\s*'\.\/([^']+)'/.exec(line.split('\n')[0]);
      if (!url) return null;
      const target = path.replace(/[^/]*$/, url[1]);
      const zero = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
      return [{ uri: `file://${doc.root}/${target}`, path: target, range: zero }];
    }
    const component = await componentFor(doc.root, key, tabId, path);
    const { word, start } = wordAt(doc.text, offset);
    const member = component.members.find((m) => m.name === word);
    switch (method) {
      case 'textDocument/completion':
        return completion(doc.text, offset, component);
      case 'textDocument/hover':
        return member && inExpression(doc.text, start)
          ? {
              contents: [{ language: 'typescript', value: member.detail }],
              range: rangeOf(doc.text, start, word.length),
            }
          : null;
      case 'textDocument/definition':
        return member && inExpression(doc.text, start)
          ? [
              {
                uri: `file://${doc.root}/${component.path}`,
                path: component.path,
                range: rangeOf(component.text, member.at, member.name.length),
              },
            ]
          : [];
      default:
        return null;
    }
  },
  capabilities(tabId: string, key: string) {
    if (!servers.has(`${tabId}\n${key}`)) return null;
    return {
      completionProvider: {
        resolveProvider: true,
        triggerCharacters: ['<', '.', '*', '[', '(', '$', '|', '@'],
      },
      definitionProvider: true,
      hoverProvider: true,
    };
  },
  async restart(tabId: string, key: string) {
    servers.delete(`${tabId}\n${key}`);
    emit({
      kind: 'state',
      tabId,
      language: key,
      state: 'stopped',
      server: 'Angular',
      restarted: false,
    });
  },
  async stop(tabId: string) {
    for (const k of [...servers.keys()]) if (k.startsWith(`${tabId}\n`)) servers.delete(k);
    for (const k of [...docs.keys()]) if (k.startsWith(`${tabId}\n`)) docs.delete(k);
  },
  listen(listener: (event: LspEvent) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  toolsStatus(): ToolStatus[] {
    return [
      [
        'angular-language-server',
        'Angular Language Server',
        'MIT AND Apache-2.0 AND BSD-3-Clause',
        2_085_307,
      ],
      ['angular-language-service', 'Angular Language Service', 'MIT AND ISC', 2_958_742],
    ].map(([name, displayName, license, size]) => ({
      name: name as string,
      displayName: displayName as string,
      version: '22.2.4',
      license: license as string,
      installed: downloaded,
      available: true,
      size: size as number,
    }));
  },
};

/** Pure parts, for the tests. */
export const demoAngularForTests = { componentOf, diagnostics, completion };
