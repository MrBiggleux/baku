// Git in the editor (issue #75): lines added, modified and deleted against HEAD in the gutter
// (a click shows the change inline, with "Revert" after a confirmation), the blame of the
// cursor's line at its end (a setting, off by default), and the actions of the context menu
// (show the change, blame view, Gitsune). Everything is read by the engine off the UI thread:
// the gutter after a pause in the typing (`GUTTER_MS`), the blame once per version of the text
// and only when the annotation is on. Nothing at all for a document outside a repository.
import { currentLocale, t } from '../i18n';
import { backend } from '../lib/backend';
import { isDecompiled } from '../lib/decompiled';
import { askConfirm } from '../lib/confirm';
import { handOff } from '../lib/git/handoff';
import type { FileBlame, LineChange } from '../lib/git/types';
import { relativeTime } from '../lib/notifications';
import { gitTab, openBlameView, openFileHistory, setDocumentTextPort, useGit } from '../store/git';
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
    scheduleGutter(0);
    scheduleAnnotation();
  });
  editor.onDidChangeModelContent(() => {
    closeZone();
    scheduleGutter();
    if (useSettings.getState().gitBlameLine) {
      annotation.clear();
      scheduleAnnotation(BLAME_MS);
    }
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
    if (!doc || state.tabs[doc.tabId] === previous.tabs[doc.tabId]) return;
    const before = previous.tabs[doc.tabId];
    const after = state.tabs[doc.tabId];
    if (before?.version === after?.version && before?.info === after?.info) return;
    if (before?.info?.head !== after?.info?.head) blames.delete(model);
    scheduleGutter(0);
    scheduleAnnotation();
  });
  const stopSettings = useSettings.subscribe((state, previous) => {
    if (state.gitGutter !== previous.gitGutter) scheduleGutter(0);
    if (state.gitBlameLine !== previous.gitBlameLine) scheduleAnnotation();
  });
  editor.onDidDispose(() => {
    clearTimeout(gutterTimer);
    clearTimeout(blameTimer);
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

// The text of an open document for the palette's blame view (store/git.ts).
setDocumentTextPort(
  (tabId, path) =>
    monaco.editor
      .getModel(monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` }))
      ?.getValue() ?? undefined,
);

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
    if (place) void openBlameView(place.tabId, place.path, place.line, place.model.getValue());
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
