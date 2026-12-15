// Flex grows of the cells of the editor grid (EditorArea's `GridLine`), apart from the editors
// store: only the editor area, loaded with `React.lazy`, needs them.

/**
 * Flex grows of the cells of a line (pure, tested): their weights scaled to add up to the
 * number of cells. Weights are relative and a closed group leaves the others' as they were;
 * used as is, grows adding up to less than 1 would fill only that part of the line (CSS).
 */
export function flexShares(
  keys: readonly string[],
  weights: Readonly<Record<string, number>> | undefined,
): number[] {
  const raw = keys.map((key) => {
    const weight = weights?.[key];
    return weight !== undefined && Number.isFinite(weight) && weight > 0 ? weight : 1;
  });
  const total = raw.reduce((sum, weight) => sum + weight, 0);
  return raw.map((weight) => (weight * keys.length) / total);
}
