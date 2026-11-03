// From Makeneko 08ae795 `src/components/diagram/DiagramView.tsx` (pan by dragging the
// background, wheel to scroll and Ctrl/⌘ + wheel to zoom around the pointer, zoom buttons, fit,
// first view centred); differences: drawing of a laid-out graph (nodes, group frames, edges with
// UML ends) instead of a project's steps, only what is in view is drawn (big graphs), minimap,
// keyboard navigation between the nodes (arrows to the nearest node in that direction, Enter to
// open the code, I / O to expand a usage), clickable edges, faded nodes outside the highlight.
import { Map as MapIcon, Maximize, Minus, Plus } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useT } from '../../i18n';
import type { LayoutResult, NodeBox } from '../../lib/diagrams/layout';
import { memberText, showsDetail } from '../../lib/diagrams/layout';
import type {
  DiagramEdge,
  DiagramGraph,
  DiagramNode,
  Member,
  Place,
} from '../../lib/diagrams/model';
import { DiagramNodeIcon } from './icons';

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2.5;
/** Margin around the viewport in which nodes are still drawn (canvas pixels). */
const OVERSCAN = 300;

export interface DiagramViewProps {
  graph: DiagramGraph;
  layout: LayoutResult;
  showMembers: boolean;
  selectedNode: string | null;
  selectedEdge: string | null;
  /** Nodes kept bright (dependencies of the selection…); `null`: all. */
  highlight: ReadonlySet<string> | null;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string) => void;
  onOpen: (place: Place) => void;
  onExpand: (id: string, direction: 'incoming' | 'outgoing') => void;
  onUnfold: (group: string) => void;
  /**
   * Nodes can be moved (Entity Framework diagrams, ADR 0018): by dragging, or Alt + arrows on
   * the focused node; `done` at the end of a drag (the time to save the positions).
   */
  onMoveNode?: (id: string, x: number, y: number, done: boolean) => void;
}

/** Alt + arrow: a step of a node moved with the keyboard (canvas pixels). */
const MOVE_STEP = 16;

interface View {
  x: number;
  y: number;
  zoom: number;
}

const VISIBILITY: Record<string, string> = {
  public: '+',
  protected: '#',
  internal: '~',
  private: '-',
};

export function DiagramView(props: DiagramViewProps) {
  const { graph, layout, selectedNode, selectedEdge, highlight } = props;
  const t = useT();
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [minimap, setMinimap] = useState(true);
  const [focused, setFocused] = useState<string | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const drag = useRef<{
    id: string;
    x: number;
    y: number;
    bx: number;
    by: number;
    moved: boolean;
  } | null>(null);
  // React tip: the latest props in a ref, for the listeners registered once.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const nodes = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const edges = useMemo(() => new Map(graph.edges.map((e) => [e.id, e])), [graph]);
  const boxes = useMemo(() => new Map(layout.nodes.map((b) => [b.id, b])), [layout]);
  const groupLabels = useMemo(() => new Map(graph.groups.map((g) => [g.id, g])), [graph]);

  // Size of the viewport (culling, fit, minimap).
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const zoom = Math.min(
      1,
      Math.max(MIN_ZOOM, Math.min(el.clientWidth / layout.width, el.clientHeight / layout.height)),
    );
    setView({
      zoom,
      x: (el.clientWidth - layout.width * zoom) / 2,
      y: Math.max(0, (el.clientHeight - layout.height * zoom) / 2),
    });
  }, [layout.width, layout.height]);

  // A new graph (another diagram, not an expansion): fitted in the view.
  const fittedFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (fittedFor.current === graph.title + graph.kind) return;
    fittedFor.current = graph.title + graph.kind;
    fit();
  }, [graph.title, graph.kind, fit]);

  // Non-passive wheel (to prevent the page zoom).
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        setView((v) => {
          const zoom = Math.min(
            MAX_ZOOM,
            Math.max(MIN_ZOOM, v.zoom * Math.exp(-e.deltaY * 0.0015)),
          );
          return {
            zoom,
            x: px - ((px - v.x) * zoom) / v.zoom,
            y: py - ((py - v.y) * zoom) / v.zoom,
          };
        });
      } else
        setView((v) => ({
          ...v,
          x: v.x - (e.shiftKey ? e.deltaY : e.deltaX),
          y: v.y - (e.shiftKey ? 0 : e.deltaY),
        }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const px = size.w / 2;
    const py = size.h / 2;
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
      return { zoom, x: px - ((px - v.x) * zoom) / v.zoom, y: py - ((py - v.y) * zoom) / v.zoom };
    });
  };

  /** Brings a node into view (keyboard focus, selection from the list or the details). */
  const reveal = useCallback(
    (id: string) => {
      const box = boxes.get(id);
      if (!box) return;
      setView((v) => {
        const left = box.x * v.zoom + v.x;
        const top = box.y * v.zoom + v.y;
        const right = left + box.w * v.zoom;
        const bottom = top + box.h * v.zoom;
        if (left >= 0 && top >= 0 && right <= size.w && bottom <= size.h) return v;
        return {
          ...v,
          x: size.w / 2 - (box.x + box.w / 2) * v.zoom,
          y: size.h / 2 - (box.y + box.h / 2) * v.zoom,
        };
      });
    },
    [boxes, size.w, size.h],
  );
  // After the paint: the node selected in the list or the details comes into view.
  useEffect(() => {
    if (!selectedNode) return;
    const frame = requestAnimationFrame(() => reveal(selectedNode));
    return () => cancelAnimationFrame(frame);
  }, [selectedNode, reveal]);

  // What is in view (with a margin): only that is drawn.
  const visible = useMemo(() => {
    const x0 = -view.x / view.zoom - OVERSCAN;
    const y0 = -view.y / view.zoom - OVERSCAN;
    const x1 = x0 + size.w / view.zoom + 2 * OVERSCAN;
    const y1 = y0 + size.h / view.zoom + 2 * OVERSCAN;
    const inView = (b: { x: number; y: number; w: number; h: number }) =>
      b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
    return {
      nodes: layout.nodes.filter(inView),
      groups: layout.groups.filter(inView),
      edges: layout.edges.filter((e) => {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [x, y] of e.points) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
        return inView({ x: minX, y: minY, w: maxX - minX, h: maxY - minY });
      }),
    };
  }, [layout, view, size]);

  // Keyboard: the node in a direction (the nearest whose centre lies in that half-plane).
  const nearest = (from: NodeBox, dx: number, dy: number) => {
    const cx = from.x + from.w / 2;
    const cy = from.y + from.h / 2;
    let best: NodeBox | null = null;
    let score = Infinity;
    for (const b of layout.nodes) {
      if (b.id === from.id) continue;
      const ox = b.x + b.w / 2 - cx;
      const oy = b.y + b.h / 2 - cy;
      const along = ox * dx + oy * dy;
      if (along <= 0) continue;
      const across = Math.abs(ox * dy - oy * dx);
      const s = along + across * 2;
      if (s < score) {
        score = s;
        best = b;
      }
    }
    return best;
  };

  const focusNode = (id: string) => {
    setFocused(id);
    reveal(id);
    requestAnimationFrame(() =>
      viewport.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.focus(),
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = focused ?? selectedNode;
    const move: Record<string, [number, number]> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowDown: [0, 1],
      ArrowUp: [0, -1],
    };
    const direction = move[e.key];
    if (direction && e.altKey && current && props.onMoveNode) {
      e.preventDefault();
      const box = boxes.get(current);
      if (box)
        props.onMoveNode(
          current,
          Math.max(0, box.x + direction[0] * MOVE_STEP),
          Math.max(0, box.y + direction[1] * MOVE_STEP),
          true,
        );
      return;
    }
    if (direction && e.shiftKey) {
      e.preventDefault();
      setView((v) => ({ ...v, x: v.x - direction[0] * 60, y: v.y - direction[1] * 60 }));
      return;
    }
    if (direction) {
      e.preventDefault();
      const from = current ? boxes.get(current) : undefined;
      const target = from ? nearest(from, ...direction) : layout.nodes[0];
      if (target) focusNode(target.id);
      return;
    }
    if (e.key === '+' || e.key === '=') zoomBy(1.2);
    else if (e.key === '-') zoomBy(1 / 1.2);
    else if (e.key === '0') fit();
    else if (!current) return;
    else if (e.key === 'Enter') {
      const node = nodes.get(current);
      if (node?.folded) props.onUnfold(node.folded.group);
      else if (node?.place) props.onOpen(node.place);
    } else if (e.key === ' ') props.onSelectNode(current);
    else if (e.key.toLowerCase() === 'i' && nodes.get(current)?.expandable?.incoming)
      props.onExpand(current, 'incoming');
    else if (e.key.toLowerCase() === 'o' && nodes.get(current)?.expandable?.outgoing)
      props.onExpand(current, 'outgoing');
    else return;
    e.preventDefault();
  };

  // A node dragged: the pointer is captured by the viewport, which moves it (above).
  const startDrag = useCallback(
    (id: string, e: React.PointerEvent) => {
      const box = boxes.get(id);
      if (!box || e.button !== 0) return;
      drag.current = { id, x: e.clientX, y: e.clientY, bx: box.x, by: box.y, moved: false };
      viewport.current?.setPointerCapture(e.pointerId);
    },
    [boxes],
  );

  const tabStop = focused ?? selectedNode ?? layout.nodes[0]?.id ?? null;
  const showLabels = view.zoom >= 0.55;

  return (
    <div className="diagram-view">
      <div
        ref={viewport}
        className="diagram-viewport"
        role="application"
        aria-roledescription={t('diagrams.canvasRole')}
        aria-label={`${graph.title}. ${t('diagrams.keyboardHint')}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            (e.target as Element).closest('.dg-node, .dg-edge-hit, .dg-controls')
          )
            return;
          pan.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.classList.add('panning');
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) {
            if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true;
            if (d.moved)
              props.onMoveNode?.(
                d.id,
                Math.max(0, d.bx + (e.clientX - d.x) / view.zoom),
                Math.max(0, d.by + (e.clientY - d.y) / view.zoom),
                false,
              );
            return;
          }
          const p = pan.current;
          if (!p) return;
          if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 3) p.moved = true;
          setView((v) => ({ ...v, x: p.vx + e.clientX - p.x, y: p.vy + e.clientY - p.y }));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (d) {
            drag.current = null;
            if (d.moved)
              props.onMoveNode?.(
                d.id,
                Math.max(0, d.bx + (e.clientX - d.x) / view.zoom),
                Math.max(0, d.by + (e.clientY - d.y) / view.zoom),
                true,
              );
            return;
          }
          if (pan.current && !pan.current.moved) props.onSelectNode(null);
          pan.current = null;
          e.currentTarget.classList.remove('panning');
        }}
      >
        <div
          className="diagram-canvas"
          style={{
            width: layout.width,
            height: layout.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
          }}
        >
          {visible.groups.map((box) => (
            <div
              key={box.id}
              className={`dg-group dg-group-${groupLabels.get(box.id)?.kind ?? 'other'}`}
              style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
            >
              <span className="dg-group-title ellipsis">{groupLabels.get(box.id)?.label}</span>
            </div>
          ))}
          <svg className="dg-edges" width={layout.width} height={layout.height} aria-hidden>
            <defs>
              <marker
                id="dg-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="8"
                markerHeight="8"
                orient="auto-start-reverse"
              >
                <path d="M0,1 L9,5 L0,9" className="dg-marker-open" />
              </marker>
              <marker
                id="dg-triangle"
                viewBox="0 0 12 12"
                refX="11"
                refY="6"
                markerWidth="11"
                markerHeight="11"
                orient="auto-start-reverse"
              >
                <path d="M1,1 L11,6 L1,11 z" className="dg-marker-triangle" />
              </marker>
              <marker
                id="dg-arrow-cycle"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="8"
                markerHeight="8"
                orient="auto-start-reverse"
              >
                <path d="M0,1 L9,5 L0,9" className="dg-marker-open cyclic" />
              </marker>
            </defs>
            {visible.edges.map((path) => {
              const edge = edges.get(path.id);
              if (!edge || path.points.length < 2) return null;
              return (
                <EdgeLine
                  key={path.id}
                  edge={edge}
                  points={path.points}
                  selected={edge.id === selectedEdge}
                  dim={!!highlight && !(highlight.has(edge.from) && highlight.has(edge.to))}
                  showLabel={showLabels}
                  onSelect={props.onSelectEdge}
                />
              );
            })}
          </svg>
          {visible.nodes.map((box) => {
            const node = nodes.get(box.id);
            if (!node) return null;
            return (
              <NodeCard
                key={box.id}
                node={node}
                box={box}
                showMembers={props.showMembers}
                showDetail={showsDetail(node, groupLabels.get(node.group ?? '')?.label)}
                selected={node.id === selectedNode}
                dim={!!highlight && !highlight.has(node.id)}
                tabStop={node.id === tabStop}
                onSelect={props.onSelectNode}
                onOpen={props.onOpen}
                onExpand={props.onExpand}
                onUnfold={props.onUnfold}
                onFocusNode={setFocused}
                onDragStart={props.onMoveNode ? startDrag : undefined}
              />
            );
          })}
        </div>
        <div className="dg-controls" role="toolbar" aria-label={t('diagrams.zoom')}>
          <button
            className="icon-btn"
            onClick={() => zoomBy(1 / 1.2)}
            data-tip={t('diagrams.zoomOut')}
            aria-label={t('diagrams.zoomOut')}
          >
            <Minus size={14} />
          </button>
          <button
            className="dg-zoom"
            onClick={() => setView((v) => ({ ...v, zoom: 1 }))}
            data-tip={t('diagrams.actualSize')}
          >
            {Math.round(view.zoom * 100)} %
          </button>
          <button
            className="icon-btn"
            onClick={() => zoomBy(1.2)}
            data-tip={t('diagrams.zoomIn')}
            aria-label={t('diagrams.zoomIn')}
          >
            <Plus size={14} />
          </button>
          <button
            className="icon-btn"
            onClick={fit}
            data-tip={t('diagrams.fit')}
            aria-label={t('diagrams.fit')}
          >
            <Maximize size={14} />
          </button>
          <button
            className={`icon-btn${minimap ? ' active' : ''}`}
            onClick={() => setMinimap((m) => !m)}
            aria-pressed={minimap}
            data-tip={t('diagrams.minimap')}
            aria-label={t('diagrams.minimap')}
          >
            <MapIcon size={14} />
          </button>
        </div>
        {minimap && (
          <Minimap
            layout={layout}
            view={view}
            size={size}
            highlight={highlight}
            onMove={(x, y) =>
              setView((v) => ({ ...v, x: size.w / 2 - x * v.zoom, y: size.h / 2 - y * v.zoom }))
            }
          />
        )}
      </div>
    </div>
  );
}

const EdgeLine = memo(function EdgeLine({
  edge,
  points,
  selected,
  dim,
  showLabel,
  onSelect,
}: {
  edge: DiagramEdge;
  points: [number, number][];
  selected: boolean;
  dim: boolean;
  showLabel: boolean;
  onSelect: (id: string) => void;
}) {
  const d = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
  const triangle = edge.kind === 'inherits' || edge.kind === 'implements';
  const marker = triangle ? 'dg-triangle' : edge.cyclic ? 'dg-arrow-cycle' : 'dg-arrow';
  const label = edge.many
    ? `${edge.label ?? ''} *`.trim()
    : edge.kind === 'package'
      ? undefined
      : edge.label;
  const [lx, ly] = points[Math.floor(points.length / 2)];
  return (
    <g
      className={`dg-edge dg-edge-${edge.kind}${edge.cyclic ? ' cyclic' : ''}${selected ? ' selected' : ''}${dim ? ' dim' : ''}`}
    >
      <path d={d} className="dg-edge-line" markerEnd={`url(#${marker})`} />
      {/* A wide transparent stroke: easier to click than the line itself. */}
      <path
        d={d}
        className="dg-edge-hit"
        onClick={(e) => {
          e.stopPropagation();
          onSelect(edge.id);
        }}
      />
      {showLabel && label && (
        <text x={lx + 4} y={ly - 4} className="dg-edge-label">
          {label}
        </text>
      )}
    </g>
  );
});

function memberClass(m: Member) {
  return `dg-member${m.isStatic ? ' static' : ''}${m.isAbstract ? ' abstract' : ''}`;
}

const NodeCard = memo(function NodeCard({
  node,
  box,
  showMembers,
  showDetail,
  selected,
  dim,
  tabStop,
  onSelect,
  onOpen,
  onExpand,
  onUnfold,
  onFocusNode,
  onDragStart,
}: {
  node: DiagramNode;
  box: NodeBox;
  showMembers: boolean;
  showDetail: boolean;
  selected: boolean;
  dim: boolean;
  tabStop: boolean;
  onSelect: (id: string | null) => void;
  onOpen: (place: Place) => void;
  onExpand: (id: string, direction: 'incoming' | 'outgoing') => void;
  onUnfold: (group: string) => void;
  onFocusNode: (id: string) => void;
  onDragStart?: (id: string, e: React.PointerEvent) => void;
}) {
  const t = useT();
  const members = showMembers ? (node.members ?? []) : [];
  const fields = members.filter((m) => m.kind !== 'method' && m.kind !== 'constructor');
  const methods = members.filter((m) => m.kind === 'method' || m.kind === 'constructor');
  const kindName = t(`diagrams.kinds.${node.kind}`);
  const label = [
    node.label,
    kindName,
    node.detail,
    node.cyclic ? t('diagrams.inCycle') : '',
    node.folded ? t('diagrams.folded', { count: node.folded.count }) : '',
    members.length ? t('diagrams.memberCount', { count: members.length }) : '',
  ]
    .filter(Boolean)
    .join(', ');
  const classes = [
    'dg-node',
    `dg-${node.kind}`,
    node.root && 'root',
    node.cyclic && 'cyclic',
    node.context && 'context',
    node.folded && 'folded',
    node.expandable?.incoming && 'has-in',
    node.expandable?.outgoing && 'has-out',
    selected && 'selected',
    dim && 'dim',
  ]
    .filter(Boolean)
    .join(' ');
  const memberRow = (m: Member, i: number) => (
    <div
      key={`${m.name}:${i}`}
      className={memberClass(m)}
      onClick={(e) => {
        if (!m.place) return;
        e.stopPropagation();
        onOpen(m.place);
      }}
    >
      <span className="dg-visibility" aria-hidden>
        {m.visibility ? VISIBILITY[m.visibility] : ' '}
      </span>
      <span className="ellipsis">{memberText(m)}</span>
      {m.tags?.map((tag) => (
        <span key={tag} className="dg-tag">
          {tag}
        </span>
      ))}
    </div>
  );
  return (
    <div
      className={classes}
      data-node={node.id}
      role="button"
      tabIndex={tabStop ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
      onFocus={() => onFocusNode(node.id)}
      onPointerDown={onDragStart && ((e) => onDragStart(node.id, e))}
      onClick={(e) => {
        e.stopPropagation();
        if (node.folded) onUnfold(node.folded.group);
        else onSelect(node.id);
      }}
      onDoubleClick={() => node.place && onOpen(node.place)}
    >
      <div className="dg-node-head">
        <DiagramNodeIcon kind={node.kind} />
        <span className="dg-node-title ellipsis">{node.label}</span>
        {node.badges?.map((b) => (
          <span key={b} className="dg-badge">
            {b}
          </span>
        ))}
      </div>
      {showDetail && <div className="dg-node-detail ellipsis">{node.detail}</div>}
      {node.folded && (
        <div className="dg-node-detail">{t('diagrams.folded', { count: node.folded.count })}</div>
      )}
      {fields.length > 0 && <div className="dg-members">{fields.map(memberRow)}</div>}
      {methods.length > 0 && <div className="dg-members">{methods.map(memberRow)}</div>}
      {node.expandable?.incoming && (
        <button
          className="dg-expand incoming"
          tabIndex={-1}
          data-tip={t('diagrams.expandIncoming')}
          aria-label={t('diagrams.expandIncoming')}
          onClick={(e) => {
            e.stopPropagation();
            onExpand(node.id, 'incoming');
          }}
        >
          <Plus size={11} />
        </button>
      )}
      {node.expandable?.outgoing && (
        <button
          className="dg-expand outgoing"
          tabIndex={-1}
          data-tip={t('diagrams.expandOutgoing')}
          aria-label={t('diagrams.expandOutgoing')}
          onClick={(e) => {
            e.stopPropagation();
            onExpand(node.id, 'outgoing');
          }}
        >
          <Plus size={11} />
        </button>
      )}
    </div>
  );
});

/** Overview of the whole graph and of the part in view; a click or a drag moves the view. */
function Minimap({
  layout,
  view,
  size,
  highlight,
  onMove,
}: {
  layout: LayoutResult;
  view: View;
  size: { w: number; h: number };
  highlight: ReadonlySet<string> | null;
  onMove: (x: number, y: number) => void;
}) {
  const WIDTH = 180;
  const scale = Math.min(WIDTH / layout.width, 120 / layout.height);
  const w = layout.width * scale;
  const h = layout.height * scale;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onMove((e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale);
  };
  return (
    <svg
      className="dg-minimap"
      width={w}
      height={h}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      aria-hidden
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1) move(e);
      }}
    >
      {layout.groups.map((b) => (
        <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} className="dg-mini-group" />
      ))}
      {layout.nodes.map((b) => (
        <rect
          key={b.id}
          x={b.x}
          y={b.y}
          width={b.w}
          height={b.h}
          className={`dg-mini-node${highlight && !highlight.has(b.id) ? ' dim' : ''}`}
        />
      ))}
      <rect
        x={-view.x / view.zoom}
        y={-view.y / view.zoom}
        width={size.w / view.zoom}
        height={size.h / view.zoom}
        className="dg-mini-view"
      />
    </svg>
  );
}
