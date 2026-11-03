// The project's own formatters (issue #72): the workspace's Prettier and the SDK's
// `dotnet format`, chosen per language in Settings › Languages and files (lib/formatters.ts),
// with the language server's formatting as the fallback. Used by "Format Document" and by
// "Format on save" (formatting.ts), in the same save path; Markdown and YAML, which have no
// server, get a document formatter of their own here (Prettier only).
import { describeError, t } from '../i18n';
import { backend } from '../lib/backend';
import {
  formatterGroup,
  minimalEdit,
  needsDetection,
  resolveFormatter,
  type Formatter,
} from '../lib/formatters';
import type { FormatterInfo } from '../lib/languages/backend';
import { onDisk } from '../lib/locations';
import { useLanguages } from '../store/languages';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

/** What the projects of the files have, by `root\nfolder` (asked once a minute at most). */
const detected = new Map<string, { at: number; info: Promise<FormatterInfo> }>();
const DETECT_MS = 60_000;

function detect(root: string, path: string): Promise<FormatterInfo> {
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const key = `${root}\n${folder}`;
  const known = detected.get(key);
  if (known && Date.now() - known.at < DETECT_MS) return known.info;
  const info = backend.languages
    .formatDetect(root, path)
    .catch(() => ({ prettier: false, prettierConfig: false }));
  detected.set(key, { at: Date.now(), info });
  return info;
}

/** Tab, workspace root and location of a model (`baku://<tab>/<location>`). */
function placeOf(model: monaco.editor.ITextModel) {
  if (model.uri.scheme !== 'baku') return null;
  const tabId = model.uri.authority;
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
  return root ? { tabId, root, path: model.uri.path.slice(1) } : null;
}

/** The formatter that formats a model now (Prettier and `dotnet format` only when found). */
export async function formatterOf(model: monaco.editor.ITextModel): Promise<Formatter> {
  const group = formatterGroup(model.getLanguageId());
  const place = placeOf(model);
  if (!group || !place) return 'lsp';
  const choice = useLanguages.getState().formatters[group];
  const info = needsDetection(choice, group)
    ? await detect(...onDisk(place.root, place.path))
    : null;
  return resolveFormatter(choice, group, info);
}

/**
 * Edits of the project's formatter for a whole model; `undefined` when the language server
 * formats it (or nothing does), `[]` when nothing changes or the text changed meanwhile. A
 * failure (a syntax error) is reported and changes nothing.
 */
export async function projectFormatEdits(
  model: monaco.editor.ITextModel,
): Promise<monaco.languages.TextEdit[] | undefined> {
  const formatter = await formatterOf(model);
  const place = placeOf(model);
  if (formatter === 'lsp' || !place) return undefined;
  const [root, path] = onDisk(place.root, place.path);
  const version = model.getVersionId();
  const text = model.getValue();
  let formatted: string | null;
  try {
    formatted =
      formatter === 'prettier'
        ? await backend.languages.formatPrettier(root, path, text)
        : await backend.languages.formatDotnet(
            root,
            path,
            text,
            useLanguages.getState().dotnetFormatStyle,
          );
  } catch (error) {
    const name = place.path.split('/').pop() ?? place.path;
    notify.warning(
      t('languages.formatters.failed', {
        formatter: formatter === 'prettier' ? 'Prettier' : 'dotnet format',
        name,
      }),
      describeError(error, t),
    );
    return [];
  }
  // Prettier went away meanwhile: the language server formats.
  if (formatted === null) return undefined;
  if (model.isDisposed() || model.getVersionId() !== version) return [];
  const edit = minimalEdit(text, formatted);
  if (!edit) return [];
  const start = model.getPositionAt(edit.start);
  const end = model.getPositionAt(edit.end);
  return [
    {
      range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
      text: edit.text,
    },
  ];
}

// Markdown and YAML: Prettier only (no language server formats them).
for (const language of ['markdown', 'yaml'])
  monaco.languages.registerDocumentFormattingEditProvider(language, {
    displayName: 'Prettier',
    async provideDocumentFormattingEdits(model) {
      return (await projectFormatEdits(model)) ?? null;
    },
  });
