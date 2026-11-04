// Exceptions of the structured log viewer (issue #57): the lines of a stack trace (.NET, Node.js,
// Java, Python), each frame with its `file:line` location when it has one, and the folding of the
// framework frames (System., Microsoft., node:internal, node_modules…), as Rider and Visual
// Studio show them: the user's own frames stay visible and clickable. Pure, tested.
import { findLocations, type PathLocation } from '@bestiaire/log-render';

export interface StackLine {
  text: string;
  /** A frame (`at …`, `File "…", line n`). */
  frame: boolean;
  /** Where it points (the last location of the line: the file of the frame). */
  location?: PathLocation;
  /** A frame of the framework or of a library, folded by default. */
  external: boolean;
}

/** A visible line, or a run of folded framework frames (`start`: index of its first line). */
export type StackItem =
  { kind: 'line'; line: StackLine; index: number } | { kind: 'fold'; start: number; count: number };

const FRAME = /^\s*(?:at\s|File "[^"]+", line \d+)/;
const EXTERNAL_FRAME =
  /^\s*at\s+(?:async\s+)?(?:System\.|Microsoft\.|lambda_method|Npgsql\.|Serilog\.|Swashbuckle\.|Castle\.|Grpc\.|Polly\.|node:|process\.|Module\.|Object\.<anonymous>|new Promise|Generator\.|java\.|javax\.|jdk\.|sun\.|org\.springframework\.|org\.apache\.)/;
const EXTERNAL_PATH =
  /(?:^|[\\/])(?:node_modules|internal|site-packages|dist-packages)[\\/]|^node:/;

/** Lines of an exception text, frames recognised. */
export function parseException(text: string): StackLine[] {
  return text.split('\n').map((line) => {
    const text = line.replace(/\r$/, '');
    if (!FRAME.test(text)) return { text, frame: false, external: false };
    const location = findLocations(text).at(-1);
    const external = !location || EXTERNAL_FRAME.test(text) || EXTERNAL_PATH.test(location.path);
    return { text, frame: true, external, ...(location ? { location } : {}) };
  });
}

/**
 * What is shown: every line, except runs of two framework frames or more, folded into one item
 * (`expanded`: nothing is folded).
 */
export function foldStack(lines: readonly StackLine[], expanded = false): StackItem[] {
  const items: StackItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    let end = i;
    while (!expanded && end < lines.length && lines[end].frame && lines[end].external) end++;
    if (end - i >= 2) {
      items.push({ kind: 'fold', start: i, count: end - i });
      i = end - 1;
    } else {
      items.push({ kind: 'line', line: lines[i], index: i });
    }
  }
  return items;
}

/** First line of a message (the table shows one line per event). */
export const firstLine = (text: string) => {
  const end = text.indexOf('\n');
  return end < 0 ? text : text.slice(0, end);
};
