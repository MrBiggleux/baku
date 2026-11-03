// List view of a diagram (issue #54): the accessible alternative to the drawing, a tree of the
// nodes (by group) with their relations under each one. Virtualised (a graph may have thousands
// of nodes); keyboard as a tree: ↑/↓, Home/End, → expands, ← collapses or goes to the node,
// Enter opens the code of a node or goes to the other end of a relation.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react';
import { memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import type { DiagramEdge, DiagramGraph, DiagramNode, Place } from '../../lib/diagrams/model';
import { DiagramNodeIcon } from './icons';

type Row =
  | {
      type: 'node';
      key: string;
      node: DiagramNode;
      group: string;
      relations: number;
      expanded: boolean;
    }
  | {
      type: 'relation';
      key: string;
      parent: string;
      edge: DiagramEdge;
      other: DiagramNode;
      direction: 'out' | 'in';
    };

const ROW = 26;

export function DiagramList({
  graph,
  selectedNode,
  onSelectNode,
  onOpen,
}: {
  graph: DiagramGraph;
  selectedNode: string | null;
  onSelectNode: (id: string | null) => void;
  onOpen: (place: Place) => void;
}) {
  const t = useT();
  const listId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState(0);

  const rows = useMemo(() => {
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
    const groups = new Map(graph.groups.map((g) => [g.id, g.label]));
    const out = new Map<string, DiagramEdge[]>();
    const into = new Map<string, DiagramEdge[]>();
    for (const e of graph.edges) {
      out.set(e.from, [...(out.get(e.from) ?? []), e]);
      into.set(e.to, [...(into.get(e.to) ?? []), e]);
    }
    const sorted = [...graph.nodes].sort(
      (a, b) =>
        (groups.get(a.group ?? '') ?? '').localeCompare(groups.get(b.group ?? '') ?? '') ||
        Number(!!b.root) - Number(!!a.root) ||
        a.label.localeCompare(b.label),
    );
    const list: Row[] = [];
    for (const node of sorted) {
      const outgoing = out.get(node.id) ?? [];
      const incoming = into.get(node.id) ?? [];
      const open = expanded.has(node.id);
      list.push({
        type: 'node',
        key: node.id,
        node,
        group: groups.get(node.group ?? '') ?? '',
        relations: outgoing.length + incoming.length,
        expanded: open,
      });
      if (!open) continue;
      for (const [edges, direction] of [
        [outgoing, 'out'],
        [incoming, 'in'],
      ] as const)
        for (const edge of edges) {
          const other = nodes.get(direction === 'out' ? edge.to : edge.from);
          if (other)
            list.push({
              type: 'relation',
              key: `${node.id}|${edge.id}|${direction}`,
              parent: node.id,
              edge,
              other,
              direction,
            });
        }
    }
    return list;
  }, [graph, expanded]);

  // TanStack Virtual is skipped by the React Compiler (not used by Baku): rows memoised by hand.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 12,
  });

  // The node selected in the drawing or the details: active here too.
  useEffect(() => {
    if (!selectedNode) return;
    const index = rows.findIndex((r) => r.type === 'node' && r.key === selectedNode);
    if (index >= 0) {
      setActive(index);
      virtualizer.scrollToIndex(index, { align: 'auto' });
    }
  }, [selectedNode, rows, virtualizer]);

  const toggle = (id: string, open?: boolean) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (open ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const goTo = (index: number) => {
    const i = Math.max(0, Math.min(rows.length - 1, index));
    setActive(i);
    virtualizer.scrollToIndex(i, { align: 'auto' });
  };

  const activate = (row: Row) => {
    if (row.type === 'node') {
      onSelectNode(row.node.id);
      if (row.node.place) onOpen(row.node.place);
    } else {
      onSelectNode(row.other.id);
      const index = rows.findIndex((r) => r.type === 'node' && r.key === row.other.id);
      if (index >= 0) goTo(index);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[active];
    if (!row) return;
    switch (e.key) {
      case 'ArrowDown':
        goTo(active + 1);
        break;
      case 'ArrowUp':
        goTo(active - 1);
        break;
      case 'Home':
        goTo(0);
        break;
      case 'End':
        goTo(rows.length - 1);
        break;
      case 'ArrowRight':
        if (row.type === 'node' && row.relations && !row.expanded) toggle(row.key, true);
        else if (row.type === 'node' && row.expanded) goTo(active + 1);
        break;
      case 'ArrowLeft':
        if (row.type === 'node' && row.expanded) toggle(row.key, false);
        else if (row.type === 'relation')
          goTo(rows.findIndex((r) => r.type === 'node' && r.key === row.parent));
        break;
      case 'Enter':
        activate(row);
        break;
      case ' ':
        if (row.type === 'node') onSelectNode(row.node.id);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div
      ref={scroller}
      className="diagram-list"
      role="tree"
      aria-label={graph.title}
      tabIndex={0}
      aria-activedescendant={rows[active] ? `${listId}-${active}` : undefined}
      onKeyDown={onKeyDown}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <ListRow
              key={row.key}
              id={`${listId}-${item.index}`}
              row={row}
              index={item.index}
              top={item.start}
              active={item.index === active}
              selected={row.type === 'node' && row.key === selectedNode}
              edgeKind={
                row.type !== 'relation'
                  ? ''
                  : row.direction === 'out'
                    ? t(`diagrams.edgeKinds.${row.edge.kind}`)
                    : t(`diagrams.edgeKindsIn.${row.edge.kind}`)
              }
              onToggle={toggle}
              onActivate={activate}
              onPick={setActive}
            />
          );
        })}
      </div>
    </div>
  );
}

const ListRow = memo(function ListRow({
  id,
  row,
  index,
  top,
  active,
  selected,
  edgeKind,
  onToggle,
  onActivate,
  onPick,
}: {
  id: string;
  row: Row;
  index: number;
  top: number;
  active: boolean;
  selected: boolean;
  edgeKind: string;
  onToggle: (id: string) => void;
  onActivate: (row: Row) => void;
  onPick: (index: number) => void;
}) {
  const style = { transform: `translateY(${top}px)`, height: ROW };
  const classes = `dl-row${active ? ' active' : ''}${selected ? ' selected' : ''}`;
  if (row.type === 'node')
    return (
      <div
        id={id}
        role="treeitem"
        aria-level={1}
        aria-expanded={row.relations ? row.expanded : undefined}
        aria-selected={selected}
        className={classes}
        style={style}
        onClick={() => {
          onPick(index);
          onToggle(row.key);
        }}
        onDoubleClick={() => onActivate(row)}
      >
        <ChevronRight
          size={13}
          className={`dl-chevron${row.expanded ? ' open' : ''}${row.relations ? '' : ' none'}`}
          aria-hidden
        />
        <DiagramNodeIcon kind={row.node.kind} />
        <span className={`dl-label${row.node.cyclic ? ' cyclic' : ''}`}>{row.node.label}</span>
        {row.node.detail && <span className="dl-detail ellipsis">{row.node.detail}</span>}
        {row.group && <span className="dl-group ellipsis">{row.group}</span>}
      </div>
    );
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={2}
      aria-selected={false}
      className={`${classes} relation`}
      style={style}
      onClick={() => onPick(index)}
      onDoubleClick={() => onActivate(row)}
    >
      {row.direction === 'out' ? (
        <ArrowRight size={12} aria-hidden />
      ) : (
        <ArrowLeft size={12} aria-hidden />
      )}
      <span className="dl-kind">{edgeKind}</span>
      <span className={`dl-label${row.edge.cyclic ? ' cyclic' : ''}`}>{row.other.label}</span>
      {row.edge.label && <span className="dl-detail">{row.edge.label}</span>}
    </div>
  );
});
