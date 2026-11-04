// Scroll synchronisation of the Markdown split view, both ways, by source lines: each block of
// the preview carries the line where it starts (`data-line`, render.ts); between two blocks the
// position is interpolated. Pure, tested; the preview measures the anchors.

/** A block of the preview: its first source line (0-based) and its top in the preview (px). */
export interface LineAnchor {
  line: number;
  top: number;
}

/**
 * Anchors usable for interpolation: sorted by line, lines and tops strictly increasing (a list
 * and its first item start on the same line: the first one wins), ended by `end` (the line
 * count and the scroll height of the preview).
 */
export function normalizeAnchors(anchors: readonly LineAnchor[], end: LineAnchor): LineAnchor[] {
  const sorted = [...anchors].sort((a, b) => a.line - b.line || a.top - b.top);
  const out: LineAnchor[] = [{ line: 0, top: 0 }];
  for (const anchor of [...sorted, end]) {
    const last = out[out.length - 1];
    if (anchor.line <= last.line) continue;
    if (anchor.top <= last.top) continue;
    out.push(anchor);
  }
  return out;
}

/** Index of the last anchor whose `key` is ≤ value (binary search; 0 when none). */
function lastAtOrBefore(anchors: readonly LineAnchor[], value: number, key: keyof LineAnchor) {
  let low = 0;
  let high = anchors.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (anchors[mid][key] <= value) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Preview position (px) of a 0-based fractional source line. */
export function topOfLine(anchors: readonly LineAnchor[], line: number): number {
  if (!anchors.length) return 0;
  const i = lastAtOrBefore(anchors, line, 'line');
  const a = anchors[i];
  const b = anchors[i + 1];
  if (!b) return a.top;
  return a.top + ((line - a.line) / (b.line - a.line)) * (b.top - a.top);
}

/** Source line (0-based, fractional) at a preview position (px). */
export function lineOfTop(anchors: readonly LineAnchor[], top: number): number {
  if (!anchors.length) return 0;
  const i = lastAtOrBefore(anchors, top, 'top');
  const a = anchors[i];
  const b = anchors[i + 1];
  if (!b) return a.line;
  return a.line + ((top - a.top) / (b.top - a.top)) * (b.line - a.line);
}
