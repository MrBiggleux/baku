// Diagram window (issue #54): project dependencies, class diagrams and usages, as a drawing
// (DiagramView: pan, zoom, minimap, keyboard) or as a list (DiagramList), with the details of
// the selection, filters, expansions and exports (SVG, PNG, Mermaid in Markdown, PlantUML).
// Loaded on the first opening (DiagramHost.tsx); the layout runs in a worker, the language
// servers are asked through the editor chunk (loaded here if no editor was shown yet).
import '../../styles/diagrams.css';
import { Download, Network, RefreshCw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import { openMenuBelow } from '../../lib/contextMenu';
import { closure, clusterGraph, mergeGraphs } from '../../lib/diagrams/graph';
import { layoutInput, type LayoutResult } from '../../lib/diagrams/layout';
import { layoutInWorker, stopLayoutWorker } from '../../lib/diagrams/layoutClient';
import {
  toMarkdown,
  toMermaid,
  toPlantUml,
  toSvg,
  type SvgPalette,
} from '../../lib/diagrams/export';
import { buildClassGraph } from '../../lib/diagrams/classes';
import { Cancelled, portFactory, type LspPort } from '../../lib/diagrams/lspPort';
import { loadEditorMessages } from '../../editor/nls';
import type { DiagramGraph, Place } from '../../lib/diagrams/model';
import { solutionFolders } from '../../lib/diagrams/projects';
import { loadClasses, loadProjects, projectResolver } from '../../lib/diagrams/sources';
import { buildUsageGraph, expandUsages, type UsageState } from '../../lib/diagrams/usages';
import { copyText } from '../../lib/fileActions';
import { openLocation } from '../../lib/navigation';
import { workspaceSymbols } from '../../lib/symbols';
import { describeError } from '../../i18n/errors';
import type { SymbolEntry } from '../../lib/quickOpen';
import { useDiagrams, type DiagramRequest } from '../../store/diagrams';
import { useLsp } from '../../store/lsp';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Combobox, Select } from '../Select';
import { Empty, Segmented, Spinner, Switch } from '../ui';
import { DiagramDetails } from './DiagramDetails';
import { DiagramList } from './DiagramList';
import { DiagramView } from './DiagramView';

/** Above this many nodes, the biggest groups are folded (they unfold on demand). */
const MAX_NODES = 220;
/** Waiting for a language server that loads its projects. */
const SERVER_WAIT_MS = 120_000;

type Highlight = 'none' | 'dependencies' | 'dependents';
type Status = 'reading' | 'server' | 'layout' | 'ready' | 'empty' | 'error' | 'no-server';

/**
 * The language servers of a tab, through the editor's bridge: its chunk is loaded as the editor
 * area loads it (Monaco's texts in the UI language first) when no editor was shown yet.
 */
async function portOf(tabId: string, root: string): Promise<LspPort> {
  if (!portFactory()) {
    await loadEditorMessages(useSettings.getState().language);
    await import('../editor/EditorArea');
  }
  const factory = portFactory();
  if (!factory) throw new Error('editor bridge');
  return factory(tabId, root);
}

/** Waits until the server of `key` has loaded its projects (Roslyn), or a while. */
function serverReady(tabId: string, key: string, signal: AbortSignal) {
  const ready = () => {
    const state = useLsp.getState().tabs[tabId]?.[key]?.state;
    return !state || state === 'ready' || state === 'failed' || state === 'stopped';
  };
  if (ready()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, SERVER_WAIT_MS);
    const stop = useLsp.subscribe(() => ready() && done());
    signal.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(timer);
      stop();
      resolve();
    }
  });
}

function palette(): SvgPalette {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string) => style.getPropertyValue(name).trim();
  return {
    background: v('--editor-bg') || v('--bg'),
    node: v('--bg-elev'),
    border: v('--border-strong'),
    text: v('--text'),
    muted: v('--text-muted'),
    accent: v('--accent'),
    edge: v('--text-muted'),
    danger: v('--error'),
    group: v('--bg'),
    fontFamily: v('--font-ui') || 'sans-serif',
    codeFamily: v('--font-code') || 'monospace',
  };
}

/** The SVG rasterised at twice its size, as base64 PNG. */
async function pngOf(svg: string, width: number, height: number): Promise<string> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(2, 16000 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.scale(scale, scale);
  context.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png').split(',')[1];
}

const fileSafe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'diagram';

function windowTitle(t: Translate, request: DiagramRequest) {
  return t(`diagrams.title.${request.kind}`);
}

export default function DiagramWindow() {
  const t = useT();
  const request = useDiagrams((s) => s.request);
  const seq = useDiagrams((s) => s.seq);
  // Closed: the worker goes (started again on the next opening).
  useEffect(() => {
    if (!request) stopLayoutWorker();
  }, [request]);
  return (
    <Modal
      open={!!request}
      onClose={() => useDiagrams.getState().close()}
      title={request ? windowTitle(t, request) : ''}
      icon={<Network size={16} />}
      width={1180}
      resizable="diagram"
      className="diagram-window"
    >
      {request && <DiagramBody key={seq} request={request} />}
    </Modal>
  );
}

function DiagramBody({ request }: { request: DiagramRequest }) {
  const t = useT();
  const tab = useWorkspace((s) => s.tabs.find((x) => x.id === request.tabId));
  const workspace = tab?.workspace ?? null;
  const [status, setStatus] = useState<Status>('reading');
  const [error, setError] = useState<unknown>(null);
  const [graph, setGraph] = useState<DiagramGraph | null>(null);
  const [layout, setLayout] = useState<{ graph: DiagramGraph; result: LayoutResult } | null>(null);
  const [mode, setMode] = useState<'graph' | 'list'>('graph');
  const [selectedNode, setSelectedNode] = useState<string | null>(
    request.kind === 'projects' ? (request.project ?? null) : null,
  );
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [packages, setPackages] = useState(false);
  const [folders, setFolders] = useState(true);
  const [folder, setFolder] = useState('');
  const [highlight, setHighlight] = useState<Highlight>(
    request.kind === 'projects' && request.project ? 'dependencies' : 'none',
  );
  const [showMembers, setShowMembers] = useState(true);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [typeQuery, setTypeQuery] = useState('');
  const [typeSuggestions, setTypeSuggestions] = useState<SymbolEntry[]>([]);
  const [reload, setReload] = useState(0);
  const usages = useRef<UsageState | null>(null);
  const port = useRef<LspPort | null>(null);
  const work = useRef<AbortController | null>(null);

  const root = workspace?.root ?? '';
  // React tip: options that read the data again set the status in their event, not in the
  // effect that follows (no second render from the effect).
  const reading =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setStatus('reading');
      setError(null);
      set(value);
    };
  const projectOf = useMemo(
    () => (workspace ? projectResolver(workspace) : () => null),
    [workspace],
  );

  // Reading the data (again when the options of the project graph change).
  useEffect(() => {
    if (!workspace) return;
    const controller = new AbortController();
    work.current?.abort();
    work.current = controller;
    const { signal } = controller;
    (async () => {
      let built: DiagramGraph | null;
      if (request.kind === 'projects')
        built = await loadProjects(request.tabId, workspace, {
          packages,
          folders,
          folder: folder || null,
        });
      else {
        port.current ??= await portOf(request.tabId, root);
        const lsp = port.current;
        const path = request.kind === 'classes' ? request.scope.path : request.path;
        const server = await lsp.serverOf(path);
        if (signal.aborted) return;
        if (!server) {
          // A folder or a namespace may have no file of its own open: its files are asked.
          if (
            request.kind === 'usages' ||
            request.scope.kind === 'file' ||
            request.scope.kind === 'type'
          ) {
            setStatus('no-server');
            return;
          }
        } else {
          setStatus('server');
          await serverReady(request.tabId, server, signal);
          setStatus('reading');
        }
        if (request.kind === 'classes')
          built = await loadClasses(lsp, root, workspace, request.scope, signal);
        else {
          const state = await buildUsageGraph(lsp, request.path, request.at, projectOf, signal);
          usages.current = state;
          built = state?.graph ?? null;
        }
      }
      if (signal.aborted) return;
      setGraph(built);
      setStatus(built?.nodes.length ? 'layout' : 'empty');
    })().catch((e) => {
      if (signal.aborted || e instanceof Cancelled) return;
      setError(e);
      setStatus('error');
    });
    return () => controller.abort();
    // `reload`: the refresh button.
  }, [request, workspace, root, packages, folders, folder, projectOf, reload]);

  useEffect(() => {
    return () => work.current?.abort();
  }, []);

  // Big graphs: the biggest groups folded.
  const shown = useMemo(
    () => (graph ? clusterGraph(graph, MAX_NODES, openGroups) : null),
    [graph, openGroups],
  );

  // Layout in the worker, again when the graph or the members shown change.
  useEffect(() => {
    if (!shown?.nodes.length) return;
    const controller = new AbortController();
    layoutInWorker(layoutInput(shown, showMembers), controller.signal).then(
      (result) => {
        setLayout({ graph: shown, result });
        setStatus('ready');
      },
      (e) => {
        if (!controller.signal.aborted && String(e).indexOf('aborted') < 0) {
          setError(e);
          setStatus('error');
        }
      },
    );
    return () => controller.abort();
  }, [shown, showMembers]);

  const highlighted = useMemo(() => {
    if (!layout || !selectedNode || highlight === 'none') return null;
    return closure(layout.graph.edges, selectedNode, highlight);
  }, [layout, selectedNode, highlight]);

  const onOpen = useCallback(
    (place: Place) => {
      useDiagrams.getState().close();
      openLocation(request.tabId, place.path, place.line, place.column);
    },
    [request.tabId],
  );
  const onSelectNode = useCallback((id: string | null) => {
    setSelectedNode(id);
    setSelectedEdge(null);
  }, []);
  const onSelectEdge = useCallback((id: string) => {
    setSelectedEdge(id);
    setSelectedNode(null);
  }, []);
  const onUnfold = useCallback((group: string) => setOpenGroups((s) => new Set([...s, group])), []);
  const onExpand = useCallback(
    (id: string, direction: 'incoming' | 'outgoing') => {
      const state = usages.current;
      const lsp = port.current;
      if (!state || !lsp) return;
      const controller = new AbortController();
      work.current = controller;
      setBusy(true);
      expandUsages(lsp, state, id, direction, projectOf, controller.signal)
        .then((next) => {
          if (controller.signal.aborted) return;
          usages.current = next;
          setGraph(next.graph);
        })
        .catch((e) => {
          if (!(e instanceof Cancelled)) notify.error(t('diagrams.failed'), e);
        })
        .finally(() => setBusy(false));
    },
    [projectOf, t],
  );

  // "Add a type" of a class diagram: workspace symbols, then the type with its hierarchy.
  useEffect(() => {
    if (request.kind !== 'classes' || typeQuery.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      workspaceSymbols(request.tabId, typeQuery.trim(), controller.signal).then(
        (found) =>
          setTypeSuggestions(found.filter((s) => [5, 10, 11, 23].includes(s.kind)).slice(0, 30)),
        () => {},
      );
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [typeQuery, request]);
  const addType = (label: string) => {
    const symbol = typeSuggestions.find((s) => `${s.name} — ${s.container ?? s.path}` === label);
    const lsp = port.current;
    if (!symbol || !lsp || !graph) return;
    setTypeQuery('');
    setBusy(true);
    buildClassGraph(
      lsp,
      {
        kind: 'types',
        title: graph.title,
        types: [{ path: symbol.path, at: { line: symbol.line - 1, character: symbol.column - 1 } }],
      },
      { hierarchy: true },
    )
      .then((extra) => {
        setGraph((g) => (g ? mergeGraphs(g, extra) : extra));
        const added = extra.nodes.find((n) => n.root);
        if (added) setSelectedNode(added.id);
      })
      .catch((e) => notify.error(t('diagrams.failed'), e))
      .finally(() => setBusy(false));
  };

  const exportAs = async (
    format: 'svg' | 'png' | 'mermaid' | 'plantuml' | 'copy-mermaid' | 'copy-plantuml',
  ) => {
    if (!layout || !graph) return;
    const name = fileSafe(graph.title);
    try {
      switch (format) {
        case 'svg':
          await backend.saveText(`${name}.svg`, toSvg(layout.graph, layout.result, palette()));
          break;
        case 'png': {
          const svg = toSvg(layout.graph, layout.result, palette());
          await backend.saveBase64(
            `${name}.png`,
            await pngOf(svg, layout.result.width, layout.result.height),
          );
          break;
        }
        case 'mermaid':
          await backend.saveText(`${name}.md`, toMarkdown(graph));
          break;
        case 'plantuml':
          await backend.saveText(`${name}.puml`, toPlantUml(graph));
          break;
        case 'copy-mermaid':
          copyText(toMermaid(graph), t('diagrams.export.copied'));
          break;
        case 'copy-plantuml':
          copyText(toPlantUml(graph), t('diagrams.export.copied'));
          break;
      }
    } catch (e) {
      notify.error(t('diagrams.export.failed'), e);
    }
  };
  const exportMenu = (element: HTMLElement, keyboard: boolean) =>
    openMenuBelow(
      element,
      [
        { label: t('diagrams.export.svg'), onClick: () => void exportAs('svg') },
        { label: t('diagrams.export.png'), onClick: () => void exportAs('png') },
        '-',
        { label: t('diagrams.export.mermaid'), onClick: () => void exportAs('mermaid') },
        { label: t('diagrams.export.copyMermaid'), onClick: () => void exportAs('copy-mermaid') },
        '-',
        { label: t('diagrams.export.plantuml'), onClick: () => void exportAs('plantuml') },
        { label: t('diagrams.export.copyPlantUml'), onClick: () => void exportAs('copy-plantuml') },
      ],
      keyboard,
    );

  const folderOptions = useMemo(
    () => [
      { value: '', label: t('diagrams.options.allFolders') },
      ...(workspace ? solutionFolders(workspace.solution.nodes) : []).map((f) => ({
        value: f,
        label: f,
      })),
    ],
    [workspace, t],
  );

  if (!workspace) return <Empty title={t('diagrams.noWorkspace')} />;
  const current = layout?.graph ?? null;
  const cycles = graph?.cycles ?? [];
  const labels = new Map(graph?.nodes.map((n) => [n.id, n.label]));

  return (
    <div className="diagram-body">
      <div className="diagram-toolbar" role="toolbar" aria-label={t('diagrams.toolbar')}>
        <Segmented
          value={mode}
          onChange={setMode}
          aria-label={t('diagrams.view.label')}
          options={[
            { value: 'graph', label: t('diagrams.view.graph') },
            { value: 'list', label: t('diagrams.view.list') },
          ]}
        />
        {request.kind === 'projects' && (
          <>
            <label className="diagram-option">
              <Switch
                on={packages}
                onChange={reading(setPackages)}
                label={t('diagrams.options.packages')}
              />
              {t('diagrams.options.packages')}
            </label>
            {workspace.attached.length > 0 && (
              <label className="diagram-option">
                <Switch
                  on={folders}
                  onChange={reading(setFolders)}
                  label={t('diagrams.options.folders')}
                />
                {t('diagrams.options.folders')}
              </label>
            )}
            {folderOptions.length > 1 && (
              <Select
                value={folder}
                options={folderOptions}
                onChange={reading(setFolder)}
                aria-label={t('diagrams.options.folder')}
                className="diagram-folder"
              />
            )}
            <Segmented
              value={highlight}
              onChange={setHighlight}
              aria-label={t('diagrams.options.highlight')}
              options={[
                { value: 'none', label: t('diagrams.options.none') },
                { value: 'dependencies', label: t('diagrams.options.dependencies') },
                { value: 'dependents', label: t('diagrams.options.dependents') },
              ]}
            />
          </>
        )}
        {request.kind === 'classes' && (
          <>
            <label className="diagram-option">
              <Switch
                on={showMembers}
                onChange={setShowMembers}
                label={t('diagrams.options.members')}
              />
              {t('diagrams.options.members')}
            </label>
            <Combobox
              value={typeQuery}
              onChange={setTypeQuery}
              suggestions={(typeQuery.trim().length < 2 ? [] : typeSuggestions).map(
                (s) => `${s.name} — ${s.container ?? s.path}`,
              )}
              onPick={addType}
              placeholder={t('diagrams.addType')}
              aria-label={t('diagrams.addType')}
              style={{ width: 240 }}
            />
          </>
        )}
        <span className="diagram-spacer" />
        {(busy || status === 'reading' || status === 'layout' || status === 'server') && (
          <Spinner />
        )}
        <button
          className="icon-btn"
          onClick={() => reading(setReload)(reload + 1)}
          data-tip={t('diagrams.refresh')}
          aria-label={t('diagrams.refresh')}
        >
          <RefreshCw size={14} />
        </button>
        <button
          className="btn"
          disabled={!layout}
          onClick={(e) => exportMenu(e.currentTarget, e.detail === 0)}
        >
          <Download size={14} aria-hidden /> {t('diagrams.export.button')}
        </button>
      </div>
      {cycles.length > 0 && (
        <div className="diagram-banner cyclic" role="status">
          <TriangleAlert size={14} aria-hidden />
          <span>{t('diagrams.cycles', { count: cycles.length })}</span>
          {cycles.slice(0, 3).map((cycle, i) => (
            <button key={i} className="dg-link" onClick={() => onSelectNode(cycle[0])}>
              {[...cycle, cycle[0]].map((id) => labels.get(id) ?? id).join(' → ')}
            </button>
          ))}
        </div>
      )}
      {graph?.partial && (
        <div className="diagram-banner" role="status">
          <TriangleAlert size={14} aria-hidden /> {t('diagrams.partial')}
        </div>
      )}
      <div className="diagram-main">
        <div className="diagram-stage">
          {status === 'error' ? (
            <Empty title={t('diagrams.failed')}>{describeError(error, t)}</Empty>
          ) : status === 'no-server' ? (
            <Empty title={t('diagrams.noServer')} />
          ) : status === 'empty' ? (
            <Empty title={t(`diagrams.empty.${request.kind}`)} />
          ) : !current || !layout ? (
            <div className="diagram-wait">
              <Spinner size={18} />
              <span>
                {t(
                  status === 'server'
                    ? 'diagrams.waitingServer'
                    : status === 'layout'
                      ? 'diagrams.layingOut'
                      : 'diagrams.reading',
                )}
              </span>
            </div>
          ) : mode === 'graph' ? (
            <DiagramView
              graph={current}
              layout={layout.result}
              showMembers={showMembers}
              selectedNode={selectedNode}
              selectedEdge={selectedEdge}
              highlight={highlighted}
              onSelectNode={onSelectNode}
              onSelectEdge={onSelectEdge}
              onOpen={onOpen}
              onExpand={onExpand}
              onUnfold={onUnfold}
            />
          ) : (
            <DiagramList
              graph={current}
              selectedNode={selectedNode}
              onSelectNode={onSelectNode}
              onOpen={onOpen}
            />
          )}
        </div>
        {current && (
          <DiagramDetails
            graph={current}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            onSelectNode={onSelectNode}
            onOpen={onOpen}
            onExpand={onExpand}
          />
        )}
      </div>
      {current && (
        <div className="diagram-status">
          {current.title} ·{' '}
          {t('diagrams.counts', { nodes: current.nodes.length, edges: current.edges.length })}
        </div>
      )}
    </div>
  );
}
