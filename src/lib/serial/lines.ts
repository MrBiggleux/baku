// What a serial port sends, as the monitor shows it (ADR 0019, E-M2): bytes cut into lines at
// `\n` (a UTF-8 sequence never contains that byte, so a line always decodes whole), each with
// the time of its first byte; the last line stays open until its end comes. A line without an
// end is cut at `MAX_LINE_BYTES` (a binary stream). The bytes are kept for the hex view.
// The plotter reads numeric lines in the Arduino format: values separated by commas, tabs or
// spaces, each one bare or `label:value`.

/** Lines kept per port: the oldest are dropped beyond (a board printing for hours). */
export const MAX_LINES = 50_000;
/** A line longer than this is cut (no end of line: a binary protocol). */
export const MAX_LINE_BYTES = 4096;
/** Samples kept for the plotter. */
export const MAX_SAMPLES = 2_000;

export interface SerialLine {
  /** Time of its first byte (ms since the epoch). */
  at: number;
  bytes: Uint8Array;
  /** Decoded text, without its line ending. */
  text: string;
  /** Typed in the monitor and sent to the board (an echo, not read from the port). */
  sent?: boolean;
}

/** A sample of the plotter: the values of one line, by label. */
export interface Sample {
  at: number;
  values: Record<string, number>;
}

const decoder = new TextDecoder('utf-8', { fatal: false });

/** The text of a line's bytes, without `\r\n`, `\n` or `\r` at the end. */
export function lineText(bytes: Uint8Array): string {
  let end = bytes.length;
  while (end > 0 && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end--;
  return decoder.decode(bytes.subarray(0, end));
}

/** Bytes of a base64 string (the engine's `data`). */
export function fromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** `48 65 6C 6C 6F 0D 0A`. */
export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (i) out += ' ';
    out += bytes[i].toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

/** Text with control characters shown (the hex view's right column): `.` for non-printable. */
export function printable(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.';
  return out;
}

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

/**
 * Values of a plot line (`temperature:21.5,humidity:48`, `12 34 56`, `rssi:-61 heap:182000`),
 * or `null` when any token is not a number: a message, a log line. Bare values are named
 * `1`, `2`… by their position, as Arduino IDE's plotter does.
 */
export function parsePlotLine(text: string): Record<string, number> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const tokens = trimmed.split(/[,\t ]+/).filter(Boolean);
  const values: Record<string, number> = {};
  let position = 0;
  for (const token of tokens) {
    position++;
    const colon = token.lastIndexOf(':');
    const label = colon > 0 ? token.slice(0, colon) : String(position);
    const raw = colon > 0 ? token.slice(colon + 1) : token;
    if (!NUMBER.test(raw)) return null;
    values[label] = Number(raw);
  }
  return values;
}

/** Bytes to send for a typed line: the text, then the chosen line ending. */
export type LineEnding = 'none' | 'lf' | 'cr' | 'crlf';
const ENDINGS: Record<LineEnding, string> = { none: '', lf: '\n', cr: '\r', crlf: '\r\n' };
export const encodeSend = (text: string, ending: LineEnding) =>
  Array.from(new TextEncoder().encode(text + ENDINGS[ending]));

/** Bytes of a hex string typed in hex mode (`0D 0A`, `0x41,0x42`, `48656C`); `null` when invalid. */
export function parseHex(text: string): number[] | null {
  const tokens = text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((t) => t.replace(/^0x/i, ''));
  if (!tokens.length) return null;
  const bytes: number[] = [];
  for (const token of tokens) {
    // `48656C`: pairs written together; a longer token must have whole pairs.
    if (!/^[0-9a-f]+$/i.test(token) || (token.length > 2 && token.length % 2)) return null;
    for (let i = 0; i < token.length; i += 2) bytes.push(parseInt(token.slice(i, i + 2), 16));
  }
  return bytes;
}

/**
 * Lines of a port. Mutable (thousands of lines a second must not copy arrays): the monitor
 * re-renders on `version`, bumped by every change.
 */
export class LineBuffer {
  lines: SerialLine[] = [];
  samples: Sample[] = [];
  /** Labels of the plotter, in their order of appearance. */
  labels: string[] = [];
  /** Lines dropped at the start (beyond `MAX_LINES`). */
  dropped = 0;
  version = 0;
  /** Bytes of the open line (no end yet). */
  private open: number[] | null = null;
  private openAt = 0;

  /** Appends what was read; returns the lines completed by it (the logs source's input). */
  push(bytes: Uint8Array, at: number): SerialLine[] {
    const completed: SerialLine[] = [];
    for (const byte of bytes) {
      if (!this.open) {
        this.open = [];
        this.openAt = at;
      }
      this.open.push(byte);
      if (byte === 0x0a || this.open.length >= MAX_LINE_BYTES) {
        completed.push(this.close());
      }
    }
    this.syncOpen();
    this.trim();
    this.version++;
    return completed;
  }

  /** A line sent from the monitor, shown in the flow (between two received lines). */
  pushSent(text: string, at: number) {
    // An open received line stays below: the echo comes before its end.
    const open = this.open ? this.lines.pop() : undefined;
    this.lines.push({ at, bytes: new TextEncoder().encode(text), text, sent: true });
    if (open) this.lines.push(open);
    this.trim();
    this.version++;
  }

  clear() {
    this.lines = [];
    this.samples = [];
    this.labels = [];
    this.dropped = 0;
    this.open = null;
    this.shownOpen = false;
    this.version++;
  }

  /** Ends the open line (the port closed). */
  flush() {
    if (this.open) {
      this.open = null;
      this.shownOpen = false;
      this.version++;
    }
  }

  private close(): SerialLine {
    const bytes = Uint8Array.from(this.open ?? []);
    const line: SerialLine = { at: this.openAt, bytes, text: lineText(bytes) };
    // The open line was shown already: it becomes this complete one.
    if (this.shownOpen) this.lines[this.lines.length - 1] = line;
    else this.lines.push(line);
    this.shownOpen = false;
    this.open = null;
    const values = parsePlotLine(line.text);
    if (values) {
      for (const label of Object.keys(values))
        if (!this.labels.includes(label)) this.labels.push(label);
      this.samples.push({ at: line.at, values });
      if (this.samples.length > MAX_SAMPLES)
        this.samples.splice(0, this.samples.length - MAX_SAMPLES);
    }
    return line;
  }

  /** Whether the last entry of `lines` is the open line. */
  private shownOpen = false;

  private syncOpen() {
    if (!this.open) return;
    const bytes = Uint8Array.from(this.open);
    const line: SerialLine = { at: this.openAt, bytes, text: lineText(bytes) };
    if (this.shownOpen) this.lines[this.lines.length - 1] = line;
    else {
      this.lines.push(line);
      this.shownOpen = true;
    }
  }

  private trim() {
    const extra = this.lines.length - MAX_LINES;
    if (extra > 0) {
      this.lines.splice(0, extra);
      this.dropped += extra;
    }
  }
}
