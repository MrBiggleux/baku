// Helpers of the scratch results (DumpView.tsx): the text of a node in one cell, a grid as
// tab-separated values (copied, pasted into a spreadsheet) or CSV, the stack frames of an
// exception with their location. Pure and tested (dump.test.ts).
import type { DumpNode } from '../types';

/** A short text for a node shown collapsed (`List<Order> (3)`, `Order`, `null`). */
export function summary(node: DumpNode): string {
  switch (node.k) {
    case 'null':
      return 'null';
    case 's':
      return node.v;
    case 'l':
      return `${node.t} (${node.count}${node.more ? '+' : ''})`;
    case 'x':
      return `${node.t}: ${node.message}`;
    default:
      return node.t;
  }
}

/** Does a numeric column align right (numbers, dates)? */
export const isNumeric = (node: DumpNode) =>
  node.k === 's' &&
  /^(U?Int\d+|S?Byte|Decimal|Double|Single|Half|U?Int128|Int16|UInt16|long|int|decimal)$/i.test(
    node.t,
  );

const cellText = (node: DumpNode) =>
  node.k === 's' ? node.v : node.k === 'null' ? '' : summary(node);

/** A grid as text: tab-separated (`tsv`) or CSV with quotes where needed. */
export function gridText(node: DumpNode, format: 'tsv' | 'csv'): string {
  if (node.k !== 'l' || !node.cols || !node.rows) return summary(node);
  const quote = (text: string) =>
    format === 'tsv'
      ? text.replace(/[\t\r\n]+/g, ' ')
      : /[",\r\n]/.test(text)
        ? `"${text.replace(/"/g, '""')}"`
        : text;
  const separator = format === 'tsv' ? '\t' : ',';
  return [node.cols, ...node.rows.map((row) => row.map(cellText))]
    .map((row) => row.map(quote).join(separator))
    .join('\n');
}

export interface StackFrame {
  text: string;
  /** Source file and 1-based line, when the frame has them. */
  file?: string;
  line?: number;
}

/**
 * The lines of a .NET stack trace (`at X.Y() in C:\src\Order.cs:line 42`, localised `in` and
 * `line` words included), with the location of those that have one.
 */
export function stackFrames(stack: string): StackFrame[] {
  return stack.split(/\r?\n/).map((text) => {
    const m = /\s(?:in|dans|в|u)\s+(.+?):(?:line|ligne|строка|linija|red)\s+(\d+)\s*$/.exec(text);
    return m ? { text, file: m[1], line: Number(m[2]) } : { text };
  });
}
