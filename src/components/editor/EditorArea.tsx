// Editor area of a workspace tab (issue #17): the editor groups (issue #71), side by side or
// stacked with resizable splitters, each with the tab strip of its documents and its own Monaco
// editor (through the facade of src/editor/, ADR 0001; one model per document, shared by the
// groups). Loaded with `React.lazy` by WorkspaceCenter: Monaco is never on the start-up path.
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Circle,
  Code2,
  Columns2,
  FileText,
  Pin,
  SquareSplitHorizontal,
  TableProperties,
  X,
} from 'lucide-react';
import {
  Fragment,
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import {
  applyTheme,
  codeFontFamily,
  createView,
  documentText,
  highlightCode,
  loadDocument,
  onDocumentChange,
  remeasureFonts,
  saveDocument,
  type DocumentInfo,
  type EditorView,
  type ViewOptions,
  useNoteLanguages,
} from '../../editor';
import { useAnimations, useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { describeError, t as translate, useT } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { isMenuKey, openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import {
  absolutePath,
  closeDocuments,
  closeGroupDocuments,
  fileName,
} from '../../lib/editorActions';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { flexShares } from '../../lib/flexShares';
import type { OriginKind } from '../../lib/decompiled';
import { displayPath, onDisk, relativePath } from '../../lib/locations';
import { pathParts } from '../../lib/pathParts';
import type { TabGroupColor } from '../../lib/tabGroups';
import { efDocumentTitle, isEfDocument } from '../../lib/ef/documents';
import { isWf3Document, wf3DocumentTitle } from '../../lib/wf3/documents';
import { isNote, noteExtension, noteId } from '../../lib/notes/documents';
import { noteTitle, useNotes } from '../../store/notes';
import { isHighContrast } from '../../lib/themes';
import { beginDrag, useDropSurface, useDropTarget, type DragData } from '../../store/drag';
import {
  getTextFormatPort,
  siblingGroup,
  directionTarget,
  type MoveDirection,
  useEditors,
  useTextFormat,
  type EditorDoc,
  type SplitDirection,
  type TextFormatPort,
  type TextFormatStatus,
} from '../../store/editors';
import { useLocalHistory } from '../../store/localHistory';
import { useTransformPreview } from '../../store/transformPreview';
import { transformBase } from '../../lib/xdt';
import { useLanguagePicker } from '../../store/languageOverrides';
import { isLogPath, useLogView, type LogFileMode } from '../../store/logView';
import { isMarkdownPath, useMarkdownView, type MarkdownMode } from '../../store/markdownView';
import {
  modeOf,
  resourceKind,
  saveResourceView,
  switchResourceMode,
  useResourceView,
} from '../../store/resourceView';
import { ResourceModes } from '../resx/ResourceModes';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import type { AttachedFolder } from '../../lib/types';
import type { WorkspaceTab } from '../../store/workspace';
import { useWorkspace } from '../../store/workspace';
import '../../styles/editor.css';
import '../../styles/editorGroups.css';
import { DecompiledBanner } from './DecompiledBanner';
import { DiskChangeNotice } from './DiskChangeNotice';
import { LanguageDialog } from './LanguageDialog';
import { noteCommands, noteMenuItems, saveNoteAs } from './noteActions';
import { NoteTools } from './NoteTools';
import { gitTabMenu } from '../git/gitActions';
import { TabGroupChip, TabGroupEditor } from './TabGroups';
import { tabGroupCommands, tabGroupMenu, useTabSlots } from './tabGroupActions';
import { CompareDocument } from './CompareDocument';
import { shortcutText } from '../../lib/shortcuts';
import {
  compareCommands,
  compareMenuItems,
  compareTabItems,
  compareTitle,
  compareViewKey,
  compareViews,
  sideLabel,
} from './compareActions';
import { isCompare, parseCompare } from '../../lib/compare/documents';
import { Splitter } from '../Splitter';
import { Segmented } from '../ui';

// Markdown preview (issue #18): its own lazy chunk (markdown-it, styles), loaded with the first
// Markdown document; Mermaid only with the first diagram.
const MarkdownPreview = lazy(() => import('./MarkdownPreview'));
// Log viewer (issue #57): `*.log`, `*.clef` and `*.ndjson` files open in the structured log view
// (its own chunk) rather than in Monaco, which only loads them in the "Text" mode.
const LogView = lazy(() => import('../logs/LogView'));
// .NET resource editors (issue #62): `.resx` and `.settings` tables by default, the effective
// configuration of `appsettings.json` on demand (their own chunk); Monaco only in the text mode.
const ResourceView = lazy(() => import('../resx/ResourceView'));
// Entity Framework models (ADR 0018): an `ef:` document shows the EF view, never Monaco.
const EfDocument = lazy(() => import('../ef/EfDocument'));
// A WF3 workflow (ADR 0020), loaded when first opened.
const Wf3Document = lazy(() => import('../wf3/Wf3Document'));

/** The editor facade as the preview uses it (a constant: stable prop). */
const PREVIEW_ACCESS = { documentText, onDocumentChange, highlightCode };

const NO_DOCS: readonly EditorDoc[] = [];
const NO_PATHS: readonly string[] = [];
const NO_FOLDERS: readonly AttachedFolder[] = [];
/** Smallest size of a group (px) when a splitter is dragged. */
const MIN_GROUP = 160;

/** Load state of a document: loaded (its info) or failed (the engine error). */
type Loaded = { info: DocumentInfo } | { error: unknown };

/** The views of the groups of a tab, by group id (the commands act on the active one's). */
type Views = MutableRefObject<Map<string, EditorView>>;

export default function EditorArea({ tab }: { tab: WorkspaceTab }) {
  const tabId = tab.id;
  const root = tab.workspace?.root ?? '';
  // React tip: narrow selectors: typing in a document changes none of these. The layout is a
  // string (`g1 g2@l1 g3@l1`): a new string only when a group or a lane comes or goes.
  const layout = useEditors((s) =>
    (s.tabs[tabId]?.groups ?? []).map((g) => (g.lane ? `${g.id}@${g.lane}` : g.id)).join(' '),
  );
  const split = useEditors((s) => s.tabs[tabId]?.split ?? 'row');
  const weights = useEditors((s) => s.tabs[tabId]?.weights);
  const views: Views = useRef(new Map());
  // The lanes, each with its groups (see store/editors.ts).
  const lanes = useMemo(() => {
    const result: { key: string; ids: string[] }[] = [];
    for (const item of layout.split(' ').filter(Boolean)) {
      const [id, lane = id] = item.split('@');
      const last = result[result.length - 1];
      if (last?.key === lane) last.ids.push(id);
      else result.push({ key: lane, ids: [id] });
    }
    return result;
  }, [layout]);
  const ids = useMemo(() => lanes.flatMap((l) => l.ids), [lanes]);

  // Theme: rebuilt from the CSS variables whenever the palette or the accent changes. Declared
  // first, so that the editors are created with it.
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const accent = useSettings((s) => s.accent);
  // React tip: `useEffect`, not `useLayoutEffect`: layout effects of children run before the
  // one of App that writes the palette on <html> (useTheme), passive effects after all of them.
  useEffect(() => {
    applyTheme(kind, isHighContrast(palette));
  }, [kind, palette, accent]);

  const codeFont = useSettings((s) => s.codeFont);
  const fontSize = useSettings((s) => s.codeSize);
  const animations = useAnimations();
  // Hidden symbols (issue #63) and the minimap (issue #71).
  const whitespace = useSettings((s) => s.whitespace);
  const invisibleCharacters = useSettings((s) => s.invisibleCharacters);
  const indentGuides = useSettings((s) => s.indentGuides);
  const rulers = useSettings((s) => s.rulers);
  const minimap = useSettings((s) => s.minimap);
  const inlayHints = useSettings((s) => s.inlayHints);
  const codeLens = useSettings((s) => s.codeLens);
  const options = useMemo(
    // `codeFont` is a dependency: `--font-code` changes with it (hooks/useTheme.ts).
    () => ({
      fontFamily: codeFontFamily(),
      fontSize,
      animations,
      codeFont,
      whitespace,
      invisibleCharacters,
      indentGuides,
      rulers,
      minimap,
      inlayHints,
      codeLens,
    }),
    [
      codeFont,
      fontSize,
      animations,
      whitespace,
      invisibleCharacters,
      indentGuides,
      rulers,
      minimap,
      inlayHints,
      codeLens,
    ],
  );

  useEditorCommands(tabId, root, views);

  const group = (id: string) => (
    <EditorGroupView
      tab={tab}
      groupId={id}
      index={ids.indexOf(id)}
      count={ids.length}
      options={options}
      views={views}
    />
  );
  const across = split === 'row' ? 'column' : 'row';
  return (
    <GridLine
      tabId={tabId}
      direction={split}
      weights={weights}
      count={ids.length}
      cells={lanes.map((lane) => ({
        key: lane.key,
        // A lane of several groups: a line of its own, the other way.
        content:
          lane.ids.length === 1 ? (
            group(lane.ids[0])
          ) : (
            <GridLine
              tabId={tabId}
              direction={across}
              weights={weights}
              count={ids.length}
              cells={lane.ids.map((id) => ({ key: id, group: id, content: group(id) }))}
            />
          ),
        group: lane.ids.length === 1 ? lane.ids[0] : undefined,
      }))}
    >
      <LanguageDialog root={root} />
      <TabGroupEditor />
    </GridLine>
  );
}

interface GridCell {
  /** Group or lane id (its weight). */
  key: string;
  /** Set for a cell holding a group (its slot is a drop and focus target). */
  group?: string;
  content: ReactNode;
}

/**
 * A line of the grid of groups: cells side by side (`row`) or stacked, with splitters between
 * them. The lanes of the area are one; a lane of several groups is one too, inside its cell.
 */
function GridLine({
  tabId,
  direction,
  cells,
  weights,
  count,
  children,
}: {
  tabId: string;
  direction: SplitDirection;
  cells: readonly GridCell[];
  weights: Readonly<Record<string, number>> | undefined;
  /** Groups of the area (the splitters' names). */
  count: number;
  children?: ReactNode;
}) {
  const keys = cells.map((c) => c.key).join(' ');
  // React tip: derived from the props at each render, never kept in state (nothing to sync).
  const grows = flexShares(
    cells.map((c) => c.key),
    weights,
  );
  // Sizes of the cells (px), for the splitters, measured when the line or a cell resizes.
  const container = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => {
      const next: Record<string, number> = {};
      for (const slot of element.querySelectorAll<HTMLElement>(':scope > [data-cell]'))
        next[slot.dataset.cell!] = Math.round(
          direction === 'row' ? slot.offsetWidth : slot.offsetHeight,
        );
      setSizes((previous) =>
        Object.keys(next).length === Object.keys(previous).length &&
        Object.entries(next).every(([id, size]) => previous[id] === size)
          ? previous
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const slot of element.querySelectorAll(':scope > [data-cell]')) observer.observe(slot);
    return () => observer.disconnect();
  }, [keys, direction, weights]);

  const resize = (before: string, after: string, size: number) => {
    const total = (sizes[before] ?? 0) + (sizes[after] ?? 0);
    if (!total) return;
    const share = (weights?.[before] ?? 1) + (weights?.[after] ?? 1);
    useEditors.getState().setWeights(tabId, {
      [before]: (share * size) / total,
      [after]: (share * (total - size)) / total,
    });
  };

  return (
    <div ref={container} className={`editor-grid ${direction}`}>
      {cells.map((cell, index) => {
        const previous = cells[index - 1]?.key;
        const total = previous ? (sizes[previous] ?? 0) + (sizes[cell.key] ?? 0) : 0;
        return (
          <Fragment key={cell.key}>
            {previous && (
              <Splitter
                size={sizes[previous] ?? 0}
                min={MIN_GROUP}
                max={Math.max(MIN_GROUP, total - MIN_GROUP)}
                edge="end"
                orientation={direction === 'row' ? 'vertical' : 'horizontal'}
                label={translate('groups.label', { index, count })}
                onResize={(size) => resize(previous, cell.key, size)}
                onReset={() => resize(previous, cell.key, total / 2)}
              />
            )}
            <div
              className="editor-group-slot"
              data-cell={cell.key}
              data-group={cell.group}
              style={{ flex: `${grows[index]} 1 0` }}
            >
              {cell.content}
            </div>
          </Fragment>
        );
      })}
      {children}
    </div>
  );
}

/** Commands of the editor (palette and shortcuts), registered while the area is mounted. */
function useEditorCommands(tabId: string, root: string, views: Views) {
  useEffect(() => {
    const group = (tr: typeof translate) => tr('editor.group');
    const groupsGroup = (tr: typeof translate) => tr('groups.commandGroup');
    const current = () => useEditors.getState().of(tabId);
    const isActiveTab = () => useWorkspace.getState().activeId === tabId;
    const view = () => views.current.get(current().activeGroup);
    const markdownGroup = (tr: typeof translate) => tr('editor.markdown.group');
    const markdownActive = () => {
      const path = current().active;
      return isActiveTab() && !!path && isMarkdownPath(path);
    };
    const showMode = (mode: MarkdownMode) => {
      const path = current().active;
      if (path) useMarkdownView.getState().setMode(absolutePath(root, path), mode);
    };
    // Indentation and line ends of the shown document (issue #63), through the facade's port.
    const indentGroup = (tr: typeof translate) => tr('editor.indent.group');
    const shownText = () => {
      const status = useTextFormat.getState().tabs[tabId];
      return isActiveTab() && status && status.path === current().active && !status.readOnly
        ? status
        : undefined;
    };
    const onText = (run: (port: TextFormatPort, status: TextFormatStatus) => void) => () => {
      const status = shownText();
      const port = getTextFormatPort();
      if (status && port) run(port, status);
    };
    const hasActive = () => isActiveTab() && current().active !== null;
    const several = () => isActiveTab() && current().groups.length > 1;
    return registerCommands(
      // Notes: Format, Minify, Save as, Delete on the active note (NoteTools.tsx).
      ...noteCommands(tabId, root, () => (isActiveTab() ? current().active : null), view),
      // Comparisons: of the active file, of the two visible editors; their navigation.
      ...compareCommands(tabId, root, isActiveTab),
      // Tab groups: automatic grouping, a new group with the active editor.
      ...tabGroupCommands(tabId, root, isActiveTab),
      {
        // Local history of the shown file (store/localHistory.ts).
        id: 'editor.localHistory',
        label: (tr) => tr('editor.history.command'),
        group,
        enabled: hasActive,
        run: () => {
          const path = current().active;
          if (path) useLocalHistory.getState().show({ tabId, root, path });
        },
      },
      {
        // Preview of a Web.Release.config / App.Debug.config (lib/xdt.ts).
        id: 'editor.previewTransform',
        label: (tr) => tr('editor.transform.command'),
        group,
        enabled: () => hasActive() && transformBase(current().active ?? '') !== null,
        run: () => {
          const transform = current().active;
          const base = transform && transformBase(transform);
          if (transform && base)
            useTransformPreview.getState().show({ tabId, root, transform, base });
        },
      },
      {
        // Rename symbol (issue #41). Its key (F2) is the editor's own binding only: the same key
        // renames a file in the explorer.
        id: 'editor.renameSymbol',
        label: (tr) => tr('editor.rename.action'),
        group,
        enabled: hasActive,
        run: () => view()?.rename(),
      },
      {
        id: 'editor.indentUsingSpaces',
        label: (tr) => tr('editor.indent.useSpaces'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.indentUsing(tabId, s.path, true, s.indentSize)),
      },
      {
        id: 'editor.indentUsingTabs',
        label: (tr) => tr('editor.indent.useTabs'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.indentUsing(tabId, s.path, false, s.tabSize)),
      },
      {
        id: 'editor.detectIndentation',
        label: (tr) => tr('editor.indent.detect'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.detectIndentation(tabId, s.path)),
      },
      {
        id: 'editor.convertIndentationToSpaces',
        label: (tr) => tr('editor.indent.toSpaces'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.convertIndentation(tabId, s.path, true)),
      },
      {
        id: 'editor.convertIndentationToTabs',
        label: (tr) => tr('editor.indent.toTabs'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.convertIndentation(tabId, s.path, false)),
      },
      {
        // Monaco's re-indent, from the indentation rules of the language (languageConfig.ts).
        id: 'editor.reindentSelection',
        label: (tr) => tr('editor.indent.reindentSelection'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: () => view()?.runAction('editor.action.reindentselectedlines'),
      },
      {
        id: 'editor.reindentDocument',
        label: (tr) => tr('editor.indent.reindentDocument'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: () => view()?.runAction('editor.action.reindentlines'),
      },
      ...(['lf', 'crlf'] as const).map((eol) => ({
        id: `editor.eol.${eol}`,
        label: (tr: typeof translate) => tr('editor.eol.change', { eol: eol.toUpperCase() }),
        group: indentGroup,
        enabled: () => {
          const status = shownText();
          return !!status && status.eol !== eol;
        },
        run: onText((port, s) => port.setEol(tabId, s.path, eol)),
      })),
      {
        id: 'markdown.showEditor',
        label: (tr) => tr('editor.markdown.showEditor'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => showMode('editor'),
      },
      {
        id: 'markdown.showSplit',
        label: (tr) => tr('editor.markdown.showSplit'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => showMode('split'),
      },
      {
        id: 'markdown.showPreview',
        label: (tr) => tr('editor.markdown.showPreview'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => showMode('preview'),
      },
      // Issue #74: tables aligned (src/editor/markdown.ts), export to one HTML file.
      {
        id: 'markdown.formatTable',
        label: (tr) => tr('editor.markdown.formatTable'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => view()?.runAction('baku.markdown.formatTable'),
      },
      {
        id: 'markdown.exportHtml',
        label: (tr) => tr('editor.markdown.exportHtml'),
        group: markdownGroup,
        enabled: markdownActive,
        run: async () => {
          const path = current().active;
          const text = path ? documentText(tabId, path) : undefined;
          if (!path || text === undefined) return;
          try {
            const { exportMarkdownHtml } = await import('./MarkdownPreview');
            const saved = await exportMarkdownHtml(
              root,
              path,
              text,
              useSettings.getState().language,
              {
                note: translate('editor.markdown.alerts.note'),
                tip: translate('editor.markdown.alerts.tip'),
                important: translate('editor.markdown.alerts.important'),
                warning: translate('editor.markdown.alerts.warning'),
                caution: translate('editor.markdown.alerts.caution'),
              },
            );
            if (saved) notify.success(translate('editor.markdown.exported'));
          } catch (error) {
            notify.error(translate('editor.markdown.exportFailed'), error);
          }
        },
      },
      {
        id: 'file.save',
        label: (tr) => tr('editor.save'),
        group,
        shortcut: 'save',
        enabled: hasActive,
        run: () => {
          const path = current().active;
          if (!path) return;
          // A note is written by itself: saving it is choosing where (a file).
          if (isNote(path)) return saveNoteAs(tabId, root, path);
          // A comparison: its sides with unsaved edits (open documents edited here).
          if (isCompare(path)) return saveCompared(tabId, root, path);
          // A .resx or .settings shown in its table: the table's session saves (issue #62).
          const kind = resourceKind(path);
          if (
            (kind === 'resx' || kind === 'settings') &&
            modeOf(kind, useResourceView.getState().modes[absolutePath(root, path)]) === 'view'
          )
            return saveResourceView(tabId, path);
          return saveDocument(tabId, root, path).catch((error: unknown) => {
            notify.error(translate('editor.saveFailed', { name: fileName(path) }), error);
          });
        },
      },
      {
        // The tab of the active group (a document another group shows stays open there).
        id: 'editor.close',
        label: (tr) => tr('editor.closeEditor'),
        group,
        shortcut: 'closeTab',
        enabled: hasActive,
        run: () => {
          const { active, activeGroup } = current();
          if (active) void closeGroupDocuments(tabId, activeGroup, [active]);
        },
      },
      {
        id: 'editor.closeAll',
        label: (tr) => tr('editor.closeAllEditors'),
        group,
        enabled: () => isActiveTab() && current().docs.length > 0,
        run: () =>
          void closeDocuments(
            tabId,
            current().docs.map((d) => d.path),
          ),
      },
      // Editor groups and pinned tabs (issue #71).
      {
        id: 'editor.splitRight',
        label: (tr) => tr('groups.splitRight'),
        group: groupsGroup,
        shortcut: 'splitEditor',
        enabled: hasActive,
        run: () => splitActive(tabId, 'row'),
      },
      {
        id: 'editor.splitDown',
        label: (tr) => tr('groups.splitDown'),
        group: groupsGroup,
        enabled: hasActive,
        run: () => splitActive(tabId, 'column'),
      },
      {
        id: 'editor.moveToNextGroup',
        label: (tr) => tr('groups.moveToNext'),
        group: groupsGroup,
        shortcut: 'moveEditorToNextGroup',
        enabled: hasActive,
        run: () => moveActive(tabId, 1),
      },
      {
        id: 'editor.moveToPreviousGroup',
        label: (tr) => tr('groups.moveToPrevious'),
        group: groupsGroup,
        shortcut: 'moveEditorToPreviousGroup',
        enabled: hasActive,
        run: () => moveActive(tabId, -1),
      },
      ...MOVE_DIRECTIONS.map(({ direction, command }) => ({
        id: `editor.move${direction[0].toUpperCase()}${direction.slice(1)}`,
        label: (tr: typeof translate) => tr(command),
        group: groupsGroup,
        enabled: () => {
          const { active, activeGroup } = current();
          return hasActive() && !!active && !!directionTarget(current(), activeGroup, direction);
        },
        run: () => {
          const { active, activeGroup } = current();
          if (active) moveTabTo(tabId, activeGroup, active, direction);
        },
      })),
      {
        id: 'editor.focusNextGroup',
        label: (tr) => tr('groups.focusNext'),
        group: groupsGroup,
        enabled: several,
        run: () => focusSibling(tabId, 1),
      },
      {
        id: 'editor.focusPreviousGroup',
        label: (tr) => tr('groups.focusPrevious'),
        group: groupsGroup,
        enabled: several,
        run: () => focusSibling(tabId, -1),
      },
      {
        id: 'editor.joinGroups',
        label: (tr) => tr('groups.join'),
        group: groupsGroup,
        enabled: several,
        run: () => useEditors.getState().joinGroups(tabId),
      },
      {
        id: 'editor.closeGroup',
        label: (tr) => tr('groups.closeGroup'),
        group: groupsGroup,
        enabled: several,
        run: () => {
          const { groups, activeGroup } = current();
          const paths = groups.find((g) => g.id === activeGroup)?.paths ?? [];
          void closeGroupDocuments(tabId, activeGroup, paths);
        },
      },
      {
        id: 'editor.togglePin',
        label: (tr) => {
          const { active, docs } = current();
          return tr(docs.find((d) => d.path === active)?.pinned ? 'groups.unpin' : 'groups.pin');
        },
        group: groupsGroup,
        shortcut: 'pinTab',
        enabled: hasActive,
        run: () => {
          const { active, docs } = current();
          if (active)
            useEditors
              .getState()
              .setPinned(tabId, active, !docs.find((d) => d.path === active)?.pinned);
        },
      },
      {
        id: 'editor.closeOthers',
        label: (tr) => tr('editor.closeOthers'),
        group,
        enabled: hasActive,
        run: () => {
          const { active, activeGroup } = current();
          if (active)
            void closeGroupDocuments(tabId, activeGroup, othersOf(tabId, activeGroup, active));
        },
      },
      // Name and paths of the active file (the tab menu's "Copy").
      ...(['name', 'folder', 'full', 'relative'] as const).map((part) => ({
        id: `editor.copy.${part}`,
        label: (tr: typeof translate) => tr(`editor.copy.${part}Command`),
        group,
        enabled: () => {
          const path = current().active;
          return hasActive() && !!path && !isNote(path) && !isCompare(path);
        },
        run: () => {
          const path = current().active;
          if (!path) return;
          const full = absolutePath(root, path);
          const text =
            part === 'name'
              ? pathParts(full).name
              : part === 'folder'
                ? pathParts(full).folder
                : part === 'full'
                  ? full
                  : relativePath(path);
          void navigator.clipboard
            ?.writeText(text)
            .then(() =>
              notify.flash(translate(part === 'name' ? 'editor.copy.nameCopied' : 'editor.copied')),
            )
            .catch(() => {});
        },
      })),
      {
        id: 'editor.changeLanguage',
        label: (tr) => tr('groups.language.change'),
        group,
        enabled: hasActive,
        run: () => {
          const path = current().active;
          if (path) useLanguagePicker.getState().show(tabId, path);
        },
      },
    );
  }, [tabId, root, views]);
}

/** Splits the active group: its document in a new group beside it, which gets the focus. */
function splitActive(tabId: string, direction: SplitDirection) {
  const state = useEditors.getState();
  const { activeGroup } = state.of(tabId);
  state.split(tabId, activeGroup, direction);
  const created = state.of(tabId).activeGroup;
  useEditors.getState().focusGroup(tabId, created, true);
}

/** Moves the active tab to the next or previous group (a new one at the end). */
function moveTab(tabId: string, from: string, path: string, step: 1 | -1) {
  const state = useEditors.getState();
  const tabState = state.of(tabId);
  const sibling = siblingGroup(tabState, from, step);
  // A tab alone in its group has nowhere new to go on that side.
  const alone = tabState.groups.find((g) => g.id === from)?.paths.length === 1;
  if (!sibling && alone) return;
  state.moveToGroup(
    tabId,
    path,
    from,
    sibling
      ? { group: sibling.id }
      : {
          beside: from,
          direction: tabState.groups.length > 1 ? tabState.split : 'row',
          before: step < 0,
        },
  );
  useEditors.getState().focusGroup(tabId, useEditors.getState().of(tabId).activeGroup, true);
}

/** The directions of "Move", with their icon and texts (menu entry, command). */
const MOVE_DIRECTIONS = [
  {
    direction: 'left',
    Icon: ArrowLeft,
    label: 'groups.move.left',
    command: 'groups.move.leftCommand',
  },
  {
    direction: 'right',
    Icon: ArrowRight,
    label: 'groups.move.right',
    command: 'groups.move.rightCommand',
  },
  { direction: 'up', Icon: ArrowUp, label: 'groups.move.up', command: 'groups.move.upCommand' },
  {
    direction: 'down',
    Icon: ArrowDown,
    label: 'groups.move.down',
    command: 'groups.move.downCommand',
  },
] as const;

/** Moves a tab to the group on one side (a new one there), which gets the focus. */
function moveTabTo(tabId: string, from: string, path: string, direction: MoveDirection) {
  const state = useEditors.getState();
  state.moveInDirection(tabId, path, from, direction);
  state.focusGroup(tabId, useEditors.getState().of(tabId).activeGroup, true);
}

function moveActive(tabId: string, step: 1 | -1) {
  const { active, activeGroup } = useEditors.getState().of(tabId);
  if (active) moveTab(tabId, activeGroup, active, step);
}

function focusSibling(tabId: string, step: 1 | -1) {
  const state = useEditors.getState().of(tabId);
  const index = state.groups.findIndex((g) => g.id === state.activeGroup);
  const next = state.groups[(index + step + state.groups.length) % state.groups.length];
  if (next) useEditors.getState().focusGroup(tabId, next.id, true);
}

/** The tabs "close others" closes: the group's others, pinned ones kept. */
function othersOf(tabId: string, groupId: string, path: string) {
  const state = useEditors.getState().of(tabId);
  const pinned = new Set(state.docs.filter((d) => d.pinned).map((d) => d.path));
  const paths = state.groups.find((g) => g.id === groupId)?.paths ?? [];
  return paths.filter((p) => p !== path && !pinned.has(p));
}

interface GroupProps {
  tab: WorkspaceTab;
  groupId: string;
  index: number;
  count: number;
  options: ViewOptions & { codeFont: string };
  views: Views;
}

/** Where a tab dropped on the editor goes: into this group, or a new group on one side. */
type BodyTarget = 'center' | 'left' | 'right' | 'top' | 'bottom';

/** One editor group: its tab strip, its Monaco view, the viewers and notices of its document. */
function EditorGroupView({ tab, groupId, index, count, options, views }: GroupProps) {
  const t = useT();
  const tabId = tab.id;
  const root = tab.workspace?.root ?? '';
  const paths = useEditors((s) => s.tabs[tabId]?.groups.find((g) => g.id === groupId)?.paths);
  const active =
    useEditors((s) => s.tabs[tabId]?.groups.find((g) => g.id === groupId)?.active) ?? null;
  const isActiveGroup = useEditors((s) => s.tabs[tabId]?.activeGroup === groupId);
  const docs = useEditors((s) => s.tabs[tabId]?.docs) ?? NO_DOCS;
  const focusRequest = useEditors((s) => s.tabs[tabId]?.focusRequest ?? 0);
  const reveal = useEditors((s) => {
    const r = s.tabs[tabId]?.reveal;
    return r && r.group === groupId ? r : undefined;
  });
  const host = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const focusWanted = useRef(false);

  // One Monaco editor per group, for its lifetime (React tip: created in an effect, because it
  // needs the DOM element; disposed by the cleanup function).
  useEffect(() => {
    if (!host.current) return;
    const created = createView(host.current, options);
    view.current = created;
    const registry = views.current;
    registry.set(groupId, created);
    void document.fonts?.ready.then(remeasureFonts);
    return () => {
      created.dispose();
      view.current = null;
      if (registry.get(groupId) === created) registry.delete(groupId);
    };
    // Created once; later option changes go through `setOptions` below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    view.current?.setOptions(options);
  }, [options]);

  // Log file: the viewer by default (remembered per file), Monaco only in the "Text" mode.
  const logFile = !!active && isLogPath(active);
  const logKey = logFile ? absolutePath(root, active) : '';
  const logText = useLogView((s) => (logKey ? !!s.textFiles[logKey] : false));
  const logViewer = logFile && !logText;
  // .NET resource file: its view or its text (remembered per file, store/resourceView.ts).
  const resource = active ? resourceKind(active) : null;
  const resourceKey = resource ? absolutePath(root, active!) : '';
  const resourceMode = useResourceView((s) => (resourceKey ? s.modes[resourceKey] : undefined));
  const resourceViewer = !!resource && modeOf(resource, resourceMode) === 'view';
  const efDocument = !!active && isEfDocument(active);
  const wf3Document = !!active && isWf3Document(active);
  const compareDocument = !!active && isCompare(active);
  const viewer = logViewer || resourceViewer || efDocument || wf3Document || compareDocument;

  // Active document: loaded on demand, then shown.
  useEffect(() => {
    // A note needs no workspace (the start page's tab shows notes too).
    if (!active || (!root && !isNote(active)) || viewer) return;
    let current = true;
    loadDocument(tabId, root, active).then(
      (info) => {
        if (!current) return;
        setLoaded((l) => (l[active] && 'info' in l[active] ? l : { ...l, [active]: { info } }));
        view.current?.show(tabId, active);
        if (focusWanted.current) {
          focusWanted.current = false;
          // Unless the user went to the palette or a dialog meanwhile (a slow load).
          if (!document.activeElement?.closest('[role="dialog"], .palette, [role="menu"]'))
            view.current?.focus();
        }
      },
      (error) => {
        if (current) setLoaded((l) => ({ ...l, [active]: { error } }));
      },
    );
    return () => {
      current = false;
    };
  }, [tabId, root, active, viewer]);

  // Focus asked by the explorer (double click, Enter) or a group command: given to the active
  // group once its document is shown.
  useEffect(() => {
    if (!focusRequest || useEditors.getState().of(tabId).activeGroup !== groupId) return;
    const shown = active && loaded[active];
    if (active && isCompare(active)) compareViews.get(compareViewKey(tabId, groupId))?.view.focus();
    else if (shown && 'info' in shown) view.current?.focus();
    else focusWanted.current = true;
    // Only on a new request, not when the load state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // Place asked by a search result or the error list: selected once its document is shown.
  const shownReveal = reveal && reveal.path === active ? loaded[reveal.path] : undefined;
  const revealed = useRef(0);
  useEffect(() => {
    if (!reveal || !shownReveal || !('info' in shownReveal) || revealed.current === reveal.seq)
      return;
    revealed.current = reveal.seq;
    // A document already loaded is shown at once (the effect above shows it a microtask
    // later): the place must not go to the previous one (back / forward, issue #41).
    view.current?.show(tabId, reveal.path);
    view.current?.reveal(reveal.line, reveal.column, reveal.length);
    if (reveal.references) view.current?.findReferences();
  }, [tabId, reveal, shownReveal]);

  // A tab dropped on the editor: into this group, or a new group on a side (issue #71).
  const surfaceId = `editor-body:${tabId}:${groupId}`;
  const dropTarget = useDropTarget<BodyTarget>(surfaceId);
  useDropSurface<BodyTarget>(surfaceId, {
    accepts: (data) => data.kind === 'editor' && data.tabId === tabId,
    over: (x, y, data) => {
      const rect = body.current?.getBoundingClientRect();
      if (!rect || data.kind !== 'editor') return null;
      const fx = (x - rect.left) / rect.width;
      const fy = (y - rect.top) / rect.height;
      // Any side: along the lanes a new lane, across them a new group in this one's lane.
      if (fx < 0.25) return 'left';
      if (fx > 0.75) return 'right';
      if (fy < 0.25) return 'top';
      if (fy > 0.75) return 'bottom';
      return data.group === groupId ? null : 'center';
    },
    drop: (data, target) => {
      if (data.kind !== 'editor') return;
      const state = useEditors.getState();
      state.moveToGroup(
        tabId,
        data.path,
        data.group,
        target === 'center'
          ? { group: groupId }
          : {
              beside: groupId,
              direction: target === 'left' || target === 'right' ? 'row' : 'column',
              before: target === 'left' || target === 'top',
            },
      );
      state.focusGroup(tabId, useEditors.getState().of(tabId).activeGroup, true);
    },
  });

  const shown = active ? loaded[active] : undefined;
  const info = shown && 'info' in shown ? shown.info : undefined;
  // Markdown document: view mode remembered per file (editor, side by side, preview only).
  const markdown = !!active && isMarkdownPath(active);
  const modeKey = markdown ? absolutePath(root, active) : '';
  const storedMode = useMarkdownView((s) => (modeKey ? s.modes[modeKey] : undefined));
  const previewable = markdown && !!info && !info.tooLarge;
  const mode: MarkdownMode = previewable ? (storedMode ?? 'editor') : 'editor';
  const panelId = `editor-panel-${tabId}-${groupId}`;
  const focusGroup = () => useEditors.getState().focusGroup(tabId, groupId);
  return (
    <section
      className={`editor-area editor-group${isActiveGroup && count > 1 ? ' active-group' : ''}`}
      aria-label={count > 1 ? t('groups.label', { index: index + 1, count }) : undefined}
      onFocusCapture={focusGroup}
      onPointerDownCapture={focusGroup}
    >
      <div className="editor-tabbar">
        <EditorTabs
          tabId={tabId}
          root={root}
          groupId={groupId}
          panelId={panelId}
          paths={paths ?? NO_PATHS}
          docs={docs}
          active={active}
          groupIndex={index}
          groupCount={count}
        />
        {active && isNote(active) && (
          <NoteTools tabId={tabId} root={root} path={active} view={view} />
        )}
        {previewable && (
          <div className="editor-tools">
            <MarkdownModes
              value={mode}
              onChange={(m) => useMarkdownView.getState().setMode(modeKey, m)}
            />
          </div>
        )}
        {resource && (
          <div className="editor-tools">
            <ResourceModes
              kind={resource}
              value={resourceViewer ? 'view' : 'text'}
              onChange={(m) =>
                void switchResourceMode(
                  tabId,
                  active!,
                  resourceKey,
                  m,
                  !!docs.find((d) => d.path === active)?.dirty,
                  () => saveDocument(tabId, root, active!),
                )
              }
            />
          </div>
        )}
        {logFile && (
          <div className="editor-tools">
            <LogModes
              value={logViewer ? 'viewer' : 'text'}
              onChange={(m) => useLogView.getState().setFileMode(logKey, m)}
            />
          </div>
        )}
        {active && (
          <div className="editor-tools editor-split">
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('groups.splitRight')}
              data-tip={[t('groups.splitRight'), shortcutText('splitEditor', t)]
                .filter(Boolean)
                .join(' · ')}
              onClick={() => {
                useEditors.getState().activateIn(tabId, groupId, active);
                splitActive(tabId, 'row');
              }}
            >
              <SquareSplitHorizontal size={14} />
            </button>
          </div>
        )}
      </div>
      <div
        ref={body}
        className="editor-body"
        role="tabpanel"
        id={panelId}
        aria-labelledby={active ? tabDomId(tabId, groupId, active) : undefined}
        data-drop-surface={surfaceId}
      >
        {info?.tooLarge && (
          <p className="editor-banner" role="status">
            {t('editor.largeFile', { size: (info.size / 1_048_576).toFixed(1) })}
          </p>
        )}
        {info?.origin && <DecompiledBanner tabId={tabId} root={root} origin={info.origin} />}
        {active && !viewer && <DiskChangeNotice tabId={tabId} root={root} path={active} />}
        {resourceViewer && (
          <div className="editor-log-view">
            <Suspense fallback={null}>
              <ResourceView
                kind={resource!}
                tabId={tabId}
                root={root}
                path={active!}
                documentText={documentText}
              />
            </Suspense>
          </div>
        )}
        {efDocument && (
          <div className="editor-log-view">
            <Suspense fallback={null}>
              <EfDocument key={active} tabId={tabId} path={active!} />
            </Suspense>
          </div>
        )}
        {compareDocument && (
          <div className="editor-log-view">
            <CompareDocument
              key={active}
              tabId={tabId}
              root={root}
              groupId={groupId}
              path={active!}
              fontFamily={options.fontFamily}
              fontSize={options.fontSize}
              animations={options.animations}
            />
          </div>
        )}
        {wf3Document && (
          <div className="editor-log-view">
            <Suspense fallback={null}>
              <Wf3Document key={active} tabId={tabId} path={active!} />
            </Suspense>
          </div>
        )}
        {logViewer && (
          <div className="editor-log-view">
            <Suspense fallback={null}>
              <LogView
                key={active}
                tabId={tabId}
                source={{ kind: 'file', location: active, onDisk: onDisk(root, active) }}
                root={root}
                attached={tab.workspace?.attached ?? NO_FOLDERS}
              />
            </Suspense>
          </div>
        )}
        <div className={`editor-panes ${mode}${viewer ? ' hidden' : ''}`}>
          <div ref={host} className="editor-host" />
          {previewable && (
            <Suspense fallback={null}>
              <MarkdownPreview
                editor={PREVIEW_ACCESS}
                tabId={tabId}
                root={root}
                path={active}
                mode={mode}
                view={view}
              />
            </Suspense>
          )}
        </div>
        {active && !shown && !viewer && (
          <p className="editor-overlay faint" aria-live="polite">
            {t('editor.opening', { name: fileName(active) })}
          </p>
        )}
        {shown && 'error' in shown && !viewer && (
          <div className="editor-overlay" role="alert">
            <p className="strong">{t('editor.openFailed', { name: fileName(active!) })}</p>
            <p className="faint">{describeError(shown.error, t)}</p>
          </div>
        )}
        {dropTarget && (
          <div className={`editor-drop ${dropTarget}`} aria-hidden>
            {t(dropTarget === 'center' ? 'groups.dropHere' : 'groups.dropSplit')}
          </div>
        )}
      </div>
    </section>
  );
}

/** Segmented control of a log file: the log viewer or the text editor (keyboard: ←/→). */
function LogModes({
  value,
  onChange,
}: {
  value: LogFileMode;
  onChange: (mode: LogFileMode) => void;
}) {
  const t = useT();
  const options = useMemo(
    () =>
      [
        {
          value: 'viewer',
          icon: TableProperties,
          label: t('logs.viewer'),
          title: t('logs.viewerTip'),
        },
        { value: 'text', icon: FileText, label: t('logs.textMode'), title: t('logs.textModeTip') },
      ].map((o) => ({
        value: o.value as LogFileMode,
        title: o.title,
        label: (
          <>
            <o.icon size={13} aria-hidden />
            {o.label}
          </>
        ),
      })),
    [t],
  );
  return (
    <Segmented value={value} options={options} onChange={onChange} aria-label={t('logs.modes')} />
  );
}

/** Segmented control of the Markdown view modes, in the tab bar (keyboard: ←/→). */
function MarkdownModes({
  value,
  onChange,
}: {
  value: MarkdownMode;
  onChange: (mode: MarkdownMode) => void;
}) {
  const t = useT();
  const options = useMemo(
    () =>
      [
        {
          value: 'editor',
          icon: Code2,
          label: t('editor.markdown.editor'),
          title: t('editor.markdown.editorTip'),
        },
        {
          value: 'split',
          icon: Columns2,
          label: t('editor.markdown.split'),
          title: t('editor.markdown.splitTip'),
        },
        {
          value: 'preview',
          icon: BookOpen,
          label: t('editor.markdown.preview'),
          title: t('editor.markdown.previewTip'),
        },
      ].map((o) => ({
        value: o.value as MarkdownMode,
        title: o.title,
        label: (
          <>
            <o.icon size={13} aria-hidden />
            {o.label}
          </>
        ),
      })),
    [t],
  );
  return (
    <Segmented
      value={value}
      options={options}
      onChange={onChange}
      aria-label={t('editor.markdown.modes')}
    />
  );
}

const tabDomId = (tabId: string, groupId: string, path: string) =>
  `editor-tab-${tabId}-${groupId}-${path.replace(/[^\w-]/g, '_')}`;

interface TabsProps {
  tabId: string;
  root: string;
  groupId: string;
  panelId: string;
  paths: readonly string[];
  docs: readonly EditorDoc[];
  active: string | null;
  groupIndex: number;
  groupCount: number;
}

/** Tab strip of a group (one row, scrolls horizontally); tabs dragged with the pointer. */
function EditorTabs({
  tabId,
  root,
  groupId,
  panelId,
  paths,
  docs,
  active,
  groupIndex,
  groupCount,
}: TabsProps) {
  const t = useT();
  const light = useThemeKind() === 'light';
  const strip = useRef<HTMLDivElement>(null);
  const meta = useMemo(() => new Map(docs.map((d) => [d.path, d])), [docs]);
  // Notes: the icon of their language (detected while typing).
  const noteLanguages = useNoteLanguages((s) => s.ids);

  // Same file name twice (two `Program.cs`): the parent folder tells them apart, as VS Code.
  const hints = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of paths) counts.set(fileName(p), (counts.get(fileName(p)) ?? 0) + 1);
    return paths.map((p) =>
      (counts.get(fileName(p)) ?? 0) > 1 ? (displayPath(p).split('/').slice(-2, -1)[0] ?? '') : '',
    );
  }, [paths]);

  // Tab groups (TabGroups.tsx): the tabs of a group gathered behind its label. The order of the
  // store is kept; `index` of a tab slot is its place there.
  const isPinned = useCallback((p: string) => !!meta.get(p)?.pinned, [meta]);
  const slots = useTabSlots(tabId, root, paths, isPinned, active);
  const shown = useMemo(
    () => slots.flatMap((slot) => (slot.kind === 'tab' ? [slot.index] : [])),
    [slots],
  );

  // The active tab stays visible when it changes (opened from the explorer).
  useEffect(() => {
    if (!active) return;
    document.getElementById(tabDomId(tabId, groupId, active))?.scrollIntoView({ block: 'nearest' });
  }, [tabId, groupId, active]);

  // Tabs dropped on the strip: reordered, or moved from another group, at the marked place.
  const surfaceId = `editor-tabs:${tabId}:${groupId}`;
  const target = useDropTarget<number>(surfaceId);
  useDropSurface<number>(surfaceId, {
    accepts: (data: DragData) => data.kind === 'editor' && data.tabId === tabId,
    over: (x) => {
      const tabs = [...(strip.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
      const at = tabs.findIndex((el) => {
        const rect = el.getBoundingClientRect();
        return x < rect.left + rect.width / 2;
      });
      return at < 0 ? shown.length : at;
    },
    drop: (data, place) => {
      if (data.kind !== 'editor') return;
      // The place counts the tabs as shown: the one of the store before which it goes.
      const index = shown[place] ?? paths.length;
      // The index counts the dragged tab when it comes from this strip.
      const from = data.group === groupId ? paths.indexOf(data.path) : -1;
      const at = from >= 0 && from < index ? index - 1 : index;
      useEditors
        .getState()
        .moveToGroup(tabId, data.path, data.group, { group: groupId, index: at });
    },
  });

  return (
    <div
      ref={strip}
      className={`editor-tabs${target !== null ? ' drop' : ''}`}
      role="tablist"
      aria-label={t('editor.tabs')}
      data-drop-surface={surfaceId}
      data-autoscroll
    >
      {slots.map((slot) => {
        if (slot.kind === 'chip')
          return (
            <TabGroupChip
              key={`group:${slot.group.key}`}
              tabId={tabId}
              root={root}
              groupId={groupId}
              group={slot.group}
              count={slot.count}
              collapsed={slot.collapsed}
            />
          );
        const { path, index } = slot;
        const doc = meta.get(path);
        return (
          <EditorTabItem
            key={path}
            tabId={tabId}
            root={root}
            groupId={groupId}
            panelId={panelId}
            path={path}
            hint={hints[index]}
            icon={fileIconUrl(
              fileIconName(
                isEfDocument(path)
                  ? 'model.sql'
                  : isCompare(path)
                    ? compareIconName(path)
                    : isWf3Document(path)
                      ? 'workflow.xoml'
                      : isNote(path)
                        ? `note.${noteExtension(noteLanguages[`${tabId}\n${path}`] ?? '')}`
                        : fileName(path),
                false,
              ),
              light,
            )}
            active={path === active}
            preview={!!doc?.preview}
            dirty={!!doc?.dirty}
            pinned={!!doc?.pinned}
            origin={doc?.origin}
            dropBefore={target !== null && shown[target] === index}
            groupColor={slot.group?.color}
            groupName={slot.group?.name}
            groupIndex={groupIndex}
            groupCount={groupCount}
          />
        );
      })}
      {target !== null && target >= shown.length && <span className="editor-tab-marker" />}
    </div>
  );
}

/** Context menu of a document tab. */
/** Icon of a comparison's tab: the icon of the files compared (the right one, else the left). */
function compareIconName(path: string): string {
  const sides = parseCompare(path);
  const file = [sides?.right, sides?.left].find((p) => p && !p.includes(':'));
  return file ? fileName(file) : 'compare.txt';
}

/** Tooltip of a comparison's tab: both paths. */
function compareTip(path: string): string {
  const sides = parseCompare(path);
  return sides
    ? translate('compare.tabTip', { left: sideLabel(sides.left), right: sideLabel(sides.right) })
    : path;
}

/** Saves the sides of a comparison that have unsaved edits (edited in the comparison). */
async function saveCompared(tabId: string, root: string, path: string) {
  const sides = parseCompare(path);
  if (!sides) return;
  const docs = useEditors.getState().of(tabId).docs;
  for (const side of [sides.left, sides.right])
    if (docs.find((d) => d.path === side)?.dirty)
      await saveDocument(tabId, root, side).catch((error: unknown) => {
        notify.error(translate('editor.saveFailed', { name: fileName(side) }), error);
      });
}

function tabMenu(
  tabId: string,
  root: string,
  groupId: string,
  path: string,
  groupIndex: number,
  groupCount: number,
  tab: HTMLElement | null = null,
): MenuItem[] {
  const { of, pin, setPinned } = useEditors.getState();
  const state = of(tabId);
  const doc = state.docs.find((d) => d.path === path);
  const paths = state.groups.find((g) => g.id === groupId)?.paths ?? [];
  const others = othersOf(tabId, groupId, path);
  const copy = (text: string, done = translate('editor.copied')) =>
    void navigator.clipboard
      ?.writeText(text)
      .then(() => notify.flash(done))
      .catch(() => {});
  const split = (direction: SplitDirection) => () => {
    useEditors.getState().activateIn(tabId, groupId, path);
    splitActive(tabId, direction);
  };
  return [
    {
      label: translate('editor.close'),
      shortcut: 'closeTab',
      onClick: () => void closeGroupDocuments(tabId, groupId, [path]),
    },
    {
      label: translate('editor.closeOthers'),
      disabled: !others.length,
      onClick: () => void closeGroupDocuments(tabId, groupId, others),
    },
    {
      label: translate('editor.closeAll'),
      onClick: () => void closeGroupDocuments(tabId, groupId, paths),
    },
    '-',
    {
      label: translate(doc?.pinned ? 'groups.unpin' : 'groups.pin'),
      shortcut: 'pinTab',
      onClick: () => setPinned(tabId, path, !doc?.pinned),
    },
    doc?.preview && { label: translate('editor.keepOpen'), onClick: () => pin(tabId, path) },
    tabGroupMenu(tabId, root, groupId, path, !!doc?.pinned, tab),
    '-',
    { label: translate('groups.splitRight'), shortcut: 'splitEditor', onClick: split('row') },
    { label: translate('groups.splitDown'), onClick: split('column') },
    // Move: to the group on one side (a new one there), or the next / previous group.
    {
      label: translate('groups.move.menu'),
      children: [
        ...MOVE_DIRECTIONS.map(({ direction, Icon, label }) => ({
          label: translate(label),
          icon: <Icon size={14} />,
          disabled: !directionTarget(state, groupId, direction),
          onClick: () => moveTabTo(tabId, groupId, path, direction),
        })),
        '-',
        {
          label: translate('groups.move.next'),
          shortcut: 'moveEditorToNextGroup',
          disabled: groupIndex === groupCount - 1 && paths.length === 1,
          onClick: () => moveTab(tabId, groupId, path, 1),
        },
        {
          label: translate('groups.move.previous'),
          shortcut: 'moveEditorToPreviousGroup',
          disabled: groupIndex === 0 && paths.length === 1,
          onClick: () => moveTab(tabId, groupId, path, -1),
        },
      ],
    },
    '-',
    // Compare with another document, or a comparison's own items (swap, open both).
    ...(isCompare(path)
      ? compareTabItems(tabId, groupId, path)
      : compareMenuItems(tabId, root, path)),
    '-',
    // A note has no file: its own items (Save as, language, delete).
    ...(isCompare(path)
      ? []
      : isNote(path)
        ? noteMenuItems(tabId, root, path)
        : [
            {
              label: translate('editor.history.menu'),
              onClick: () => useLocalHistory.getState().show({ tabId, root, path }),
            },
            copyMenu(root, path, copy),
            // History, blame, comparison with HEAD (in a repository, integration on).
            ...gitTabMenu(tabId, path),
          ]),
  ];
}

/** "Copy" submenu of a file's tab: its name, its folder, its full and relative paths. */
function copyMenu(
  root: string,
  path: string,
  copy: (text: string, done?: string) => void,
): MenuItem {
  const full = absolutePath(root, path);
  const { name, folder } = pathParts(full);
  return {
    label: translate('editor.copy.menu'),
    children: [
      {
        label: translate('editor.copy.name'),
        tip: name,
        onClick: () => copy(name, translate('editor.copy.nameCopied')),
      },
      { label: translate('editor.copy.folder'), tip: folder, onClick: () => copy(folder) },
      { label: translate('editor.copy.full'), tip: full, onClick: () => copy(full) },
      {
        label: translate('editor.copy.relative'),
        tip: relativePath(path),
        onClick: () => copy(relativePath(path)),
      },
    ],
  };
}

interface ItemProps {
  tabId: string;
  root: string;
  groupId: string;
  panelId: string;
  path: string;
  hint: string;
  icon: string;
  active: boolean;
  preview: boolean;
  dirty: boolean;
  pinned: boolean;
  /** A document of an assembly (issue #78): its badge. */
  origin?: OriginKind;
  dropBefore: boolean;
  groupIndex: number;
  groupCount: number;
  /** Its tab group (TabGroups.tsx): colour and name. */
  groupColor?: TabGroupColor;
  groupName?: string;
}

// React tip: `memo` with primitive props only: typing in the editor re-renders no tab, and
// opening a file re-renders only the tabs whose state changed.
const EditorTabItem = memo(function EditorTabItem(props: ItemProps) {
  const { tabId, root, groupId, path, active, preview, dirty, pinned } = props;
  const t = useT();
  // A note's number ("Note 3"); `undefined` for the other documents.
  const note = useNotes((s) => (isNote(path) ? s.meta[noteId(path) ?? ''] : undefined));
  const name = isEfDocument(path)
    ? efDocumentTitle(path)
    : isCompare(path)
      ? compareTitle(path)
      : isWf3Document(path)
        ? wf3DocumentTitle(path)
        : isNote(path)
          ? noteTitle(note)
          : fileName(path);
  const close = () => void closeGroupDocuments(tabId, groupId, [path]);
  const menu = (tab: HTMLElement | null) =>
    tabMenu(tabId, root, groupId, path, props.groupIndex, props.groupCount, tab);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const tabs = [
      ...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
    ];
    const index = tabs.indexOf(e.currentTarget);
    const go = (i: number) => {
      const next = tabs[(i + tabs.length) % tabs.length];
      next?.focus();
      next?.click();
    };
    if (e.key === 'ArrowRight') go(index + 1);
    else if (e.key === 'ArrowLeft') go(index - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(tabs.length - 1);
    else if (e.key === 'Delete') close();
    else if (isMenuKey(e)) openMenuFrom(e.currentTarget, menu(e.currentTarget));
    else return;
    e.preventDefault();
  };
  const onAuxClick = (e: MouseEvent) => {
    // Middle click closes, as in browsers and IDEs.
    if (e.button === 1) {
      e.preventDefault();
      close();
    }
  };
  const badge = props.origin && t(`decompiled.badge.${props.origin}`);
  const label = [
    name,
    badge,
    props.groupColor &&
      t('groups.tabs.inGroup', { name: props.groupName || t('groups.tabs.unnamed') }),
    pinned && t('groups.pinned'),
    dirty && t('editor.modified'),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      id={tabDomId(tabId, groupId, path)}
      role="tab"
      aria-selected={active}
      aria-controls={props.panelId}
      tabIndex={active ? 0 : -1}
      className={`editor-tab${active ? ' active' : ''}${preview ? ' preview' : ''}${dirty ? ' dirty' : ''}${pinned ? ' pinned' : ''}${props.dropBefore ? ' drop-before' : ''}${props.groupColor ? ' grouped' : ''}`}
      style={
        props.groupColor
          ? ({ '--group': `var(--tg-${props.groupColor})` } as CSSProperties)
          : undefined
      }
      // In an attached folder, its label instead of its id (`contoso-ui/src/main.ts`).
      title={
        isEfDocument(path)
          ? efDocumentTitle(path)
          : isCompare(path)
            ? compareTip(path)
            : isWf3Document(path)
              ? wf3DocumentTitle(path)
              : isNote(path)
                ? t('notes.tabTip', { title: name })
                : displayPath(path)
      }
      // The name, and its state for screen readers (the dot and the italics are visual only).
      aria-label={label}
      data-tip={preview ? t('editor.preview') : undefined}
      onClick={() => useEditors.getState().activateIn(tabId, groupId, path)}
      onDoubleClick={() => useEditors.getState().pin(tabId, path)}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      onAuxClick={onAuxClick}
      onContextMenu={(e) => openMenu(e, menu(e.currentTarget))}
      onKeyDown={onKeyDown}
      // Pointer drag (never HTML5 drag and drop): to another place or another group (#71).
      onPointerDown={(e) =>
        beginDrag(
          e,
          { kind: 'editor', tabId, group: groupId, path },
          {
            label: name,
            icon: <img src={props.icon} alt="" width={16} height={16} draggable={false} />,
          },
        )
      }
    >
      <img
        className="editor-tab-icon"
        src={props.icon}
        alt=""
        width={16}
        height={16}
        draggable={false}
      />
      <span className="editor-tab-name ellipsis">{name}</span>
      {props.hint && <span className="editor-tab-hint ellipsis">{props.hint}</span>}
      {badge && (
        <span className="editor-tab-badge" data-tip={t('decompiled.badgeTip')} aria-hidden>
          {badge}
        </span>
      )}
      {pinned ? (
        // A pinned tab shows its pin; a click unpins it (closing: menu, middle click, Delete).
        <button
          type="button"
          className="editor-tab-close editor-tab-pin"
          tabIndex={-1}
          aria-label={`${t('groups.unpin')} ${name}`}
          data-tip={t('groups.unpin')}
          onClick={(e) => {
            e.stopPropagation();
            useEditors.getState().setPinned(tabId, path, false);
          }}
        >
          {dirty ? (
            <Circle size={9} className="editor-tab-dot" fill="currentColor" aria-hidden />
          ) : (
            <Pin size={12} aria-hidden />
          )}
        </button>
      ) : (
        <button
          type="button"
          className="editor-tab-close"
          tabIndex={-1}
          aria-label={`${t('editor.close')} ${name}${dirty ? ` (${t('editor.modified')})` : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            close();
          }}
        >
          {dirty && <Circle size={9} className="editor-tab-dot" fill="currentColor" aria-hidden />}
          <X size={13} className="editor-tab-x" aria-hidden />
        </button>
      )}
    </div>
  );
});
