// Details of the node or edge selected in a diagram (issue #54): where it is (go to the code),
// its members, its relations (each one selects the other end), the places of a relation (call
// sites, the base list, the property), and the expansions of a usage.
import { ArrowLeft, ArrowRight, FileCode, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import { memberText } from '../../lib/diagrams/layout';
import { placeText, type DiagramGraph, type Place } from '../../lib/diagrams/model';
import { DiagramNodeIcon } from './icons';

export function DiagramDetails({
  graph,
  selectedNode,
  selectedEdge,
  onSelectNode,
  onOpen,
  onExpand,
}: {
  graph: DiagramGraph;
  selectedNode: string | null;
  selectedEdge: string | null;
  onSelectNode: (id: string) => void;
  onOpen: (place: Place) => void;
  onExpand: (id: string, direction: 'incoming' | 'outgoing') => void;
}) {
  const t = useT();
  const nodes = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const edge = selectedEdge ? graph.edges.find((e) => e.id === selectedEdge) : undefined;
  const node = selectedNode ? nodes.get(selectedNode) : undefined;

  const link = (place: Place | undefined, text: string) =>
    place ? (
      <button
        className="dg-link dd-place"
        onClick={() => onOpen(place)}
        data-tip={placeText(place)}
      >
        <FileCode size={12} aria-hidden /> <span className="ellipsis">{text}</span>
      </button>
    ) : (
      <span className="dd-muted">{text}</span>
    );

  if (edge) {
    const from = nodes.get(edge.from);
    const to = nodes.get(edge.to);
    return (
      <aside className="diagram-details" aria-label={t('diagrams.details.title')}>
        <h3 className="dd-title">{t(`diagrams.edgeKinds.${edge.kind}`)}</h3>
        <p className="dd-relation">
          <button className="dg-link" onClick={() => from && onSelectNode(from.id)}>
            {from?.label}
          </button>
          <ArrowRight size={12} aria-hidden />
          <button className="dg-link" onClick={() => to && onSelectNode(to.id)}>
            {to?.label}
          </button>
        </p>
        {edge.label && <p className="dd-muted">{edge.label}</p>}
        {edge.cyclic && <p className="dd-cycle">{t('diagrams.inCycle')}</p>}
        {!!edge.places?.length && (
          <>
            <h4>{t('diagrams.details.places')}</h4>
            <ul className="dd-list">
              {edge.places.map((p, i) => (
                <li key={i}>{link(p, placeText(p))}</li>
              ))}
            </ul>
          </>
        )}
      </aside>
    );
  }
  if (!node)
    return (
      <aside className="diagram-details" aria-label={t('diagrams.details.title')}>
        <p className="dd-muted">{t('diagrams.details.none')}</p>
      </aside>
    );

  const outgoing = graph.edges.filter((e) => e.from === node.id);
  const incoming = graph.edges.filter((e) => e.to === node.id);
  const relation = (id: string, kind: string, direction: 'out' | 'in', key: string) => {
    const other = nodes.get(id);
    if (!other) return null;
    return (
      <li key={key}>
        {direction === 'out' ? (
          <ArrowRight size={12} aria-hidden />
        ) : (
          <ArrowLeft size={12} aria-hidden />
        )}{' '}
        <span className="dd-muted">{kind}</span>{' '}
        <button className="dg-link" onClick={() => onSelectNode(other.id)}>
          {other.label}
        </button>
      </li>
    );
  };
  return (
    <aside className="diagram-details" aria-label={t('diagrams.details.title')}>
      <h3 className="dd-title">
        <DiagramNodeIcon kind={node.kind} size={14} />{' '}
        <span className="ellipsis">{node.label}</span>
      </h3>
      <p className="dd-muted">
        {t(`diagrams.kinds.${node.kind}`)}
        {node.detail ? ` · ${node.detail}` : ''}
      </p>
      {node.badges && <p className="dd-badges">{node.badges.join(' · ')}</p>}
      {node.cyclic && <p className="dd-cycle">{t('diagrams.inCycle')}</p>}
      {node.place && link(node.place, t('diagrams.details.goTo'))}
      {(node.expandable?.incoming || node.expandable?.outgoing) && (
        <div className="dd-actions">
          {node.expandable.incoming && (
            <button className="btn" onClick={() => onExpand(node.id, 'incoming')}>
              <Plus size={12} aria-hidden /> {t('diagrams.expandIncoming')}
            </button>
          )}
          {node.expandable.outgoing && (
            <button className="btn" onClick={() => onExpand(node.id, 'outgoing')}>
              <Plus size={12} aria-hidden /> {t('diagrams.expandOutgoing')}
            </button>
          )}
        </div>
      )}
      {!!node.members?.length && (
        <>
          <h4>{t('diagrams.details.members')}</h4>
          <ul className="dd-list dd-members">
            {node.members.map((m, i) => (
              <li key={i}>{link(m.place, memberText(m))}</li>
            ))}
          </ul>
        </>
      )}
      {(outgoing.length > 0 || incoming.length > 0) && (
        <>
          <h4>{t('diagrams.details.relations')}</h4>
          <ul className="dd-list">
            {outgoing.map((e) => relation(e.to, t(`diagrams.edgeKinds.${e.kind}`), 'out', e.id))}
            {incoming.map((e) => relation(e.from, t(`diagrams.edgeKindsIn.${e.kind}`), 'in', e.id))}
          </ul>
        </>
      )}
    </aside>
  );
}
