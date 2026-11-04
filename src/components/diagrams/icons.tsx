// Icons of the diagram nodes (issue #54), by kind; colours from the palette (diagrams.css).
import {
  Box,
  Boxes,
  Component,
  FileCode,
  Folder,
  FolderTree,
  ListOrdered,
  Package,
  PackageOpen,
  SquareFunction,
  Table2,
  Variable,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { NodeKind } from '../../lib/diagrams/model';

const ICONS: Record<NodeKind, LucideIcon> = {
  project: Boxes,
  'external-project': Boxes,
  nuget: Package,
  npm: PackageOpen,
  folder: Folder,
  class: Box,
  interface: Component,
  struct: Box,
  record: Box,
  enum: ListOrdered,
  'external-type': Box,
  entity: Table2,
  method: SquareFunction,
  constructor: SquareFunction,
  property: Wrench,
  field: Variable,
  function: SquareFunction,
  reference: FileCode,
};

export function DiagramNodeIcon({ kind, size = 13 }: { kind: NodeKind; size?: number }) {
  const Icon = ICONS[kind] ?? FolderTree;
  return <Icon size={size} className={`dg-icon dg-icon-${kind}`} aria-hidden />;
}
