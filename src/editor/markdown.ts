// Markdown in the editor (issue #74): lists continued on Enter, "Format table", an image pasted
// as a file in `assets/` next to the document, completion of links to workspace files and to
// headings, and diagnostics (broken links and anchors, markdownlint in a worker). Installed with
// the editor chunk (index.ts); the logic is pure and tested in src/markdown/editing.ts.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import {
  brokenLinks,
  continueList,
  documentLinks,
  findTable,
  formatTable,
  headingAnchors,
  linkContext,
  pastedImagePath,
  relativeLink,
} from '../markdown/editing';
import { resolvePath } from '../markdown/links';
import { DEFAULT_LINT_CONFIG, lintMarkdown, parseLintConfig } from '../markdown/lint';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

type Model = monaco.editor.ITextModel;
type Editor = monaco.editor.IStandaloneCodeEditor;

const LANGUAGE = 'markdown';
const OWNER = 'markdown';
export const FORMAT_TABLE = 'baku.markdown.formatTable';

function docOf(model: Model): { tabId: string; path: string; root: string } | null {
  if (model.uri.scheme !== 'baku' || model.getLanguageId() !== LANGUAGE) return null;
  const tabId = model.uri.authority;
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
  return root ? { tabId, path: model.uri.path.slice(1), root } : null;
}

/* ── Enter, tables, pasted images (per editor) ───────────────────────────── */

function enter(editor: Editor) {
  const model = editor.getModel();
  const selection = editor.getSelection();
  const continuation =
    model && selection?.isEmpty()
      ? continueList(model.getLineContent(selection.positionLineNumber), selection.positionColumn)
      : null;
  if (!model || !selection || !continuation) {
    editor.trigger('keyboard', 'type', { text: '\n' });
    return;
  }
  const line = selection.positionLineNumber;
  editor.pushUndoStop();
  if (continuation.kind === 'end') {
    const end = model.getLineMaxColumn(line);
    editor.executeEdits(OWNER, [
      { range: new monaco.Range(line, continuation.from, line, end), text: '' },
    ]);
    editor.setPosition({ lineNumber: line, column: continuation.from });
  } else {
    const text = `${model.getEOL()}${continuation.text}`;
    editor.executeEdits(OWNER, [{ range: selection, text, forceMoveMarkers: true }]);
    editor.setPosition({ lineNumber: line + 1, column: continuation.text.length + 1 });
    editor.revealPosition({ lineNumber: line + 1, column: continuation.text.length + 1 });
  }
  editor.pushUndoStop();
}

function formatTableAt(editor: Editor) {
  const model = editor.getModel();
  const position = editor.getPosition();
  if (!model || !position || model.getLanguageId() !== LANGUAGE) return;
  const lines = model.getLinesContent();
  const range = findTable(lines, position.lineNumber - 1);
  if (!range) {
    notify.info(t('editor.markdown.noTable'));
    return;
  }
  const [start, end] = range;
  const formatted = formatTable(lines.slice(start, end + 1));
  editor.pushUndoStop();
  editor.executeEdits(OWNER, [
    {
      range: new monaco.Range(start + 1, 1, end + 1, model.getLineMaxColumn(end + 1)),
      text: formatted.join(model.getEOL()),
    },
  ]);
  editor.pushUndoStop();
}

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const base64Of = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** An image pasted in a Markdown document: written to `assets/`, then linked. */
async function pasteImage(editor: Editor, file: File) {
  const model = editor.getModel();
  const doc = model && docOf(model);
  const selection = editor.getSelection();
  if (!doc || !selection) return;
  const path = pastedImagePath(doc.path, IMAGE_TYPES[file.type] ?? 'png');
  try {
    await backend.createBase64(...onDisk(doc.root, path), await base64Of(file));
  } catch (error) {
    notify.error(t('editor.markdown.pasteFailed'), error);
    return;
  }
  editor.pushUndoStop();
  editor.executeEdits(OWNER, [
    { range: selection, text: `![](${relativeLink(doc.path, path)})`, forceMoveMarkers: true },
  ]);
  editor.pushUndoStop();
  notify.flash(t('editor.markdown.imagePasted', { path }));
}

/** The Markdown helpers of an editor view (createView, index.ts). */
export function installMarkdownEditing(editor: Editor) {
  editor.addCommand(
    monaco.KeyCode.Enter,
    () => enter(editor),
    `editorTextFocus && editorLangId == '${LANGUAGE}' && !suggestWidgetVisible && !inSnippetMode && !editorHasMultipleSelections && !editorReadonly`,
  );
  editor.addAction({
    id: FORMAT_TABLE,
    label: t('editor.markdown.formatTable'),
    precondition: `editorLangId == '${LANGUAGE}' && !editorReadonly`,
    contextMenuGroupId: '1_modification',
    contextMenuOrder: 2,
    run: () => formatTableAt(editor),
  });
  // Paste: an image of the clipboard becomes a file (capture: before Monaco's own paste).
  editor.getContainerDomNode().addEventListener(
    'paste',
    (event: ClipboardEvent) => {
      const model = editor.getModel();
      if (
        !model ||
        model.getLanguageId() !== LANGUAGE ||
        editor.getOption(monaco.editor.EditorOption.readOnly)
      )
        return;
      const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type in IMAGE_TYPES);
      if (!file) return;
      event.preventDefault();
      event.stopPropagation();
      void pasteImage(editor, file);
    },
    true,
  );
}

/* ── Link completion ─────────────────────────────────────────────────────── */

const anchorsCache = new Map<string, { at: number; anchors: string[] }>();

async function anchorsOfFile(root: string, path: string): Promise<string[] | null> {
  if (!/\.(md|markdown)$/i.test(path)) return null;
  const key = `${root}\n${path}`;
  const hit = anchorsCache.get(key);
  if (hit && Date.now() - hit.at < 10_000) return hit.anchors;
  const text = await backend
    .readFile(...onDisk(root, path))
    .then((f) => f.text)
    .catch(() => null);
  if (text === null) return [];
  const anchors = headingAnchors(text);
  anchorsCache.set(key, { at: Date.now(), anchors });
  return anchors;
}

monaco.languages.registerCompletionItemProvider(LANGUAGE, {
  triggerCharacters: ['(', '/', '#', '.'],
  async provideCompletionItems(model, position) {
    const doc = docOf(model);
    if (!doc) return { suggestions: [] };
    const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
    const context = linkContext(before);
    if (!context) return { suggestions: [] };
    const typed = context.typed;
    const range = new monaco.Range(
      position.lineNumber,
      position.column - typed.length,
      position.lineNumber,
      position.column,
    );
    if (context.kind === 'anchor') {
      const target = context.file ? resolvePath(doc.path, context.file) : null;
      const anchors = context.file
        ? target
          ? ((await anchorsOfFile(doc.root, target)) ?? [])
          : []
        : headingAnchors(model.getValue());
      return {
        suggestions: [...new Set(anchors)].map((anchor) => ({
          label: `#${anchor}`,
          filterText: anchor,
          insertText: anchor,
          kind: monaco.languages.CompletionItemKind.Reference,
          range,
        })),
      };
    }
    const query = typed.replace(/^(\.\.?\/)+/, '');
    const found = await backend.findFiles([doc.root], query, 60).catch(() => null);
    const suggestions = (found?.matches ?? [])
      .filter((f) => f.root === doc.root && f.path !== doc.path)
      .map((f, i) => {
        const link = relativeLink(doc.path, f.path);
        return {
          label: link,
          detail: f.path,
          insertText: link,
          filterText: typed ? `${typed}${link}` : link,
          sortText: String(i).padStart(3, '0'),
          kind: /\.(png|jpe?g|gif|svg|webp)$/i.test(f.path)
            ? monaco.languages.CompletionItemKind.File
            : monaco.languages.CompletionItemKind.Reference,
          range,
        };
      });
    return { suggestions, incomplete: !!found?.indexing };
  },
});

/* ── Diagnostics ─────────────────────────────────────────────────────────── */

const configs = new Map<string, { at: number; config: Record<string, unknown> }>();

/** The workspace's `.markdownlint.json(c)`, read again every 30 s at most. */
async function lintConfig(root: string): Promise<Record<string, unknown>> {
  const hit = configs.get(root);
  if (hit && Date.now() - hit.at < 30_000) return hit.config;
  let config = DEFAULT_LINT_CONFIG;
  for (const name of ['.markdownlint.json', '.markdownlint.jsonc']) {
    const text = await backend
      .readFile(root, name)
      .then((f) => f.text)
      .catch(() => null);
    const parsed = text === null ? null : parseLintConfig(text);
    if (parsed) {
      config = parsed;
      break;
    }
  }
  configs.set(root, { at: Date.now(), config });
  return config;
}

async function diagnose(model: Model) {
  const doc = docOf(model);
  if (!doc || model.isDisposed()) return;
  const version = model.getAlternativeVersionId();
  const text = model.getValue();
  const listings = new Map<string, Promise<Set<string>>>();
  const exists = async (path: string) => {
    const slash = path.lastIndexOf('/');
    const dir = slash < 0 ? '' : path.slice(0, slash);
    if (!listings.has(dir))
      listings.set(
        dir,
        backend
          .listFiles(...onDisk(doc.root, dir), [], true)
          .then((entries) => new Set(entries.map((e) => e.name)))
          .catch(() => new Set<string>()),
      );
    return (await listings.get(dir)!).has(path.slice(slash + 1));
  };
  const anchorsOf = async (path: string) => {
    const anchors = await anchorsOfFile(doc.root, path);
    return anchors ? new Set(anchors.map((a) => a.toLowerCase())) : null;
  };
  const own = new Set(headingAnchors(text).map((a) => a.toLowerCase()));
  const [issues, broken] = await Promise.all([
    lintConfig(doc.root).then((config) => lintMarkdown(text, config)),
    brokenLinks(documentLinks(text), doc.path, own, exists, anchorsOf).catch(() => []),
  ]);
  if (model.isDisposed() || model.getAlternativeVersionId() !== version) return;
  const markers: monaco.editor.IMarkerData[] = [
    ...broken.map((b) => ({
      severity: monaco.MarkerSeverity.Warning,
      message:
        b.reason === 'file'
          ? t('editor.markdown.brokenFile', { path: b.subject })
          : t('editor.markdown.brokenAnchor', { anchor: b.subject }),
      source: 'Markdown',
      startLineNumber: b.line,
      startColumn: b.start,
      endLineNumber: b.line,
      endColumn: b.end,
    })),
    ...issues.map((issue) => {
      const length =
        issue.length || Math.max(1, model.getLineLength(issue.line) - issue.column + 1);
      return {
        severity: monaco.MarkerSeverity.Info,
        message: `${issue.description}${issue.detail ? ` [${issue.detail}]` : ''}`,
        source: 'markdownlint',
        code: issue.url
          ? { value: `${issue.rule}/${issue.alias}`, target: monaco.Uri.parse(issue.url) }
          : issue.rule,
        startLineNumber: issue.line,
        startColumn: issue.column,
        endLineNumber: issue.line,
        endColumn: issue.column + length,
      };
    }),
  ];
  monaco.editor.setModelMarkers(model, OWNER, markers);
}

const timers = new WeakMap<Model, number>();
function schedule(model: Model, delay = 600) {
  window.clearTimeout(timers.get(model));
  timers.set(
    model,
    window.setTimeout(() => void diagnose(model), delay),
  );
}

function watch(model: Model) {
  if (model.uri.scheme !== 'baku') return;
  const changed = () => {
    if (model.getLanguageId() === LANGUAGE) schedule(model);
    else monaco.editor.setModelMarkers(model, OWNER, []);
  };
  if (model.getLanguageId() === LANGUAGE) schedule(model, 200);
  model.onDidChangeContent(changed);
  model.onDidChangeLanguage(changed);
}

monaco.editor.onDidCreateModel(watch);
for (const model of monaco.editor.getModels()) watch(model);
