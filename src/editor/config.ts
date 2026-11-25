// Configuration keys in the C# code (lib/config/keys.ts): `configuration["Shop:Currency"]`,
// `GetValue<T>("…")`, `GetSection("…")`, `GetConnectionString("…")` get
// - completion level by level from the `appsettings*.json` files of the project;
// - a hover with the value in each file (each environment), secrets masked;
// - Go to definition into the files (every file that writes the key);
// - an Info marker when no file has the key (it may come from the environment or user secrets).
// The files are those of the nearest folder above the document that has an `appsettings.json`,
// else those of the sibling projects (a class library reading the web project's settings).
// Listings and texts on disk are kept until the file watcher reports a change; an open
// appsettings document is read from its model, so its edits count before they are saved.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import {
  configCompletions,
  environmentOf,
  findConfigUses,
  indexConfig,
  maskValue,
  type ConfigFile,
  type ConfigIndex,
  type ConfigUse,
} from '../lib/config/keys';
import { joinName } from '../lib/fileOps';
import { onDisk } from '../lib/locations';
import type { FileEntry } from '../lib/types';
import { onFilesChanged } from '../store/fsWatch';
import { useWorkspace } from '../store/workspace';
import { uriOf } from './lsp';
import { monaco } from './monaco';

const OWNER = 'baku-config';
const LANGUAGES = ['csharp', 'csharp-scratch'];
const MAX_TEXT = 1_000_000;
/** Sibling folders looked into for a project without its own appsettings.json. */
const MAX_SIBLINGS = 40;
const MAX_CHILDREN = 12;

const keyOf = (...parts: string[]) => parts.join('\n');
const folderOf = (location: string) =>
  location.includes('/') ? location.slice(0, location.lastIndexOf('/')) : '';
const nameOf = (location: string) => location.split('/').pop() ?? location;
const tabOf = (model: monaco.editor.ITextModel) => ({
  tabId: model.uri.authority,
  path: model.uri.path.replace(/^\//, ''),
});
const rootOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? null;

/* The files. */

/** Entries of a folder, by tab and folder location. */
const listings = new Map<string, Promise<FileEntry[]>>();
/** Text on disk of a file, by tab and location (`null`: unreadable). */
const diskTexts = new Map<string, Promise<string | null>>();
/** The appsettings locations for the documents of a folder, by tab and folder. */
const located = new Map<string, Promise<string[]>>();

function list(tabId: string, root: string, dir: string): Promise<FileEntry[]> {
  const key = keyOf(tabId, dir);
  let entries = listings.get(key);
  if (!entries) {
    const [r, p] = onDisk(root, dir);
    entries = backend.listFiles(r, p, [], true).catch(() => []);
    listings.set(key, entries);
  }
  return entries;
}

const settingsIn = (dir: string, entries: FileEntry[]) =>
  entries.some((e) => !e.isDir && /^appsettings\.json$/i.test(e.name))
    ? entries
        .filter((e) => !e.isDir && environmentOf(e.name) !== undefined)
        .map((e) => joinName(dir, e.name))
    : [];

/** The appsettings files that configure a document's folder. */
function locate(tabId: string, root: string, folder: string): Promise<string[]> {
  const key = keyOf(tabId, folder);
  let found = located.get(key);
  if (!found) {
    found = (async () => {
      let project: string | null = null;
      for (let dir: string | null = folder; dir !== null; dir = dir ? folderOf(dir) : null) {
        const entries = await list(tabId, root, dir);
        const here = settingsIn(dir, entries);
        if (here.length) return here;
        if (project === null && entries.some((e) => !e.isDir && /\.(cs|fs|vb)proj$/i.test(e.name)))
          project = dir;
      }
      // A library: the settings of the projects beside it (`src/Api` for `src/Domain`).
      if (project === null || !project) return [];
      const parent = folderOf(project);
      const siblings = (await list(tabId, root, parent))
        .filter((e) => e.isDir && joinName(parent, e.name) !== project)
        .slice(0, MAX_SIBLINGS);
      const all = await Promise.all(
        siblings.map(async (e) => {
          const dir = joinName(parent, e.name);
          return settingsIn(dir, await list(tabId, root, dir));
        }),
      );
      return all.flat();
    })();
    located.set(key, found);
  }
  return found;
}

/** A file's text: its open model's, else the disk's. */
function textOf(tabId: string, root: string, location: string): Promise<string | null> {
  const model = monaco.editor.getModel(uriOf(tabId, location));
  if (model) return Promise.resolve(model.getValue());
  const key = keyOf(tabId, location);
  let text = diskTexts.get(key);
  if (!text) {
    text = backend.readFile(...onDisk(root, location)).then(
      (file) => file.text,
      () => null,
    );
    diskTexts.set(key, text);
  }
  return text;
}

/** The last index built for a tab's folder, reused while the texts are the same. */
const built = new Map<string, { texts: (string | null)[]; index: ConfigIndex }>();

/** The configuration that applies to a document (`null`: no appsettings file found). */
async function configOf(model: monaco.editor.ITextModel): Promise<ConfigIndex | null> {
  const { tabId, path } = tabOf(model);
  const root = rootOf(tabId);
  if (root === null) return null;
  const folder = folderOf(path);
  const locations = await locate(tabId, root, folder);
  if (!locations.length) return null;
  const texts = await Promise.all(locations.map((l) => textOf(tabId, root, l)));
  const key = keyOf(tabId, folder);
  const last = built.get(key);
  if (last && last.texts.length === texts.length && last.texts.every((x, k) => x === texts[k]))
    return last.index;
  const files: ConfigFile[] = [];
  locations.forEach((location, k) => {
    const text = texts[k];
    const environment = environmentOf(nameOf(location));
    if (text !== null && environment !== undefined)
      files.push({ path: location, name: nameOf(location), environment, text });
  });
  const index = indexConfig(files);
  built.set(key, { texts, index });
  return index;
}

/* Uses in the document. */

const uses = new WeakMap<monaco.editor.ITextModel, { version: number; uses: ConfigUse[] }>();

function usesOf(model: monaco.editor.ITextModel): ConfigUse[] {
  const known = uses.get(model);
  if (known && known.version === model.getVersionId()) return known.uses;
  const text = model.getValue();
  const found = text.length > MAX_TEXT ? [] : findConfigUses(text);
  uses.set(model, { version: model.getVersionId(), uses: found });
  return found;
}

const configUseAt = (model: monaco.editor.ITextModel, offset: number) =>
  usesOf(model).find((u) => offset >= u.contentStart && offset <= u.contentEnd);

function rangeOf(model: monaco.editor.ITextModel, start: number, end: number) {
  const a = model.getPositionAt(start);
  const b = model.getPositionAt(end);
  return new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
}

/* Markers. */

const pending = new WeakMap<monaco.editor.ITextModel, number>();

async function updateMarkers(model: monaco.editor.ITextModel) {
  const found = usesOf(model).filter((u) => u.typed.trim() && !u.typed.endsWith(':'));
  const index = found.length ? await configOf(model) : null;
  if (model.isDisposed()) return;
  const markers: monaco.editor.IMarkerData[] = [];
  if (index?.files.length)
    for (const use of found)
      if (!index.keys.has(use.key.toLowerCase()))
        markers.push({
          severity: monaco.MarkerSeverity.Info,
          message: t('assist.config.missing', {
            key: use.key,
            files: index.files.map((f) => f.name).join(', '),
          }),
          source: t('assist.config.source'),
          ...rangeOf(model, use.contentStart, use.contentEnd),
        });
  monaco.editor.setModelMarkers(model, OWNER, markers);
}

function scheduleMarkers(model: monaco.editor.ITextModel, delay = 500) {
  window.clearTimeout(pending.get(model));
  pending.set(
    model,
    window.setTimeout(() => {
      if (!model.isDisposed()) void updateMarkers(model);
    }, delay),
  );
}

/** The C# documents of a tab check their keys again (an appsettings file changed). */
function recheckTab(tabId: string) {
  for (const model of monaco.editor.getModels())
    if (model.uri.authority === tabId && LANGUAGES.includes(model.getLanguageId()))
      scheduleMarkers(model, 700);
}

const isSettings = (location: string) => environmentOf(nameOf(location)) !== undefined;

function follow(model: monaco.editor.ITextModel) {
  const settings = isSettings(model.uri.path);
  let marked = false;
  const update = () => {
    if (LANGUAGES.includes(model.getLanguageId())) {
      marked = true;
      scheduleMarkers(model);
    } else if (marked) {
      marked = false;
      monaco.editor.setModelMarkers(model, OWNER, []);
    }
    // An appsettings document being edited: the keys of the C# documents follow.
    if (settings) recheckTab(model.uri.authority);
  };
  update();
  model.onDidChangeContent(update);
  model.onDidChangeLanguage(update);
}
monaco.editor.getModels().forEach(follow);
monaco.editor.onDidCreateModel(follow);

onFilesChanged((tabId, _root, files) => {
  const relevant =
    files === null ? null : files.filter((f) => isSettings(f) || /\.(cs|fs|vb)proj$/i.test(f));
  if (relevant && !relevant.length) return;
  const prefix = `${tabId}\n`;
  for (const map of [listings, located, built] as Map<string, unknown>[])
    for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
  for (const key of [...diskTexts.keys()])
    if (key.startsWith(prefix) && (!relevant || relevant.includes(key.slice(prefix.length))))
      diskTexts.delete(key);
  recheckTab(tabId);
});

/* Hover. */

const md = (s: string) => s.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');
const code = (s: string) => {
  const ticks = '`'.repeat(Math.max(1, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${ticks} ${s.replace(/\n/g, ' ')} ${ticks}`;
};
const MAX_VALUE = 80;
const shown = (key: string, value: string | null) => {
  if (value === null) return '';
  const masked = maskValue(key, value);
  if (!masked) return md(t('assist.config.empty'));
  return code(masked.length > MAX_VALUE ? `${masked.slice(0, MAX_VALUE - 1)}…` : masked);
};
const fileLabel = (file: ConfigFile) =>
  file.environment ? `${md(file.name)} · *${md(file.environment)}*` : md(file.name);

async function hoverFor(
  model: monaco.editor.ITextModel,
  offset: number,
): Promise<monaco.languages.Hover | null> {
  const use = configUseAt(model, offset);
  if (!use || !use.typed) return null;
  const index = await configOf(model);
  if (!index) return null;
  const range = rangeOf(model, use.contentStart, use.contentEnd);
  const entry = index.keys.get(use.key.toLowerCase());
  const parts: string[] = [];
  if (!entry) {
    parts.push(`${code(use.key)} · ${md(t('assist.config.source'))}`);
    parts.push(
      md(
        t('assist.config.missing', {
          key: use.key,
          files: index.files.map((f) => f.name).join(', '),
        }),
      ),
    );
    return { range, contents: [{ value: parts.join('\n\n') }] };
  }
  const lower = entry.key.toLowerCase();
  const childKeys = [...index.keys.values()].filter((k) => {
    const l = k.key.toLowerCase();
    return l.startsWith(`${lower}:`) && l.split(':').length === lower.split(':').length + 1;
  });
  parts.push(
    `${code(entry.key)} · ${md(
      entry.isSection
        ? t('assist.config.section', { count: childKeys.length })
        : use.kind === 'connectionString'
          ? t('assist.config.connectionString')
          : t('assist.config.value'),
    )}`,
  );
  if (entry.isSection) {
    const rows = childKeys.slice(0, MAX_CHILDREN).map((k) => {
      const base = k.places.find((p) => p.file.environment === null) ?? k.places[0];
      const label = k.key.split(':').pop()!;
      return `| ${code(label)} | ${
        k.isSection ? md(t('assist.config.subsection')) : shown(k.key, base?.value ?? null)
      } |`;
    });
    if (rows.length)
      parts.push(
        [
          `| ${md(t('assist.config.key'))} | ${md(t('assist.config.valueColumn'))} |`,
          '|---|---|',
          ...rows,
        ]
          .concat(
            childKeys.length > MAX_CHILDREN
              ? [
                  `| … | ${md(t('assist.config.more', { count: childKeys.length - MAX_CHILDREN }))} |`,
                ]
              : [],
          )
          .join('\n'),
      );
    const files = entry.places.map((p) => fileLabel(p.file));
    parts.push(`${md(t('assist.config.definedIn'))} ${[...new Set(files)].join(', ')}`);
  } else {
    // Each file: its value, or what an environment inherits.
    const rows = index.files.map((file) => {
      const place = entry.places.find((p) => p.file === file);
      const value = place
        ? place.kind === 'null'
          ? code('null')
          : shown(entry.key, place.value)
        : file.environment
          ? `*${md(t('assist.config.inherited'))}*`
          : '—';
      return `| ${fileLabel(file)} | ${value} |`;
    });
    parts.push(
      [
        `| ${md(t('assist.config.file'))} | ${md(t('assist.config.valueColumn'))} |`,
        '|---|---|',
        ...rows,
      ].join('\n'),
    );
  }
  return { range, contents: [{ value: parts.join('\n\n') }] };
}

/* Definition. */

/** The range of the key's name (or of an array item's value) at an offset of a file. */
function nameRange(text: string, offset: number) {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - before.lastIndexOf('\n');
  let end = offset;
  if (text[offset] === '"') {
    end = offset + 1;
    while (end < text.length && text[end] !== '"' && text[end] !== '\n')
      end += text[end] === '\\' ? 2 : 1;
    end++;
  } else while (end < text.length && /[^,\]}\s]/.test(text[end])) end++;
  const endColumn = column + Math.max(end - offset, 1);
  return new monaco.Range(line, column, line, endColumn);
}

async function definitionOf(
  model: monaco.editor.ITextModel,
  offset: number,
): Promise<monaco.languages.Location[] | null> {
  const use = configUseAt(model, offset);
  if (!use || !use.typed) return null;
  const index = await configOf(model);
  const entry = index?.keys.get(use.key.toLowerCase());
  if (!entry) return null;
  const { tabId } = tabOf(model);
  return entry.places.map((p) => ({
    uri: uriOf(tabId, p.file.path),
    range: nameRange(p.file.text, p.offset),
  }));
}

/* Completion. */

const completions: monaco.languages.CompletionItemProvider = {
  triggerCharacters: ['"', ':'],
  async provideCompletionItems(model, position) {
    const offset = model.getOffsetAt(position);
    const use = configUseAt(model, offset);
    if (!use) return { suggestions: [] };
    const index = await configOf(model);
    if (!index) return { suggestions: [] };
    const text = model.getValue();
    const typed = text.slice(use.contentStart, offset);
    // The segment replaced: from the last `:` before the caret to the next one after it.
    const after = text.slice(offset, use.contentEnd);
    const segmentEnd = offset + (after.includes(':') ? after.indexOf(':') : after.length);
    return {
      suggestions: configCompletions(index, use.prefix, typed).map((item, k) => {
        const start = model.getPositionAt(use.contentStart + item.from);
        const end = model.getPositionAt(segmentEnd);
        return {
          label: {
            label: item.label,
            description: item.isSection
              ? t('assist.config.section', { count: item.children })
              : item.value === null
                ? ''
                : maskValue(item.key, item.value),
          },
          kind: item.isSection
            ? monaco.languages.CompletionItemKind.Module
            : monaco.languages.CompletionItemKind.Property,
          detail: item.key,
          // A section goes on with its keys.
          insertText: item.isSection && use.kind !== 'section' ? `${item.label}:` : item.label,
          command:
            item.isSection && use.kind !== 'section'
              ? { id: 'editor.action.triggerSuggest', title: '' }
              : undefined,
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          sortText: `!${String(k).padStart(4, '0')}`,
        };
      }),
    };
  },
};

for (const language of LANGUAGES) {
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition: (model, position) => definitionOf(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerCompletionItemProvider(language, completions);
}
