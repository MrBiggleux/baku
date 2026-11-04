// Diagrams (issue #54): the graph every diagram is drawn from (projects, classes, usages), pure
// data shared by the builders (projects.ts, classes.ts, usages.ts), the layout worker
// (layout.ts), the viewer (components/diagrams/) and the exports (export.ts).

export type DiagramKind = 'projects' | 'classes' | 'usages';

/** A place in the workspace of a tab (1-based line and column), opened by `openLocation`. */
export interface Place {
  path: string;
  line: number;
  column: number;
}

export type NodeKind =
  // Project dependencies.
  | 'project'
  | 'external-project'
  | 'nuget'
  | 'npm'
  | 'folder'
  // Classes.
  | 'class'
  | 'interface'
  | 'struct'
  | 'record'
  | 'enum'
  | 'external-type'
  // Entity Framework models (ADR 0018): an entity type (owned, keyless, view in its badges).
  | 'entity'
  // Usages.
  | 'method'
  | 'constructor'
  | 'property'
  | 'field'
  | 'function'
  | 'reference';

export type Visibility = 'public' | 'protected' | 'internal' | 'private';

export interface Member {
  name: string;
  kind: 'field' | 'property' | 'method' | 'constructor' | 'event' | 'enum-member' | 'constant';
  /** Field or property type, return type of a method. */
  type?: string;
  /** Parameters of a method, as written (`Guid customerId, int quantity`). */
  params?: string;
  visibility?: Visibility;
  isStatic?: boolean;
  isAbstract?: boolean;
  /** Short marks after the member (`PK`, `FK` of an entity's property). */
  tags?: string[];
  place?: Place;
}

export interface DiagramNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Second line: target frameworks, namespace, containing type. */
  detail?: string;
  /** Short marks shown on the node (`Exe`, `abstract`, `static`…). */
  badges?: string[];
  /** Innermost group (solution folder, type, project). */
  group?: string;
  members?: Member[];
  place?: Place;
  /** Part of a dependency cycle (projects). */
  cyclic?: boolean;
  /** Usages: the node can be expanded (its callers, its callees) — not fetched yet. */
  expandable?: { incoming: boolean; outgoing: boolean };
  /** The diagram's subject (the symbol of a usage diagram, the types asked for). */
  root?: boolean;
  /** Outside the filter, kept because a shown node depends on it (drawn faded). */
  context?: boolean;
  /** Folded group: stands for `count` nodes (big graphs, `clusterGraph`). */
  folded?: { group: string; count: number };
}

export type EdgeKind =
  'reference' | 'package' | 'inherits' | 'implements' | 'association' | 'calls' | 'references';

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  /** Version of a package, member of an association, number of calls. */
  label?: string;
  /** Association to a collection (`*` end). */
  many?: boolean;
  /** Where the relation is written (call sites, the base list, the property). */
  places?: Place[];
  /** Part of a dependency cycle. */
  cyclic?: boolean;
}

export interface DiagramGroup {
  id: string;
  label: string;
  /** Enclosing group (a type inside its project). */
  parent?: string;
  kind: 'solution-folder' | 'project' | 'type' | 'namespace' | 'packages';
}

export interface DiagramGraph {
  kind: DiagramKind;
  title: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
  /** Cycles found (node ids, in order: a → b → … → a). */
  cycles?: string[][];
  /** Some data could not be read (`diagrams.partial` message): the graph is incomplete. */
  partial?: boolean;
}

export const emptyGraph = (kind: DiagramKind, title: string): DiagramGraph => ({
  kind,
  title,
  nodes: [],
  edges: [],
  groups: [],
});

/** Workspace-relative path of a place to show (attached folders keep their `@<id>/` prefix). */
export const placeText = (place: Place) => `${place.path}:${place.line}`;
