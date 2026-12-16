// Git in the editor (issue #75): lines added, modified and deleted against HEAD in the gutter
// (a click shows the change inline, with "Revert" after a confirmation), the blame of the
// cursor's line at its end (a setting, off by default), the blame of the whole file beside its
// lines (a toggle per document: date and author, then the message, shaded by age; a click
// compares the commit's change), and the actions of the context menu (show the change, blame,
// history, Gitsune). Everything is read by the engine off the UI thread: the gutter after a
// pause in the typing (`GUTTER_MS`), the blame once per version of the text and only when it is
// shown. Nothing at all for a document outside a repository.
import { currentLocale, t } from '../i18n';
import { backend } from '../lib/backend';
import { isDecompiled } from '../lib/decompiled';
import { askConfirm } from '../lib/confirm';
import { handOff } from '../lib/git/handoff';
import type { BlameCommit, FileBlame, LineChange } from '../lib/git/types';
import { relativeTime } from '../lib/notifications';
import { compareCommitChange } from '../components/git/gitActions';
import { blameKey, gitTab, openFileHistory, toggleFileBlame, useGit } from '../store/git';
import { useSettings } from '../store/settings';
import { notify } from '../store/toasts';
import { monaco } from './monaco';
import '../styles/git.css';

type Editor = monaco.editor.ICodeEditor;
type Model = monaco.editor.ITextModel;

/** Context key of an editor showing a document of a repository. */
const IN_REPOSITORY = 'bakuGitRepository';

/** Pause in the typing before the gutter is computed again. */
const GUTTER_MS = 400;
/** Pause before the blame of an edited text is computed again (annotation on). */
const BLAME_MS = 1200;
/** Space between the end of a line and its blame annotation. */
const EM_SPACE = String.fromCharCode(0x2003);
/** Characters of the file blame column (the editor's font is monospaced). */
const BLAME_WIDTH = 30;
/** Shades of the file blame, from the newest commits to the oldest. */
const BLAME_AGES = 5;
const NBSP = String.fromCharCode(0xa0);
/** Lines of HEAD shown at most in the inline view before it scrolls. */
const MAX_ZONE_LINES = 12;

/** Tab and location of a document's model (`baku://<tab id>/<path>`, editor/index.ts). */
function docOf(model: Model): { tabId: string; path: string } | null {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: model.uri.path.slice(1) };
}

/**
 * The main root's documents only (an attached folder's `@id/…` is not the tab's repository, nor
 * a document of an assembly, `decompiled:…`, issue #78).
 */
const repositoryOf = (model: Model) => {
  const doc = docOf(model);
  if (!doc || doc.path.startsWith('@') || isDecompiled(doc.path) || doc.path.startsWith('ef:'))
    return null;
  const tab = gitTab(doc.tabId);
  return tab?.info ? { ...doc, root: tab.root, version: tab.version } : null;
};

/** Blame of each model, for one version of its text. */
const blames = new WeakMap<Model, { version: number; blame: Promise<FileBlame | null> }>();

function blameOf(model: Model): Promise<FileBlame | null> {
  const known = blames.get(model);
  const version = model.getAlternativeVersionId();
  if (known && known.version === version) return known.blame;
  const repo = repositoryOf(model);
  const blame = repo
    ? backend.git.blame(repo.root, repo.path, model.getValue()).catch(() => null)
    : Promise.resolve(null);
  blames.set(model, { version, blame });
  return blame;
}

/** Lines of a blame hunk → its commit (`undefined`: not committed). */
function commitAt(blame: FileBlame, line: number) {
  const hunk = blame.hunks.find((h) => line >= h.start && line < h.start + h.lines);
  if (!hunk) return null;
  return hunk.commit ? (blame.commits.find((c) => c.id === hunk.commit) ?? null) : undefined;
}

/** `text` cut or padded to `width` characters (no-break spaces: the column keeps its width). */
function fit(text: string, width: number) {
  const chars = [...text];
  const cut = chars.length > width ? `${chars.slice(0, width - 1).join('')}…` : text;
  return cut + NBSP.repeat(Math.max(0, width - [...cut].length));
}

/** Short date of a commit, in the language of the interface. */
const shortDate = (commit: BlameCommit) =>
  new Date(commit.time * 1000).toLocaleDateString(currentLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });

/**
 * Decorations of the file blame: a column of fixed width before each line, the first line of a
 * block with its date and author, the second its message, shaded by the commit's age among the
 * file's commits. The column is injected text, never a stop for the cursor.
 */
function fileBlameDecorations(blame: FileBlame): monaco.editor.IModelDeltaDecoration[] {
  const commits = new Map(blame.commits.map((c) => [c.id, c]));
  const times = blame.commits.map((c) => c.time).sort((a, b) => a - b);
  const age = (commit: BlameCommit) => {
    if (times.length < 2) return 0;
    const rank = times.indexOf(commit.time) / (times.length - 1);
    return Math.min(BLAME_AGES - 1, Math.floor((1 - rank) * BLAME_AGES));
  };
  const out: monaco.editor.IModelDeltaDecoration[] = [];
  // Consecutive hunks of one commit (lines moved within it) read as one block.
  let previous: string | null | undefined;
  let k = 0;
  for (const hunk of blame.hunks) {
    const commit = hunk.commit ? commits.get(hunk.commit) : undefined;
    const shade = commit ? `age-${age(commit)}` : 'uncommitted';
    if (hunk.commit !== previous) k = 0;
    previous = hunk.commit;
    for (let i = 0; i < hunk.lines; i++, k++) {
      let text = '';
      if (k === 0)
        text = commit
          ? `${shortDate(commit)} ${commit.author}`
          : hunk.commit
            ? hunk.commit.slice(0, 8)
            : t('git.blame.uncommitted');
      else if (k === 1 && commit) text = commit.summary;
      const line = hunk.start + i;
      out.push({
        range: new monaco.Range(line, 1, line, 1),
        options: {
          // An empty range at the start of the line: drawn only when asked.
          showIfCollapsed: true,
          before: {
            content: fit(text, BLAME_WIDTH),
            inlineClassName: `git-blame-col ${shade}${k === 0 ? ' first' : ''}${k === 1 ? ' summary' : ''}`,
            cursorStops: monaco.editor.InjectedTextCursorStops.None,
          },
        },
      });
    }
  }
  return out;
}

/** What one editor view shows. */
interface GitView {
  editor: Editor;
  changes: LineChange[];
  showChangeAt(line: number): void;
}
const views = new WeakMap<Editor, GitView>();

const kindLabel = (change: LineChange) =>
  t(`git.gutter.${change.kind}`, {
    count: change.kind === 'deleted' ? change.oldLines.length : change.count,
  });

/** Gutter, inline change and blame annotation of an editor view (created by `createView`). */
export function installGit(editor: monaco.editor.IStandaloneCodeEditor) {
  const gutter = editor.createDecorationsCollection();
  const annotation = editor.createDecorationsCollection();
  const fileBlame = editor.createDecorationsCollection();
  let fileBlameTimer: ReturnType<typeof setTimeout> | undefined;
  // The Git actions of the context menu are only offered in a repository.
  const inRepository = editor.createContextKey<boolean>(IN_REPOSITORY, false);
  let changes: LineChange[] = [];
  let gutterTimer: ReturnType<typeof setTimeout> | undefined;
  let blameTimer: ReturnType<typeof setTimeout> | undefined;
  let request = 0;
  let zone: { id: string; widget: monaco.editor.IOverlayWidget } | null = null;

  const draw = () => {
    gutter.set(
      changes.map((change) => {
        const deleted = change.kind === 'deleted';
        const line = deleted ? Math.max(1, change.start - 1) : change.start;
        return {
          range: new monaco.Range(line, 1, deleted ? line : change.start + change.count - 1, 1),
          options: {
            isWholeLine: true,
            linesDecorationsClassName: `git-gutter ${change.kind}${deleted && change.start > 1 ? ' below' : ''}`,
            linesDecorationsTooltip: kindLabel(change),
          },
        };
      }),
    );
  };

  const refreshGutter = async () => {
    const model = editor.getModel();
    const repo = model && repositoryOf(model);
    inRepository.set(!!repo);
    const seq = ++request;
    if (!model || !repo || !useSettings.getState().gitGutter) {
      changes = [];
      gutter.clear();
      return;
    }
    const found = await backend.git
      .lineChanges(repo.root, repo.path, model.getValue())
      .catch(() => [] as LineChange[]);
    if (seq !== request || editor.getModel() !== model) return;
    changes = found;
    draw();
  };
  const scheduleGutter = (delay = GUTTER_MS) => {
    clearTimeout(gutterTimer);
    gutterTimer = setTimeout(() => void refreshGutter(), delay);
  };

  const refreshAnnotation = async () => {
    const model = editor.getModel();
    const position = editor.getPosition();
    if (!model || !position || !useSettings.getState().gitBlameLine || !repositoryOf(model)) {
      annotation.clear();
      return;
    }
    const blame = await blameOf(model);
    if (editor.getModel() !== model || !blame || blame.unavailable) return annotation.clear();
    const line = editor.getPosition()?.lineNumber ?? position.lineNumber;
    const commit = commitAt(blame, line);
    if (commit === null) return annotation.clear();
    const text = commit
      ? t('git.blame.annotation', {
          author: commit.author,
          when: relativeTime(commit.time * 1000, Date.now(), currentLocale()),
          summary: commit.summary,
        })
      : t('git.blame.uncommitted');
    const end = model.getLineMaxColumn(line);
    annotation.set([
      {
        // The whole line: injected text is not drawn after an empty range.
        range: new monaco.Range(line, 1, line, end),
        options: {
          after: { content: `${EM_SPACE}${text}`, inlineClassName: 'git-blame-inline' },
          hoverMessage: commit
            ? { value: `${commit.id.slice(0, 8)} · ${commit.summary}` }
            : undefined,
        },
      },
    ]);
  };
  const scheduleAnnotation = (delay = 0) => {
    clearTimeout(blameTimer);
    blameTimer = setTimeout(() => void refreshAnnotation(), delay);
  };

  /** Whether the blame of the editor's document is shown beside its lines. */
  const fileBlameOn = () => {
    const model = editor.getModel();
    const doc = model && docOf(model);
    return !!doc && !!useGit.getState().fileBlame[blameKey(doc.tabId, doc.path)];
  };
  const refreshFileBlame = async () => {
    const model = editor.getModel();
    if (!model || !fileBlameOn() || !repositoryOf(model)) return fileBlame.clear();
    const blame = await blameOf(model);
    if (editor.getModel() !== model || !fileBlameOn()) return;
    if (!blame || blame.unavailable) {
      fileBlame.clear();
      notify.flash(t('git.blame.unavailable'));
      return;
    }
    fileBlame.set(fileBlameDecorations(blame));
  };
  const scheduleFileBlame = (delay = 0) => {
    clearTimeout(fileBlameTimer);
    fileBlameTimer = setTimeout(() => void refreshFileBlame(), delay);
  };

  const closeZone = (focus = false) => {
    if (!zone) return;
    const { id, widget } = zone;
    zone = null;
    editor.changeViewZones((accessor) => accessor.removeZone(id));
    editor.removeOverlayWidget(widget);
    if (focus) editor.focus();
  };

  const revert = async (change: LineChange) => {
    const ok = await askConfirm({
      title: t('git.gutter.revertTitle'),
      message: t('git.gutter.revertMessage'),
      confirmLabel: t('git.gutter.revert'),
      danger: true,
    });
    const model = editor.getModel();
    if (!ok || !model) return;
    const eol = model.getEOL();
    const count = model.getLineCount();
    const old = change.oldLines.join(eol);
    let range: monaco.Range;
    let text = old;
    if (change.kind === 'deleted') {
      if (change.start <= count) {
        range = new monaco.Range(change.start, 1, change.start, 1);
        text = old + eol;
      } else {
        const column = model.getLineMaxColumn(count);
        range = new monaco.Range(count, column, count, column);
        text = eol + old;
      }
    } else {
      const end = change.start + change.count - 1;
      if (change.kind === 'modified')
        range = new monaco.Range(change.start, 1, end, model.getLineMaxColumn(end));
      else if (end < count) range = new monaco.Range(change.start, 1, end + 1, 1);
      else if (change.start > 1)
        range = new monaco.Range(
          change.start - 1,
          model.getLineMaxColumn(change.start - 1),
          end,
          model.getLineMaxColumn(end),
        );
      else range = new monaco.Range(1, 1, end, model.getLineMaxColumn(end));
      if (change.kind === 'added') text = '';
    }
    closeZone(true);
    editor.pushUndoStop();
    editor.executeEdits('baku.git.revert', [{ range, text, forceMoveMarkers: true }]);
    editor.pushUndoStop();
    notify.flash(t('git.gutter.reverted'));
  };

  const showChange = (change: LineChange) => {
    closeZone();
    const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight);
    const shown = Math.min(change.oldLines.length, MAX_ZONE_LINES);
    const height = 34 + shown * lineHeight + (shown ? 8 : 0);
    const dom = document.createElement('div');
    dom.className = `git-hunk ${change.kind}`;
    dom.setAttribute('role', 'group');
    dom.setAttribute('aria-label', kindLabel(change));
    dom.style.height = `${height}px`;
    const head = document.createElement('div');
    head.className = 'git-hunk-head';
    const title = document.createElement('span');
    title.className = 'git-hunk-title';
    title.textContent = change.oldLines.length
      ? `${kindLabel(change)} · ${t('git.gutter.head')}`
      : kindLabel(change);
    const button = (label: string, primary: boolean, run: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn small${primary ? ' danger' : ''}`;
      b.textContent = label;
      b.addEventListener('click', run);
      return b;
    };
    const revertButton = button(t('git.gutter.revert'), true, () => void revert(change));
    head.append(
      title,
      revertButton,
      button(t('git.gutter.close'), false, () => closeZone(true)),
    );
    dom.append(head);
    if (change.oldLines.length) {
      const pre = document.createElement('pre');
      pre.className = 'git-hunk-old';
      pre.style.maxHeight = `${shown * lineHeight + 8}px`;
      pre.style.lineHeight = `${lineHeight}px`;
      pre.style.fontFamily = editor.getOption(monaco.editor.EditorOption.fontInfo).fontFamily;
      pre.textContent = change.oldLines.join('\n');
      pre.tabIndex = 0;
      dom.append(pre);
    }
    dom.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeZone(true);
      }
    });
    const layout = editor.getLayoutInfo();
    dom.style.left = `${layout.contentLeft}px`;
    dom.style.width = `${Math.max(200, layout.contentWidth - layout.verticalScrollbarWidth - 8)}px`;
    const widget: monaco.editor.IOverlayWidget = {
      getId: () => 'baku.git.change',
      getDomNode: () => dom,
      getPosition: () => null,
    };
    const after = change.kind === 'deleted' ? change.start - 1 : change.start + change.count - 1;
    let id = '';
    editor.changeViewZones((accessor) => {
      id = accessor.addZone({
        afterLineNumber: Math.max(0, after),
        heightInPx: height,
        domNode: document.createElement('div'),
        onDomNodeTop: (top) => {
          dom.style.top = `${top}px`;
        },
      });
    });
    editor.addOverlayWidget(widget);
    zone = { id, widget };
    editor.revealLineInCenterIfOutsideViewport(Math.max(1, after));
    // Keyboard: the change is reachable at once (Escape returns to the text).
    requestAnimationFrame(() => revertButton.focus());
  };

  const changeAt = (line: number) =>
    changes.find((c) =>
      c.kind === 'deleted'
        ? line === Math.max(1, c.start - 1) || line === c.start
        : line >= c.start && line < c.start + c.count,
    );

  const view: GitView = {
    editor,
    get changes() {
      return changes;
    },
    showChangeAt(line) {
      const change = changeAt(line);
      if (change) showChange(change);
      else notify.flash(t('git.gutter.none'));
    },
  };
  views.set(editor, view);

  editor.onMouseDown((e) => {
    // A click in the file blame: the change of that line's commit, in a comparison tab.
    if (e.target.element?.closest('.git-blame-col') && e.target.position) {
      void compareLineCommit(editor, e.target.position.lineNumber);
      return;
    }
    if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS) return;
    const line = e.target.position?.lineNumber;
    const change = line ? changeAt(line) : undefined;
    if (change) showChange(change);
  });
  editor.onDidChangeModel(() => {
    closeZone();
    changes = [];
    gutter.clear();
    annotation.clear();
    fileBlame.clear();
    scheduleGutter(0);
    scheduleAnnotation();
    scheduleFileBlame();
  });
  editor.onDidChangeModelContent(() => {
    closeZone();
    scheduleGutter();
    if (useSettings.getState().gitBlameLine) {
      annotation.clear();
      scheduleAnnotation(BLAME_MS);
    }
    // The column moves with the lines meanwhile; the edited lines become "not committed".
    if (fileBlameOn()) scheduleFileBlame(BLAME_MS);
  });
  let lastLine = 0;
  editor.onDidChangeCursorPosition((e) => {
    if (e.position.lineNumber === lastLine) return;
    lastLine = e.position.lineNumber;
    if (useSettings.getState().gitBlameLine) scheduleAnnotation(80);
  });

  // The repository changed (a batch of the watcher, a commit…) or a setting: computed again.
  const stopGit = useGit.subscribe((state, previous) => {
    const model = editor.getModel();
    const doc = model && docOf(model);
    if (!doc) return;
    if (state.fileBlame !== previous.fileBlame) {
      const key = blameKey(doc.tabId, doc.path);
      if (!!state.fileBlame[key] !== !!previous.fileBlame[key]) scheduleFileBlame();
    }
    if (state.tabs[doc.tabId] === previous.tabs[doc.tabId]) return;
    const before = previous.tabs[doc.tabId];
    const after = state.tabs[doc.tabId];
    if (before?.version === after?.version && before?.info === after?.info) return;
    if (before?.info?.head !== after?.info?.head) blames.delete(model);
    scheduleGutter(0);
    scheduleAnnotation();
    if (fileBlameOn()) scheduleFileBlame();
  });
  const stopSettings = useSettings.subscribe((state, previous) => {
    if (state.gitGutter !== previous.gitGutter) scheduleGutter(0);
    if (state.gitBlameLine !== previous.gitBlameLine) scheduleAnnotation();
  });
  editor.onDidDispose(() => {
    clearTimeout(gutterTimer);
    clearTimeout(blameTimer);
    clearTimeout(fileBlameTimer);
    stopGit();
    stopSettings();
  });
}

/** Document and line of an editor's cursor, in a repository. */
function placeOf(editor: Editor) {
  const model = editor.getModel();
  const position = editor.getPosition();
  const repo = model && repositoryOf(model);
  return repo && position ? { ...repo, model, line: position.lineNumber } : null;
}

/** Command of a Git code lens: the change of a member's last commit, in a comparison tab. */
const LENS_COMMAND = 'baku.git.lensCommit';
monaco.editor.registerCommand(
  LENS_COMMAND,
  (_accessor, uri: string, commit: string, path: string) => {
    const model = monaco.editor.getModel(monaco.Uri.parse(uri));
    const doc = model && docOf(model);
    if (doc) compareCommitChange(doc.tabId, doc.path, commit, path);
  },
);

/** Whether a document gets the Git code lenses: in a repository, the setting on. */
export const gitLensesWanted = (model: Model) =>
  useSettings.getState().gitCodeLens && !!repositoryOf(model);

/**
 * The Git code lens of lines `start`–`end` (a type or a member): its last change (author, how
 * long ago) and its number of authors, from the blame of the text; its command compares that
 * change. Lines changed and not committed yet read "changed locally". `null`: nothing to say.
 */
export async function gitLensOf(
  model: Model,
  start: number,
  end: number,
): Promise<monaco.languages.Command | null> {
  if (!gitLensesWanted(model)) return null;
  const blame = await blameOf(model);
  if (!blame || blame.unavailable) return null;
  const commits = new Map(blame.commits.map((c) => [c.id, c]));
  let last: { commit: BlameCommit; path: string } | null = null;
  let local = false;
  const authors = new Set<string>();
  for (const hunk of blame.hunks) {
    if (hunk.start > end || hunk.start + hunk.lines - 1 < start) continue;
    const commit = hunk.commit ? commits.get(hunk.commit) : undefined;
    if (!commit) {
      local = true;
      continue;
    }
    authors.add(commit.email || commit.author);
    if (!last || commit.time > last.commit.time) last = { commit, path: hunk.origPath };
  }
  if (!last && !local) return null;
  const parts: string[] = [];
  if (local) parts.push(t('git.lens.uncommitted'));
  if (last)
    parts.push(
      t('git.lens.last', {
        author: last.commit.author,
        when: relativeTime(last.commit.time * 1000, Date.now(), currentLocale()),
      }),
    );
  if (authors.size > 1) parts.push(t('git.lens.authors', { count: authors.size }));
  return {
    id: last ? LENS_COMMAND : '',
    title: parts.join(' · '),
    tooltip: last ? `${last.commit.id.slice(0, 8)} · ${last.commit.summary}` : undefined,
    arguments: last ? [model.uri.toString(), last.commit.id, last.path] : undefined,
  };
}

/**
 * Compares the change of the commit of an editor's line (the file blame's click, the context
 * menu). A line not committed yet has none: said briefly.
 */
async function compareLineCommit(editor: Editor, line: number) {
  const model = editor.getModel();
  const repo = model && repositoryOf(model);
  if (!model || !repo) return;
  const blame = await blameOf(model);
  const hunk = blame?.hunks.find((h) => line >= h.start && line < h.start + h.lines);
  if (!hunk?.commit) {
    notify.flash(t('git.blame.uncommitted'));
    return;
  }
  compareCommitChange(repo.tabId, repo.path, hunk.commit, hunk.origPath);
}

monaco.editor.addEditorAction({
  id: 'baku.git.showChange',
  label: t('git.commands.showChange'),
  precondition: IN_REPOSITORY,
  contextMenuGroupId: '8_git',
  contextMenuOrder: 1,
  run: (editor) => {
    const place = placeOf(editor);
    if (place) views.get(editor)?.showChangeAt(place.line);
  },
});

monaco.editor.addEditorAction({
  id: 'baku.git.blameView',
  label: t('git.commands.blameView'),
  precondition: IN_REPOSITORY,
  contextMenuGroupId: '8_git',
  contextMenuOrder: 2,
  run: (editor) => {
    const place = placeOf(editor);
    if (place) toggleFileBlame(place.tabId, place.path);
  },
});

monaco.editor.addEditorAction({
  id: 'baku.git.lineCommit',
  label: t('git.commands.lineCommit'),
  precondition: IN_REPOSITORY,
  contextMenuGroupId: '8_git',
  contextMenuOrder: 2.2,
  run: (editor) => {
    const place = placeOf(editor);
    if (place) void compareLineCommit(editor, place.line);
  },
});

monaco.editor.addEditorAction({
  id: 'baku.git.fileHistory',
  label: t('git.commands.fileHistory'),
  precondition: IN_REPOSITORY,
  contextMenuGroupId: '8_git',
  contextMenuOrder: 2.5,
  run: (editor) => {
    const place = placeOf(editor);
    if (place) void openFileHistory(place.tabId, place.path);
  },
});

monaco.editor.addEditorAction({
  id: 'baku.git.lineInGitsune',
  label: t('git.gitsune.blame'),
  precondition: IN_REPOSITORY,
  contextMenuGroupId: '8_git',
  contextMenuOrder: 3,
  run: (editor) => {
    const place = placeOf(editor);
    if (place) void handOff(place.tabId, { action: 'blame', path: place.path, line: place.line });
  },
});

monaco.editor.addEditorAction({
  id: 'baku.git.historyInGitsune',
  label: t('git.gitsune.history'),
  precondition: IN_REPOSITORY,
  contextMenuGroupId: '8_git',
  contextMenuOrder: 4,
  run: (editor) => {
    const place = placeOf(editor);
    if (place) void handOff(place.tabId, { action: 'history', path: place.path });
  },
});
