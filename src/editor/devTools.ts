// The developer toolbox inside the editor:
// - typing `guid` (or `uuid`, `newguid`) suggests a new GUID, in the form the language uses;
// - colours get a swatch and Monaco's picker: CSS colours in style sheets and HTML, `#AARRGGBB`
//   in XAML, `"#rrggbb"`, `rgb()` and `Color.FromArgb(…)` in code;
// - the context menu inserts a GUID, compares the file with the clipboard, and opens the
//   selection in the tool it belongs in (JSON, XML, JWT…).
import { t } from '../i18n';
import { registerCommands } from '../lib/commands';
import { clipboardSide, comparePath } from '../lib/compare/documents';
import { findColors, formatColor, toHex, type Rgba } from '../lib/devtools/color';
import { formatGuid, newGuid, type GuidFormat } from '../lib/devtools/guid';
import { guessTool } from '../lib/devtools/guess';
import { useDevTools } from '../store/devTools';
import { useEditors } from '../store/editors';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { LANGUAGES } from './languages';
import { uriOf } from './lsp';
import { monaco } from './monaco';

/* GUID suggestions. */

const GUID_WORD = /^(guid|uuid|newguid)$/i;

/** How a language writes a GUID literal. */
const guidFormatsOf = (language: string): { format: GuidFormat; upper: boolean }[] => {
  if (language === 'csharp' || language === 'csharp-scratch' || language === 'razor')
    return [
      { format: 'D', upper: false },
      { format: 'csharp', upper: false },
      { format: 'attribute', upper: false },
    ];
  // Project files, .sln: `{UPPER-CASE}` as Visual Studio writes them.
  if (language === 'xml')
    return [
      { format: 'B', upper: true },
      { format: 'D', upper: false },
    ];
  if (language === 'c' || language === 'cpp')
    return [
      { format: 'D', upper: false },
      { format: 'define', upper: false },
    ];
  return [{ format: 'D', upper: false }];
};

const guidSuggestions: monaco.languages.CompletionItemProvider = {
  // A session started by a language server's trigger character (Roslyn's space after `=`)
  // asks only the providers that declare it: these keep this one in the session.
  triggerCharacters: [' ', '.', '(', '=', ',', '<', '"', "'", ':', '[', '{', '/'],
  provideCompletionItems(model, position) {
    const word = model.getWordUntilPosition(position);
    const range = new monaco.Range(
      position.lineNumber,
      word.startColumn,
      position.lineNumber,
      word.endColumn,
    );
    const item = (guid: string, format: GuidFormat, upper: boolean, version: 4 | 7, order = 0) => {
      const text = formatGuid(guid, format, upper);
      return {
        label: {
          label: 'guid',
          detail: ` ${text.split('\n').pop()}`,
          description: version === 7 ? 'GUID v7' : 'GUID',
        },
        // `uuid` and `newguid` find them too.
        filterText: GUID_WORD.test(word.word) ? word.word : 'guid',
        kind: monaco.languages.CompletionItemKind.Value,
        detail: t(version === 7 ? 'devtools.editor.guidV7' : 'devtools.editor.guid'),
        documentation: t(version === 7 ? 'devtools.guid.v7Tip' : 'devtools.guid.v4Tip'),
        insertText: text,
        range,
        // After the language server's suggestions, v4 first.
        sortText: `~guid${version}${order}`,
      } satisfies monaco.languages.CompletionItem;
    };
    const formats = guidFormatsOf(model.getLanguageId());
    // Another word: one item, hidden by Monaco's filter until the word becomes `guid`. Monaco
    // asks every provider at the first letter of a session, then only those whose items said
    // "incomplete": without this item, `guid` typed after other words would never be asked.
    if (!GUID_WORD.test(word.word))
      return {
        suggestions: [item(newGuid(), formats[0].format, formats[0].upper, 4)],
        incomplete: true,
      };
    const suggestions = ([4, 7] as const).flatMap((version) => {
      const guid = newGuid(version);
      return formats.map(({ format, upper }, order) => item(guid, format, upper, version, order));
    });
    return { suggestions, incomplete: true };
  },
};

// Per language, not `'*'`: Monaco asks a `'*'` provider only when the language's own (the
// language server) offers nothing, and Roslyn always offers `Guid`.
for (const { id } of LANGUAGES)
  monaco.languages.registerCompletionItemProvider(id, guidSuggestions);

/* Colours. */

const CSS_LANGUAGES = ['css', 'scss', 'less', 'sass', 'html', 'angular-html'];
const CODE_LANGUAGES = [
  'csharp',
  'csharp-scratch',
  'razor',
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
  'angular-ts',
  'json',
  'jsonc',
];
const COLOR_LANGUAGES = [...CSS_LANGUAGES, 'xml', ...CODE_LANGUAGES];

const flavourOf = (language: string): 'css' | 'xaml' | 'code' | null =>
  CSS_LANGUAGES.includes(language)
    ? 'css'
    : language === 'xml'
      ? 'xaml'
      : CODE_LANGUAGES.includes(language)
        ? 'code'
        : null;

const toMonaco = (c: Rgba) => ({ red: c.r / 255, green: c.g / 255, blue: c.b / 255, alpha: c.a });
const fromMonaco = (c: monaco.languages.IColor): Rgba => ({
  r: Math.round(c.red * 255),
  g: Math.round(c.green * 255),
  b: Math.round(c.blue * 255),
  a: Math.round(c.alpha * 1000) / 1000,
});

/** Longest text scanned for colours (a minified bundle is skipped). */
const MAX_COLOR_SCAN = 2_000_000;

const colorProvider: monaco.languages.DocumentColorProvider = {
  provideDocumentColors(model) {
    const flavour = flavourOf(model.getLanguageId());
    const text = model.getValue();
    if (!flavour || text.length > MAX_COLOR_SCAN) return [];
    return findColors(text, flavour).map((found) => {
      const start = model.getPositionAt(found.start);
      const end = model.getPositionAt(found.end);
      return {
        color: toMonaco(found.color),
        range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
      };
    });
  },
  provideColorPresentations(model, info) {
    const flavour = flavourOf(model.getLanguageId());
    const color = fromMonaco(info.color);
    const original = model.getValueInRange(info.range);
    const labels: string[] = [];
    if (flavour === 'xaml') labels.push(toHex(color, 'argb', true));
    else if (/^Color\.From/i.test(original)) labels.push(formatColor(color, 'csharp')!);
    else {
      labels.push(toHex(color, 'rgba', /[A-F]/.test(original)), formatColor(color, 'rgb')!);
      if (flavour === 'css') labels.push(formatColor(color, 'hsl')!, formatColor(color, 'oklch')!);
    }
    // The syntax already written comes first (rgb() stays rgb()).
    const same = labels.findIndex(
      (l) => l.slice(0, 3).toLowerCase() === original.slice(0, 3).toLowerCase(),
    );
    if (same > 0) labels.unshift(...labels.splice(same, 1));
    return labels.map((label) => ({ label }));
  },
};

for (const id of COLOR_LANGUAGES) monaco.languages.registerColorProvider(id, colorProvider);

/* Context menu and commands. */

function activeEditor(): monaco.editor.ICodeEditor | undefined {
  const tabId = useWorkspace.getState().activeId;
  const path = tabId ? useEditors.getState().of(tabId).active : null;
  if (!tabId || !path) return undefined;
  const uri = uriOf(tabId, path).toString();
  return monaco.editor.getEditors().find((e) => e.getModel()?.uri.toString() === uri);
}

function insertGuid(editor: monaco.editor.ICodeEditor | undefined) {
  const model = editor?.getModel();
  const selections = editor?.getSelections();
  if (!editor || !model || !selections) return;
  const [{ format, upper }] = guidFormatsOf(model.getLanguageId());
  // One new GUID per cursor (multi-cursor: as many GUIDs).
  editor.pushUndoStop();
  editor.executeEdits(
    'baku.devtools.guid',
    selections.map((range) => ({
      range,
      text: formatGuid(newGuid(), format, upper),
      forceMoveMarkers: true,
    })),
  );
  editor.pushUndoStop();
}

async function compareWithClipboard(editor: monaco.editor.ICodeEditor | undefined) {
  const model = editor?.getModel();
  if (!editor || !model) return;
  let clip: string;
  try {
    clip = await navigator.clipboard.readText();
  } catch (error) {
    notify.error(t('devtools.editor.clipboardFailed'), error);
    return;
  }
  const name = decodeURIComponent(model.uri.path.split('/').pop() ?? '');
  const selection = editor.getSelection();
  // The whole document: a comparison tab beside the files (lib/compare/documents.ts), live. A
  // selection is a snippet: the toolbox's comparison.
  if (model.uri.scheme === 'baku' && (!selection || selection.isEmpty())) {
    const path = model.uri.path.slice(1);
    useEditors.getState().open(model.uri.authority, comparePath(path, clipboardSide(clip)), {
      pin: true,
      focus: true,
    });
    return;
  }
  const text =
    selection && !selection.isEmpty() ? model.getValueInRange(selection) : model.getValue();
  useDevTools.getState().show('compare', {
    left: { text, name },
    right: { text: clip, name: t('devtools.editor.clipboard') },
  });
}

function openSelection(editor: monaco.editor.ICodeEditor | undefined) {
  const model = editor?.getModel();
  const selection = editor?.getSelection();
  if (!model) return;
  const text = selection && !selection.isEmpty() ? model.getValueInRange(selection) : '';
  if (!text.trim()) {
    useDevTools.getState().show();
    return;
  }
  const tool = guessTool(text);
  useDevTools.getState().show(tool, { text: tool === 'color' ? text.trim() : text });
}

monaco.editor.addEditorAction({
  id: 'baku.devtools.insertGuid',
  label: t('devtools.editor.insertGuid'),
  contextMenuGroupId: '1_modification',
  contextMenuOrder: 50,
  run: (editor) => insertGuid(editor),
});

monaco.editor.addEditorAction({
  id: 'baku.devtools.openSelection',
  label: t('devtools.editor.openSelection'),
  contextMenuGroupId: '9_cutcopypaste',
  contextMenuOrder: 10,
  run: (editor) => openSelection(editor),
});

monaco.editor.addEditorAction({
  id: 'baku.devtools.compareClipboard',
  label: t('devtools.editor.compareClipboard'),
  contextMenuGroupId: '9_cutcopypaste',
  contextMenuOrder: 11,
  run: (editor) => void compareWithClipboard(editor),
});

registerCommands(
  {
    id: 'editor.insertGuid',
    label: (tr) => tr('devtools.editor.insertGuid'),
    group: (tr) => tr('devtools.group'),
    enabled: () => !!activeEditor(),
    run: () => insertGuid(activeEditor()),
  },
  {
    id: 'editor.compareClipboard',
    label: (tr) => tr('devtools.editor.compareClipboard'),
    group: (tr) => tr('devtools.group'),
    enabled: () => !!activeEditor(),
    run: () => void compareWithClipboard(activeEditor()),
  },
  {
    id: 'editor.openInDevTools',
    label: (tr) => tr('devtools.editor.openSelection'),
    group: (tr) => tr('devtools.group'),
    enabled: () => !!activeEditor(),
    run: () => openSelection(activeEditor()),
  },
);
