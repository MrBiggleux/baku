// Icon of a symbol of a language server ("go to symbol", issue #41), by LSP `SymbolKind`.
import {
  Box,
  Boxes,
  Braces,
  Brackets,
  CircleDot,
  Component,
  File,
  Hash,
  KeyRound,
  ListOrdered,
  Package,
  SquareFunction,
  Type,
  Variable,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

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
  18: Brackets,
  19: Braces,
  20: KeyRound,
  22: Hash,
  23: Boxes,
  24: Zap,
  26: Type,
};

export function SymbolIcon({ kind }: { kind: number }) {
  const Icon = ICONS[kind] ?? CircleDot;
  return <Icon size={15} />;
}
