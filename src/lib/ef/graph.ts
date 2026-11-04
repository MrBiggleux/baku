// Entity Framework model → the graph of the diagrams viewer of #54 (ADR 0018): one node per
// entity type with its properties (PK / FK marks), inheritance as UML generalisation, foreign
// keys and ownership as associations named after their navigation (`*` for a collection),
// many-to-many relations through their join entity. Positions moved by the user
// (`.baku/ef/<Context>.diagram.json`, decision 23) are laid over the automatic layout; edges of
// a moved node become straight lines. Pure and tested; the kit's ER canvas (`@bestiaire/diagram`)
// will replace the drawing later.
import type { LayoutResult, NodeBox } from '../diagrams/layout';
import type { DiagramEdge, DiagramGraph, DiagramNode, Member } from '../diagrams/model';
import type { EfEntity, EfModel, EfProperty } from './types';

/** Texts of the marks, translated by the caller. */
export interface GraphLabels {
  pk: string;
  fk: string;
  owned: string;
  keyless: string;
  view: string;
  abstract: string;
  complex: string;
}

/** Short name of an entity (`Customer`, `OrderProduct`). */
export const entityLabel = (entity: EfEntity) =>
  entity.shortName ?? entity.name.split('.').pop() ?? entity.name;

/** C# type of a property, `?` when the column is nullable (reference types included). */
export function propertyType(property: EfProperty): string | undefined {
  const type = property.clrType;
  if (!type) return undefined;
  return property.nullable && !type.endsWith('?') ? `${type}?` : type;
}

/** Where an entity is stored: `sales.Customers`, `view SalesTotals`. */
export function storeName(entity: EfEntity, labels: Pick<GraphLabels, 'view'>): string | undefined {
  if (entity.table) return entity.schema ? `${entity.schema}.${entity.table}` : entity.table;
  if (entity.view)
    return `${labels.view} ${entity.viewSchema ? `${entity.viewSchema}.` : ''}${entity.view}`;
  return undefined;
}

export function modelGraph(model: EfModel, title: string, labels: GraphLabels): DiagramGraph {
  const names = new Set(model.entities.map((e) => e.name));
  const nodes: DiagramNode[] = model.entities.map((entity) => {
    const members: Member[] = entity.properties.map((p) => ({
      name: p.name,
      kind: 'property',
      type: propertyType(p),
      tags: [p.primaryKey && labels.pk, p.foreignKey && labels.fk].filter(
        (tag): tag is string => !!tag,
      ),
    }));
    for (const complex of entity.complexProperties ?? [])
      members.push({
        name: complex.name,
        kind: 'property',
        type: complex.clrType,
        tags: [labels.complex],
      });
    const badges = [
      entity.abstract && labels.abstract,
      entity.owned && labels.owned,
      entity.keyless && labels.keyless,
    ].filter((b): b is string => !!b);
    return {
      id: entity.name,
      label: entityLabel(entity),
      kind: 'entity',
      detail: storeName(entity, labels),
      badges,
      members,
    };
  });
  const edges: DiagramEdge[] = [];
  for (const entity of model.entities) {
    if (entity.baseType && names.has(entity.baseType))
      edges.push({
        id: `inherits:${entity.name}`,
        from: entity.name,
        to: entity.baseType,
        kind: 'inherits',
      });
    for (const fk of entity.foreignKeys) {
      if (!names.has(fk.principalEntity)) continue;
      // Ownership: owner → owned, named after the owner's navigation.
      if (fk.ownership) {
        edges.push({
          id: `owns:${entity.name}:${fk.properties.join(',')}`,
          from: fk.principalEntity,
          to: entity.name,
          kind: 'association',
          label: fk.principalToDependent ?? labels.owned,
          many: !fk.unique,
        });
        continue;
      }
      // The join entity of a many-to-many relation is drawn with its two foreign keys.
      edges.push({
        id: `fk:${entity.name}:${fk.properties.join(',')}`,
        from: entity.name,
        to: fk.principalEntity,
        kind: 'association',
        label: fk.dependentToPrincipal ?? fk.properties.join(', '),
      });
    }
  }
  return { kind: 'classes', title, nodes, edges, groups: [] };
}

/* ── Positions ──────────────────────────────────────────────────────────── */

export type Positions = Readonly<Record<string, { x: number; y: number }>>;

/** Where the segment from the centre of `box` towards (x, y) leaves the box. */
function border(box: NodeBox, x: number, y: number): [number, number] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = x - cx;
  const dy = y - cy;
  if (!dx && !dy) return [Math.round(cx), Math.round(cy)];
  const scale = Math.min(
    dx ? box.w / 2 / Math.abs(dx) : Infinity,
    dy ? box.h / 2 / Math.abs(dy) : Infinity,
  );
  return [Math.round(cx + dx * scale), Math.round(cy + dy * scale)];
}

/**
 * The automatic layout with the saved positions laid over it: moved nodes at their place, their
 * edges redrawn as straight lines from border to border, the canvas grown to hold everything.
 * Positions of nodes no longer in the model are ignored.
 */
export function withPositions(
  layout: LayoutResult,
  edges: readonly DiagramEdge[],
  positions: Positions,
): LayoutResult {
  const moved = new Set(layout.nodes.filter((n) => positions[n.id]).map((n) => n.id));
  if (!moved.size) return layout;
  const nodes = layout.nodes.map((n) =>
    moved.has(n.id) ? { ...n, x: positions[n.id].x, y: positions[n.id].y } : n,
  );
  const boxes = new Map(nodes.map((n) => [n.id, n]));
  const byId = new Map(edges.map((e) => [e.id, e]));
  const paths = layout.edges.map((path) => {
    const edge = byId.get(path.id);
    if (!edge || !(moved.has(edge.from) || moved.has(edge.to))) return path;
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) return path;
    const start = border(from, to.x + to.w / 2, to.y + to.h / 2);
    const end = border(to, from.x + from.w / 2, from.y + from.h / 2);
    return { id: path.id, points: [start, end] };
  });
  let width = layout.width;
  let height = layout.height;
  for (const n of nodes) {
    width = Math.max(width, Math.ceil(n.x + n.w + 24));
    height = Math.max(height, Math.ceil(n.y + n.h + 24));
  }
  // Groups are not drawn for EF models; any frame keeps its place.
  return { ...layout, width, height, nodes, edges: paths };
}

/** Positions of every node of a layout (all of them saved once the user moves one). */
export const positionsOf = (layout: LayoutResult): Record<string, { x: number; y: number }> =>
  Object.fromEntries(layout.nodes.map((n) => [n.id, { x: Math.round(n.x), y: Math.round(n.y) }]));
