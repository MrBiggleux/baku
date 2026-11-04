// Texts of the coverage views (issue #77): percentages, line ranges, the place of a file.
import { lineStatus, type FileCoverage, type LineStatus } from '@bestiaire/coverage';

/** `0.8333` → `83.3 %` in the locale; `null` (nothing to measure) → `—`. */
export function formatPercent(rate: number | null, locale: string): string {
  if (rate === null) return '—';
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
    minimumFractionDigits: rate === 1 || rate === 0 ? 0 : 1,
  }).format(Math.floor(rate * 1000) / 1000);
}

/** `[10, 11, 22, 26, 27, 28]` → `10–11, 22, 26–28` (sorted numbers). */
export function lineRanges(lines: readonly number[]): string {
  const parts: string[] = [];
  let start = -1;
  let end = -1;
  const flush = () => {
    if (start < 0) return;
    parts.push(start === end ? `${start}` : `${start}–${end}`);
  };
  for (const line of lines) {
    if (line === end + 1 && start >= 0) end = line;
    else {
      flush();
      start = line;
      end = line;
    }
  }
  flush();
  return parts.join(', ');
}

/** Lines of a file in a state (`uncovered`, `partial`), in order. */
export const linesWith = (file: FileCoverage, status: LineStatus): number[] =>
  file.lines.filter((line) => lineStatus(line) === status).map((line) => line.line);

/** Last part of a path, and its folder (`src/App/A.cs` → `A.cs`, `src/App`). */
export function splitPath(path: string): { name: string; folder: string } {
  const at = path.lastIndexOf('/');
  return at < 0
    ? { name: path, folder: '' }
    : { name: path.slice(at + 1), folder: path.slice(0, at) };
}
