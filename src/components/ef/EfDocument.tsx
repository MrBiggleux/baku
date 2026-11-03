// An Entity Framework model as a document of the editor area (ADR 0018): a context's model read
// by the probe, or an `.edmx` file. Two views: the model (entities with their table, properties
// and columns, keys, relations and indexes) and its diagram, drawn by the viewer of #54
// (`DiagramView`, laid out by dagre in its worker) with the positions moved by the user saved in
// `.baku/ef/<Context>.diagram.json` (decision 23); a list of the diagram for screen readers.
// When the model cannot be read, says why and offers the class diagram of the entity classes.
// Loaded with `React.lazy` by the editor area.
import '../../styles/diagrams.css';
import '../../styles/ef.css';
import { AlertTriangle, Database, Network, RefreshCw, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { contextKey, parseEfDocument } from '../../lib/ef/documents';
import {
  entityLabel,
  modelGraph,
  propertyType,
  storeName,
  withPositions,
  type Positions,
} from '../../lib/ef/graph';
import type { EfEntity, EfModel } from '../../lib/ef/types';
import { layoutInput, type LayoutResult } from '../../lib/diagrams/layout';
import { layoutInWorker } from '../../lib/diagrams/layoutClient';
import { useEf, type EfView } from '../../store/ef';
import { DiagramList } from '../diagrams/DiagramList';
import { DiagramView } from '../diagrams/DiagramView';
import { Empty, Segmented, Spinner } from '../ui';
import { graphLabels, problemText } from './text';

const NO_POSITIONS: Positions = {};
const noop = () => {};

export default function EfDocument({ tabId, path }: { tabId: string; path: string }) {
  const t = useT();
  const doc = parseEfDocument(path);
  const key = doc?.kind === 'context' ? contextKey(doc.project, doc.context) : '';
  const context = useEf((s) => (key ? s.tabs[tabId]?.models[key] : undefined));
  const probe = useEf((s) =>
    doc?.kind === 'context' ? s.tabs[tabId]?.probes[doc.project] : undefined,
  );
  const edmx = useEf((s) => (doc?.kind === 'edmx' ? s.tabs[tabId]?.edmx[doc.path] : undefined));
  const view = useEf((s) => s.views[path] ?? 'model');
  const store = useEf.getState();

  // An `.edmx` opened from a restored or reopened tab: read once.
  useEffect(() => {
    if (doc?.kind === 'edmx' && !edmx) void useEf.getState().loadEdmx(tabId, doc.path);
  }, [doc?.kind, doc, edmx, tabId]);

  if (!doc) return <Empty title={t('ef.document.invalid')} />;
  const model: EfModel | undefined = doc.kind === 'context' ? context?.model : edmx?.model;
  const title = doc.kind === 'context' ? doc.context : (doc.path.split('/').pop() ?? doc.path);
  const reread = () =>
    doc.kind === 'context'
      ? void store.readModels(tabId, doc.project)
      : void store.loadEdmx(tabId, doc.path);
  const busy = probe?.status === 'building' || probe?.status === 'probing' || !!edmx?.loading;

  let body;
  if (model)
    body =
      view === 'diagram' ? (
        <EfDiagram
          tabId={tabId}
          model={model}
          title={title}
          positionsKey={context?.fullName ?? (doc.kind === 'context' ? doc.context : doc.path)}
        />
      ) : (
        <ModelView model={model} />
      );
  else if (busy)
    body = (
      <div className="ef-wait">
        <Spinner size={18} />
        <span>
          {t(probe?.status === 'building' ? 'ef.document.building' : 'ef.document.reading')}
        </span>
      </div>
    );
  else if (probe?.status === 'failed' && doc.kind === 'context')
    body = (
      <Empty icon={<AlertTriangle size={28} />} title={t('ef.document.failed')}>
        <p>{problemText(t, probe)}</p>
        <p className="faint">{t('ef.fallbackHint')}</p>
        <div className="ef-actions">
          <button className="btn" onClick={() => store.classDiagram(tabId, doc.project)}>
            <Network size={14} aria-hidden /> {t('ef.classDiagram')}
          </button>
          <button className="btn" onClick={reread}>
            <RefreshCw size={14} aria-hidden /> {t('ef.document.retry')}
          </button>
        </div>
      </Empty>
    );
  else if (context?.error)
    body = (
      <Empty icon={<AlertTriangle size={28} />} title={t('ef.contextFailed')}>
        <p className="ef-error">{context.error}</p>
        <div className="ef-actions">
          <button className="btn" onClick={reread}>
            <RefreshCw size={14} aria-hidden /> {t('ef.document.retry')}
          </button>
        </div>
      </Empty>
    );
  else if (edmx?.error)
    body = <Empty title={t('ef.document.edmxFailed')}>{describeError(edmx.error, t)}</Empty>;
  else
    body = (
      <Empty icon={<Database size={28} />} title={t('ef.notRead')}>
        <button className="btn" onClick={reread}>
          {t('ef.readModel')}
        </button>
      </Empty>
    );

  const facts = [
    context?.provider?.replace('Microsoft.EntityFrameworkCore.', ''),
    context?.efVersion && `EF Core ${context.efVersion}`,
    doc.kind === 'edmx' && 'EDMX',
    context?.runtime,
    model && t('ef.entityCount', { count: model.entities.length }),
    context && t('ef.document.readIn', { ms: context.totalMs }),
  ].filter(Boolean);

  return (
    <div className="ef-document">
      <div className="ef-doc-head">
        <Database size={16} aria-hidden className="ef-icon accent" />
        <h2 className="ef-doc-title">{title}</h2>
        <span className="ef-doc-facts faint ellipsis">{facts.join(' · ')}</span>
        <span className="diagram-spacer" />
        {busy && <Spinner />}
        <Segmented<EfView>
          value={view}
          onChange={(v) => store.setView(path, v)}
          aria-label={t('ef.document.views')}
          options={[
            { value: 'model', label: t('ef.document.model') },
            { value: 'diagram', label: t('ef.document.diagram') },
          ]}
        />
        <button
          className="icon-btn"
          onClick={reread}
          disabled={busy}
          aria-label={t('ef.document.retry')}
          data-tip={t('ef.document.retry')}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {context?.messages.some((m) => m.level === 'warning') && view === 'model' && (
        <ul className="ef-messages" aria-label={t('ef.document.warnings')}>
          {context.messages
            .filter((m) => m.level === 'warning')
            .slice(0, 5)
            .map((m, i) => (
              <li key={i}>
                <AlertTriangle size={12} aria-hidden /> {m.text}
              </li>
            ))}
        </ul>
      )}
      <div className="ef-doc-body">{body}</div>
    </div>
  );
}

/** The model as a document: one section per entity type. */
function ModelView({ model }: { model: EfModel }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const labels = useMemo(() => graphLabels(t), [t]);
  const names = useMemo(
    () => new Map(model.entities.map((e) => [e.name, entityLabel(e)])),
    [model],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? model.entities.filter(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            (e.table ?? '').toLowerCase().includes(q) ||
            e.properties.some((p) => p.name.toLowerCase().includes(q)),
        )
      : model.entities;
  }, [model, query]);
  return (
    <div className="ef-model">
      <input
        className="input ef-filter"
        type="search"
        placeholder={t('ef.document.filter')}
        aria-label={t('ef.document.filter')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!shown.length && <p className="faint">{t('ef.document.noMatch')}</p>}
      {shown.map((entity) => (
        <EntitySection key={entity.name} entity={entity} names={names} labels={labels} />
      ))}
    </div>
  );
}

function EntitySection({
  entity,
  names,
  labels,
}: {
  entity: EfEntity;
  names: Map<string, string>;
  labels: ReturnType<typeof graphLabels>;
}) {
  const t = useT();
  const name = (n: string) => names.get(n) ?? n.split('.').pop() ?? n;
  const id = `ef-entity-${entity.name.replace(/[^\w-]/g, '_')}`;
  const badges = [
    entity.abstract && labels.abstract,
    entity.owned && labels.owned,
    entity.keyless && labels.keyless,
    entity.sharedType && t('ef.document.joinEntity'),
    entity.mappingStrategy,
  ].filter(Boolean);
  const relations = [
    ...entity.foreignKeys.map((fk) => ({
      key: `fk:${fk.properties.join(',')}`,
      text: t(fk.ownership ? 'ef.document.ownedBy' : 'ef.document.references', {
        target: name(fk.principalEntity),
        columns: fk.properties.join(', '),
        navigation: fk.dependentToPrincipal ?? '—',
      }),
      notes: [
        fk.deleteBehavior && t('ef.document.onDelete', { behavior: fk.deleteBehavior }),
        fk.required && t('ef.document.required'),
        fk.unique && t('ef.document.oneToOne'),
        fk.name,
      ].filter(Boolean),
    })),
    ...entity.navigations
      .filter((n) => !n.onDependent)
      .map((n) => ({
        key: `nav:${n.name}`,
        text: t(n.collection ? 'ef.document.hasMany' : 'ef.document.hasOne', {
          navigation: n.name,
          target: name(n.target),
        }),
        notes: n.inverse ? [t('ef.document.inverse', { name: n.inverse })] : [],
      })),
    ...entity.skipNavigations.map((n) => ({
      key: `skip:${n.name}`,
      text: t('ef.document.manyToMany', { navigation: n.name, target: name(n.target) }),
      notes: n.joinEntity ? [t('ef.document.through', { name: name(n.joinEntity) })] : [],
    })),
  ];
  return (
    <section className="ef-entity" aria-labelledby={id}>
      <h3 id={id} className="ef-entity-title">
        <span>{entityLabel(entity)}</span>
        {badges.map((b) => (
          <span key={String(b)} className="dg-badge">
            {b}
          </span>
        ))}
        <span className="ef-entity-store faint">{storeName(entity, labels) ?? ''}</span>
      </h3>
      <p className="ef-entity-facts faint">
        {[
          entity.name !== entityLabel(entity) && entity.name,
          entity.baseType && t('ef.document.derivesFrom', { name: name(entity.baseType) }),
          entity.discriminator &&
            t('ef.document.discriminator', {
              property: entity.discriminator,
              value: entity.discriminatorValue ?? '—',
            }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {(entity.properties.length > 0 || (entity.complexProperties?.length ?? 0) > 0) && (
        <table className="ef-props">
          <thead>
            <tr>
              <th scope="col">{t('ef.document.columns.property')}</th>
              <th scope="col">{t('ef.document.columns.type')}</th>
              <th scope="col">{t('ef.document.columns.column')}</th>
              <th scope="col">{t('ef.document.columns.columnType')}</th>
              <th scope="col">{t('ef.document.columns.notes')}</th>
            </tr>
          </thead>
          <tbody>
            {entity.properties.map((p) => (
              <tr key={p.name}>
                <th scope="row">{p.name}</th>
                <td className="code">{propertyType(p) ?? ''}</td>
                <td className="code">{p.column ?? ''}</td>
                <td className="code">{p.columnType ?? ''}</td>
                <td>
                  {[
                    p.primaryKey && labels.pk,
                    p.foreignKey && labels.fk,
                    p.shadow && t('ef.document.shadow'),
                    p.valueGenerated && t('ef.document.generated', { when: p.valueGenerated }),
                    p.concurrencyToken && t('ef.document.concurrency'),
                    p.maxLength !== undefined &&
                      t('ef.document.maxLength', { length: p.maxLength }),
                    p.defaultValueSql && `= ${p.defaultValueSql}`,
                    p.computedSql && t('ef.document.computed', { sql: p.computedSql }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </td>
              </tr>
            ))}
            {(entity.complexProperties ?? []).flatMap((c) =>
              c.properties.map((p) => (
                <tr key={`${c.name}.${p.name}`}>
                  <th scope="row">{`${c.name}.${p.name}`}</th>
                  <td className="code">{propertyType(p) ?? ''}</td>
                  <td className="code">{p.column ?? ''}</td>
                  <td className="code">{p.columnType ?? ''}</td>
                  <td>{labels.complex}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      )}
      {relations.length > 0 && (
        <>
          <h4 className="ef-subtitle">{t('ef.document.relations')}</h4>
          <ul className="ef-list">
            {relations.map((r) => (
              <li key={r.key}>
                {r.text}
                {r.notes.length > 0 && <span className="faint"> · {r.notes.join(' · ')}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {entity.indexes.length > 0 && (
        <>
          <h4 className="ef-subtitle">{t('ef.document.indexes')}</h4>
          <ul className="ef-list">
            {entity.indexes.map((index) => (
              <li key={index.name ?? index.properties.join(',')}>
                <span className="code">{index.name ?? ''}</span> ({index.properties.join(', ')})
                {index.unique && <span className="faint"> · {t('ef.document.unique')}</span>}
                {index.filter && <span className="faint"> · {index.filter}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The diagram of a model, with the positions of `.baku/ef/`. */
function EfDiagram({
  tabId,
  model,
  title,
  positionsKey,
}: {
  tabId: string;
  model: EfModel;
  title: string;
  positionsKey: string;
}) {
  const t = useT();
  const labels = useMemo(() => graphLabels(t), [t]);
  const graph = useMemo(() => modelGraph(model, title, labels), [model, title, labels]);
  const [base, setBase] = useState<LayoutResult | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [positions, setPositions] = useState<Positions>(NO_POSITIONS);
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<'graph' | 'list'>('graph');

  useEffect(() => {
    let current = true;
    void useEf
      .getState()
      .readPositions(tabId, positionsKey)
      .then((saved) => current && setPositions(saved?.nodes ?? NO_POSITIONS));
    return () => {
      current = false;
    };
  }, [tabId, positionsKey]);

  useEffect(() => {
    if (!graph.nodes.length) return;
    const controller = new AbortController();
    layoutInWorker(layoutInput(graph, true), controller.signal).then(setBase, (e: unknown) => {
      if (!controller.signal.aborted) setFailed(e);
    });
    return () => controller.abort();
  }, [graph]);

  const layout = useMemo(
    () => (base ? withPositions(base, graph.edges, positions) : null),
    [base, graph.edges, positions],
  );

  // React tip: the state is updated at every move of a drag (the node follows the pointer);
  // the file is written once, at the end.
  const latest = useRef(positions);
  useEffect(() => {
    latest.current = positions;
  });
  const onMoveNode = useCallback(
    (id: string, x: number, y: number, done: boolean) => {
      const next = { ...latest.current, [id]: { x: Math.round(x), y: Math.round(y) } };
      latest.current = next;
      setPositions(next);
      if (done)
        void useEf
          .getState()
          .writePositions(tabId, { version: 1, context: positionsKey, nodes: next });
    },
    [tabId, positionsKey],
  );
  const reset = () => {
    setPositions(NO_POSITIONS);
    void useEf.getState().writePositions(tabId, { version: 1, context: positionsKey, nodes: {} });
  };

  if (!graph.nodes.length) return <Empty title={t('ef.document.noEntities')} />;
  if (failed) return <Empty title={t('diagrams.failed')}>{describeError(failed, t)}</Empty>;
  if (!layout)
    return (
      <div className="ef-wait">
        <Spinner size={18} />
        <span>{t('diagrams.layingOut')}</span>
      </div>
    );
  return (
    <div className="ef-diagram">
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
        <span className="faint ef-hint">{t('ef.diagram.moveHint')}</span>
        <span className="diagram-spacer" />
        <button
          className="btn"
          disabled={positions === NO_POSITIONS || !Object.keys(positions).length}
          onClick={reset}
        >
          <RotateCcw size={14} aria-hidden /> {t('ef.diagram.reset')}
        </button>
      </div>
      <div className="diagram-stage">
        {mode === 'graph' ? (
          <DiagramView
            graph={graph}
            layout={layout}
            showMembers
            selectedNode={selected}
            selectedEdge={null}
            highlight={null}
            onSelectNode={setSelected}
            onSelectEdge={noop}
            onOpen={noop}
            onExpand={noop}
            onUnfold={noop}
            onMoveNode={onMoveNode}
          />
        ) : (
          <DiagramList
            graph={graph}
            selectedNode={selected}
            onSelectNode={setSelected}
            onOpen={noop}
          />
        )}
      </div>
    </div>
  );
}
