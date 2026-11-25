// Translation keys of Angular and AngularJS projects (lib/assist/translations.ts):
// `'HOME.TITLE' | translate`, `translate="…"`, `translate.instant('…')`, `$translate('…')`
// get completion segment by segment, a hover with the text in each language, Go to definition
// into each file, and a marker when a key is missing (from every file: warning; from some
// languages: information). The files are the `<lang>.json` of the usual folders
// (`src/assets/i18n`, `public/i18n`, `app/i18n`…) of the project above the document (the
// nearest folder with a package.json); kept until the file watcher reports a change.
import { currentLocale, t } from '../i18n';
import { backend } from '../lib/backend';
import {
  findTranslationUses,
  indexTranslations,
  missingIn,
  translationCompletions,
  translationLanguageOf,
  TRANSLATION_DIRS,
  TRANSLATION_LANGUAGES,
  type TranslationFile,
  type TranslationIndex,
  type TranslationUse,
} from '../lib/assist/translations';
import { joinName } from '../lib/fileOps';
import { onDisk } from '../lib/locations';
import type { FileEntry } from '../lib/types';
import { onFilesChanged } from '../store/fsWatch';
import {
  code,
  folderOf,
  followMarkers,
  md,
  perVersion,
  rangeOf,
  rootOf,
  tabOf,
} from './assistShared';
import { uriOf } from './lsp';
import { monaco } from './monaco';

const OWNER = 'baku-translations';
const MAX_VALUE = 120;

/* The files. */

const listings = new Map<string, Promise<FileEntry[]>>();
const projects = new Map<string, Promise<string[]>>();
const diskTexts = new Map<string, Promise<string | null>>();
const keyOf = (...parts: string[]) => parts.join('\n');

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

/** The translation files of the project of a document's folder. */
function locate(tabId: string, root: string, folder: string): Promise<string[]> {
  const key = keyOf(tabId, folder);
  let found = projects.get(key);
  if (!found) {
    found = (async () => {
      // The project: the nearest folder above with a package.json (else the workspace root).
      let project = '';
      for (let dir: string | null = folder; dir !== null; dir = dir ? folderOf(dir) : null) {
        const entries = await list(tabId, root, dir);
        if (entries.some((e) => !e.isDir && e.name === 'package.json')) {
          project = dir;
          break;
        }
      }
      for (const candidate of TRANSLATION_DIRS) {
        const dir = joinName(project, candidate);
        const files = (await list(tabId, root, dir)).filter(
          (e) => !e.isDir && translationLanguageOf(e.name),
        );
        if (files.length >= 1) return files.map((e) => joinName(dir, e.name));
      }
      return [];
    })();
    projects.set(key, found);
  }
  return found;
}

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

const built = new Map<string, { texts: (string | null)[]; index: TranslationIndex }>();

async function indexOf(model: monaco.editor.ITextModel): Promise<TranslationIndex | null> {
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
  const files: TranslationFile[] = [];
  locations.forEach((location, k) => {
    const name = location.split('/').pop()!;
    const language = translationLanguageOf(name);
    if (texts[k] !== null && language)
      files.push({ path: location, name, language, text: texts[k]! });
  });
  const index = indexTranslations(files);
  built.set(key, { texts, index });
  return index;
}

const usesOf = perVersion((model): TranslationUse[] =>
  findTranslationUses(model.getValue(), model.getLanguageId()),
);

const translationAt = (model: monaco.editor.ITextModel, offset: number) =>
  usesOf(model).find((u) => offset >= u.contentStart && offset <= u.contentEnd);

/* Markers. */

const markers = followMarkers(OWNER, TRANSLATION_LANGUAGES, async (model) => {
  const uses = usesOf(model).filter((u) => u.key && !u.key.endsWith('.'));
  if (!uses.length) return [];
  const index = await indexOf(model);
  if (!index?.files.length) return [];
  const source = t('assist.translations.source');
  const out: monaco.editor.IMarkerData[] = [];
  for (const use of uses) {
    const entry = index.keys.get(use.key);
    const range = rangeOf(model, use.contentStart, use.contentEnd);
    if (!entry)
      out.push({
        severity: monaco.MarkerSeverity.Warning,
        message: t('assist.translations.missing', { key: use.key }),
        source,
        code: 'missing-key',
        ...range,
      });
    else if (!entry.isSection) {
      const missing = missingIn(index, use.key);
      if (missing.length)
        out.push({
          severity: monaco.MarkerSeverity.Info,
          message: t('assist.translations.missingIn', {
            key: use.key,
            files: missing.map((f) => f.name).join(', '),
          }),
          source,
          code: 'missing-translation',
          ...range,
        });
    }
  }
  return out;
});

const isTranslationFile = (location: string) =>
  location.endsWith('.json') && !!translationLanguageOf(location.split('/').pop() ?? '');

const recheck = (tabId: string) => {
  for (const model of monaco.editor.getModels())
    if (model.uri.authority === tabId) markers.refresh(model);
};

// An open translation file being edited: the keys of the templates follow.
monaco.editor.onDidCreateModel((model) => {
  if (!isTranslationFile(model.uri.path)) return;
  model.onDidChangeContent(() => recheck(model.uri.authority));
});

onFilesChanged((tabId, _root, files) => {
  const relevant =
    files === null ? null : files.filter((f) => isTranslationFile(f) || f.endsWith('package.json'));
  if (relevant && !relevant.length) return;
  const prefix = `${tabId}\n`;
  for (const map of [listings, projects, built] as Map<string, unknown>[])
    for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
  for (const key of [...diskTexts.keys()])
    if (key.startsWith(prefix) && (!relevant || relevant.includes(key.slice(prefix.length))))
      diskTexts.delete(key);
  recheck(tabId);
});

/* Hover and definition. */

const shorten = (s: string) => (s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE - 1)}…` : s);

async function hoverFor(
  model: monaco.editor.ITextModel,
  offset: number,
): Promise<monaco.languages.Hover | null> {
  const use = translationAt(model, offset);
  if (!use?.key) return null;
  const index = await indexOf(model);
  if (!index) return null;
  const range = rangeOf(model, use.contentStart, use.contentEnd);
  const entry = index.keys.get(use.key);
  const header = `${code(use.key)} · ${md(t('assist.translations.title'))}`;
  if (!entry)
    return {
      range,
      contents: [
        { value: `${header}\n\n⚠ ${md(t('assist.translations.missing', { key: use.key }))}` },
      ],
    };
  if (entry.isSection) {
    const children = [...index.keys.keys()].filter(
      (k) => k.startsWith(`${use.key}.`) && k.split('.').length === use.key.split('.').length + 1,
    );
    return {
      range,
      contents: [
        {
          value: `${header}\n\n${md(t('assist.translations.section', { count: children.length }))} ${children
            .slice(0, 12)
            .map((k) => code(k.split('.').pop()!))
            .join(', ')}`,
        },
      ],
    };
  }
  const rows = index.files.map((file) => {
    const place = entry.places.find((p) => p.file === file);
    const value = place?.value;
    return `| ${md(file.language)} | ${value ? md(shorten(value)) : `⚠ *${md(t('assist.translations.absent'))}*`} |`;
  });
  return {
    range,
    contents: [
      {
        value: [
          header,
          [
            `| ${md(t('assist.translations.language'))} | ${md(t('assist.translations.text'))} |`,
            '|---|---|',
            ...rows,
          ].join('\n'),
        ].join('\n\n'),
      },
    ],
  };
}

/** The range of the key's name at an offset of a JSON file. */
function nameRange(text: string, offset: number) {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - before.lastIndexOf('\n');
  let end = offset + 1;
  while (end < text.length && text[end] !== '"' && text[end] !== '\n')
    end += text[end] === '\\' ? 2 : 1;
  return new monaco.Range(line, column, line, column + (end + 1 - offset));
}

async function definitionOf(model: monaco.editor.ITextModel, offset: number) {
  const use = translationAt(model, offset);
  if (!use?.key) return null;
  const entry = (await indexOf(model))?.keys.get(use.key);
  if (!entry) return null;
  const { tabId } = tabOf(model);
  return entry.places.map((p) => ({
    uri: uriOf(tabId, p.file.path),
    range: nameRange(p.file.text, p.offset),
  }));
}

/* Completion. */

const completions: monaco.languages.CompletionItemProvider = {
  triggerCharacters: ["'", '"', '.'],
  async provideCompletionItems(model, position) {
    const offset = model.getOffsetAt(position);
    const use = translationAt(model, offset);
    if (!use) return { suggestions: [] };
    const index = await indexOf(model);
    if (!index) return { suggestions: [] };
    const text = model.getValue();
    const typed = text.slice(use.contentStart, offset);
    const after = text.slice(offset, use.contentEnd);
    const segmentEnd = offset + (after.includes('.') ? after.indexOf('.') : after.length);
    const language = currentLocale().slice(0, 2);
    return {
      suggestions: translationCompletions(index, typed, language).map((item, k) => {
        const start = model.getPositionAt(use.contentStart + item.from);
        const end = model.getPositionAt(segmentEnd);
        return {
          label: {
            label: item.label,
            description: item.isSection
              ? t('assist.translations.section', { count: item.children })
              : shorten(item.value ?? ''),
          },
          kind: item.isSection
            ? monaco.languages.CompletionItemKind.Module
            : // Not `Text`: Baku hides word suggestions (`showWords`), and those with them.
              monaco.languages.CompletionItemKind.Constant,
          detail: item.key,
          insertText: item.isSection ? `${item.label}.` : item.label,
          command: item.isSection ? { id: 'editor.action.triggerSuggest', title: '' } : undefined,
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          sortText: `!${String(k).padStart(4, '0')}`,
        };
      }),
    };
  },
};

for (const language of TRANSLATION_LANGUAGES) {
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition: (model, position) => definitionOf(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerCompletionItemProvider(language, completions);
}
