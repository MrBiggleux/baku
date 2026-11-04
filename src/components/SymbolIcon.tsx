// Icon of a symbol of a language server ("go to symbol", issue #41, search everywhere, the
// Outline panel of issue #70), by LSP `SymbolKind`, and Baku's own kinds (`OUTLINE_KINDS`).
import {
  Box,
  Boxes,
  Braces,
  Brackets,
  CircleDot,
  CircleSlash,
  CodeXml,
  Component,
  File,
  Hash,
  Heading,
  KeyRound,
  ListOrdered,
  Package,
  Quote,
  SquareFunction,
  ToggleLeft,
  Type,
  Variable,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { OUTLINE_KINDS } from '../lib/outline';

/** LSP `SymbolKind` (1-based) → icon. */
const ICONS: Record<number, LucideIcon> = {
  1: File,
  2: Package,
  3: Braces,
  4: Package,
  5: Box,
  6: SquareFunction,
  7: Wrench,
  8: Variable,
  9: SquareFunction,
  10: ListOrdered,
  11: Component,
  12: SquareFunction,
  13: Variable,
  14: Hash,
  15: Quote,
  16: Hash,
  17: ToggleLeft,
  18: Brackets,
  19: Braces,
  20: KeyRound,
  21: CircleSlash,
  22: Hash,
  23: Boxes,
  24: Zap,
  26: Type,
  [OUTLINE_KINDS.heading]: Heading,
  [OUTLINE_KINDS.element]: CodeXml,
};

export function SymbolIcon({ kind }: { kind: number }) {
  const Icon = ICONS[kind] ?? CircleDot;
  return <Icon size={15} />;
}
