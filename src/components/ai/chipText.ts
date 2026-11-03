import type { Translate } from '../../i18n';
import type { ChipKind } from '../../lib/ai/context';
import { displayPath } from '../../lib/locations';

/** A context chip as text: its kind and its file (`Selection Order.cs 12–20`). */
export function chipText(
  chip: {
    kind: ChipKind;
    path?: string;
    lines?: [number, number];
    title?: string;
    doc?: { source: string; title: string };
  },
  t: Translate,
): string {
  // A document of a plugin (issue #64): `Confluence page: Orders spec`.
  if (chip.kind === 'document')
    return chip.doc ? `${chip.doc.source}: ${chip.doc.title}` : (chip.title ?? '');
  const file = chip.path ? (displayPath(chip.path).split('/').pop() ?? '') : '';
  const kind = t(`ai.context.kinds.${chip.kind}`);
  if (chip.kind === 'file') return file || kind;
  if (chip.kind === 'selection' && chip.lines && chip.lines[1] > chip.lines[0])
    return `${kind} ${file} ${chip.lines[0]}–${chip.lines[1]}`;
  return file ? `${kind} · ${file}` : kind;
}
