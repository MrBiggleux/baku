// Replace in files (issue #71): the search of the Search panel previewed with its replacement
// (the engine computes them, regex groups included), shown in the rename's multi-file preview
// (#41, one checkbox per file and per occurrence), then applied as one operation: the documents
// loaded in the editor through their models (one undo step each), the other files by the engine
// in their own encoding and line ends, refused when they changed since the preview. "Undo"
// (toast, palette) takes the whole operation back while nothing changed since.
import { t } from '../i18n';
import { getDocumentPort } from '../store/documents';
import { useEditors } from '../store/editors';
import { useRename } from '../store/rename';
import { focusReplace, useSearch } from '../store/search';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { backend } from './backend';
import { registerCommands } from './commands';
import { onDisk, relocate } from './locations';
import { fromLspEdit, replaceFiles } from './replace';
import type { FileReplacements, ReplaceApplied, SearchOptions } from './types';

/** What one application changed, to undo it. */
interface Applied {
  tabId: string;
  title: string;
  /** Undo functions of the edited documents (`false`: the document changed since). */
  documents: { path: string; undo: () => boolean }[];
  /** Files written by the engine: root, relative path and what undoes them. */
  files: { root: string; path: string; location: string; applied: ReplaceApplied }[];
}

let last: Applied | null = null;

/** The last replace of the active tab can still be undone. */
export const canUndoReplace = () => !!last && last.tabId === useWorkspace.getState().activeId;

/** Takes the last replace back; the files changed since are left as they are (and listed). */
export async function undoLastReplace(): Promise<void> {
  const applied = last;
  if (!applied) return;
  last = null;
  const failed: string[] = [];
  for (const document of applied.documents) if (!document.undo()) failed.push(document.path);
  for (const file of applied.files)
    try {
      await backend.applyReplace(file.root, file.path, file.applied.digest, file.applied.undo);
    } catch {
      failed.push(file.location);
    }
  if (failed.length)
    notify.error(t('search.replace.undoFailed', { count: failed.length }), failed.join('\n'));
  else notify.success(t('search.replace.undone'), applied.title);
  useSearch.getState().run(applied.tabId);
}

/**
 * Opens the preview of the replacement of the active search of a tab: one engine call per
 * root (the workspace's, each attached folder's), with the text of the loaded documents.
 */
export async function previewReplaceInFiles(tabId: string): Promise<void> {
  const search = useSearch.getState().of(tabId);
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace || !search.query || !search.files.length) return;
  const port = getDocumentPort();
  const openDocs = new Set(
    useEditors
      .getState()
      .of(tabId)
      .docs.map((d) => d.path),
  );
  const loadedText = (location: string) =>
    openDocs.has(location) ? port?.text(tabId, location) : undefined;
  const options: SearchOptions = {
    query: search.query,
    regex: search.filters.regex,
    caseSensitive: search.filters.caseSensitive,
    wholeWord: search.filters.wholeWord,
    include: [],
    exclude: [],
    includeIgnored: true,
  };
  // The files of the results, grouped by root.
  const byRoot = new Map<string, { location: string; path: string }[]>();
  for (const file of search.files) {
    const [root, path] = onDisk(workspace.root, file.path);
    byRoot.set(root, [...(byRoot.get(root) ?? []), { location: file.path, path }]);
  }
  let results: { root: string; like: string; files: FileReplacements[] }[];
  try {
    results = await Promise.all(
      [...byRoot].map(async ([root, files]) => ({
        root,
        like: files[0].location,
        files: await backend.previewReplace(
          root,
          options,
          search.replace,
          files.map((f) => ({ path: f.path, text: loadedText(f.location) })),
        ),
      })),
    );
  } catch (error) {
    notify.error(t('search.replace.failed'), error);
    return;
  }
  const digests = new Map<string, { root: string; path: string; digest: string }>();
  const files = results.flatMap(({ root, like, files }) => {
    for (const f of files)
      digests.set(relocate(like, f.path), { root, path: f.path, digest: f.digest });
    return replaceFiles(
      files,
      (path) => relocate(like, path),
      (location) => loadedText(location) !== undefined,
    );
  });
  if (!files.length) {
    notify.info(t('search.replace.nothing'));
    return;
  }
  const title = t('search.replace.title', { query: search.query, replace: search.replace });
  useRename.getState().start({
    tabId,
    path: '',
    placeholder: '',
    preview: { title, files, outside: 0, onApplied: (summary) => applied(summary) },
    edits: () => Promise.reject('failed'),
    async apply(kept) {
      const failed: string[] = [];
      const done: Applied = { tabId, title, documents: [], files: [] };
      for (const file of kept) {
        const edits = file.edits.map(fromLspEdit);
        const undo = file.open ? getDocumentPort()?.edit(tabId, file.path, edits) : null;
        if (undo) {
          done.documents.push({ path: file.path, undo });
          continue;
        }
        const target = digests.get(file.path);
        try {
          if (!target) throw new Error(file.path);
          const result = await backend.applyReplace(target.root, target.path, target.digest, edits);
          done.files.push({
            root: target.root,
            path: target.path,
            location: file.path,
            applied: result,
          });
        } catch {
          failed.push(file.path);
        }
      }
      if (done.documents.length || done.files.length) last = done;
      return failed;
    },
    done: () => {},
  });

  function applied(summary: string) {
    notify.action(title, summary, {
      label: t('search.replace.undo'),
      run: () => void undoLastReplace(),
    });
    // The results follow the new text.
    useSearch.getState().run(tabId);
  }
}

// "Replace in files" ({key:replaceInFiles}) and "Undo replace in files" (while the last one can
// be undone) in the palette.
registerCommands(
  {
    id: 'search.replaceInFiles',
    label: (tr) => tr('search.replace.command'),
    group: (tr) => tr('search.replace.group'),
    shortcut: 'replaceInFiles',
    run: focusReplace,
  },
  {
    id: 'search.undoReplace',
    label: (tr) => tr('search.replace.undoCommand'),
    group: (tr) => tr('search.replace.group'),
    enabled: canUndoReplace,
    run: () => undoLastReplace(),
  },
);
