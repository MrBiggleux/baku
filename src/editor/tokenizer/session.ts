// Tokenisation of one document in the TextMate worker (issue #41): the lines, the end state of
// each line and which lines still need tokenising, kept in step with the edits of the editor.
// Pure (no TextMate, no worker API): the worker gives it the grammar's `tokenize`, the tests a
// fake one. Modelled on VS Code's `TextMateWorkerTokenizer` and Monaco's
// `TrackingTokenizationStateStore`: an edit marks its lines stale and keeps the old end state of
// the last one, so that tokenising stops as soon as a line ends in the state it had before
// (typing in a line re-tokenises that line only; opening a `/*` re-tokenises what follows).

/** One edit of the model, as Monaco reports it (1-based lines and columns, applied in order). */
export interface LineEdit {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  text: string;
}

/**
 * Tokens of one line: `[start, type, start, type…]`, `start` the UTF-16 offset where a run of
 * one token type begins, `type` its index in `TOKEN_TYPES` (scopes.ts).
 */
export type LineTokens = number[];

/** What the grammar gives for one line from the state at its start. */
export interface Tokenized<S> {
  tokens: LineTokens;
  endState: S;
}

export type Tokenize<S> = (line: string, state: S) => Tokenized<S>;

/** A line tokenised by a slice of work: its 1-based number and its tokens. */
export interface EmittedLine {
  line: number;
  tokens: LineTokens;
}

/** Splits a text into lines the way Monaco does (`\r\n`, `\r` or `\n`). */
export const splitLines = (text: string) => text.split(/\r\n|\r|\n/);

/** `array` with `count` items from `start` replaced by `items`, safe for huge arrays. */
function replaceRange<T>(array: T[], start: number, count: number, items: T[]): T[] {
  if (items.length < 10_000) {
    array.splice(start, count, ...items);
    return array;
  }
  // A spread of more than ~100 000 arguments overflows the stack: rebuilt instead.
  return array.slice(0, start).concat(items, array.slice(start + count));
}

export class TokenizerSession<S> {
  lines: string[];
  /** End state of each line; `null` until tokenised. */
  private states: (S | null)[];
  /** The line needs tokenising (edited, or its start state changed). */
  private stale: boolean[];
  /** First stale line (0-based), `lines.length` when every line is up to date. */
  private firstStale = 0;
  /** Visible lines of the editor (0-based, inclusive), tokenised first. */
  private viewport: { start: number; end: number } | null = null;
  /**
   * The viewport has lines the regular pass has not reached since it changed: they get
   * provisional tokens (from a guessed start state) before the pass reaches them.
   */
  private viewportDirty = false;

  constructor(
    text: string,
    /** Version of the model this text belongs to (Monaco's `getVersionId()`). */
    public version: number,
    private readonly initial: S,
    private readonly equals: (a: S, b: S) => boolean,
  ) {
    this.lines = splitLines(text);
    this.states = new Array<S | null>(this.lines.length).fill(null);
    this.stale = new Array<boolean>(this.lines.length).fill(true);
  }

  /** Every line has its final tokens. */
  get done() {
    return this.firstStale >= this.lines.length && !this.viewportDirty;
  }

  /** Applies the edits of one change event of the model (in order, as Monaco gives them). */
  edit(version: number, edits: readonly LineEdit[]) {
    this.version = version;
    for (const edit of edits) {
      const s = Math.max(0, Math.min(edit.startLine - 1, this.lines.length - 1));
      const e = Math.max(s, Math.min(edit.endLine - 1, this.lines.length - 1));
      const inserted = splitLines(edit.text);
      inserted[0] = this.lines[s].slice(0, edit.startColumn - 1) + inserted[0];
      inserted[inserted.length - 1] += this.lines[e].slice(edit.endColumn - 1);
      const count = inserted.length;
      this.lines = replaceRange(this.lines, s, e - s + 1, inserted);
      // The last new line keeps the old end state of the last replaced one: when it ends in
      // that state again, the lines after it need nothing.
      const states = new Array<S | null>(count).fill(null);
      states[count - 1] = this.states[e];
      this.states = replaceRange(this.states, s, e - s + 1, states);
      this.stale = replaceRange(this.stale, s, e - s + 1, new Array<boolean>(count).fill(true));
      const delta = count - (e - s + 1);
      if (this.firstStale > e) this.firstStale += delta;
      this.firstStale = Math.min(this.firstStale, s);
      if (this.viewport && s <= this.viewport.end && e + 1 >= this.viewport.start)
        this.viewportDirty = true;
    }
  }

  /** Visible lines of the editor (1-based, inclusive). */
  setViewport(startLine: number, endLine: number) {
    const start = Math.max(0, startLine - 1);
    const end = Math.max(start, Math.min(endLine - 1, this.lines.length - 1));
    if (this.viewport?.start === start && this.viewport.end === end) return;
    this.viewport = { start, end };
    this.viewportDirty = true;
  }

  /** Lines `startLine` to `endLine` (1-based, exclusive end) are tokenised again. */
  invalidate(startLine: number, endLine: number) {
    const start = Math.max(0, startLine - 1);
    const end = Math.min(this.lines.length, endLine - 1);
    for (let i = start; i < end; i++) this.stale[i] = true;
    if (start < end) this.firstStale = Math.min(this.firstStale, start);
  }

  /**
   * Tokenises until `timeUp()` says so (checked after each line): first the viewport when the
   * regular pass is still above it (provisional tokens, start state guessed), then the stale
   * lines in order. Returns the lines tokenised, each with its tokens; a line may come twice
   * (provisional, then final), the last one wins.
   */
  work(tokenize: Tokenize<S>, timeUp: () => boolean): EmittedLine[] {
    const out: EmittedLine[] = [];
    const count = this.lines.length;
    const viewport = this.viewport;
    if (this.viewportDirty && viewport) {
      this.viewportDirty = false;
      if (this.firstStale < viewport.start) {
        // Start state: the end of the line above when known (an edit in the viewport while
        // the first pass is still above it), else the grammar's initial state.
        let state = (viewport.start > 0 && this.states[viewport.start - 1]) || this.initial;
        for (let i = viewport.start; i <= viewport.end && i < count; i++) {
          const result = tokenize(this.lines[i], state);
          out.push({ line: i + 1, tokens: result.tokens });
          state = result.endState;
        }
      }
    }
    while (this.firstStale < count) {
      const i = this.firstStale;
      const start = i === 0 ? this.initial : (this.states[i - 1] ?? this.initial);
      const result = tokenize(this.lines[i], start);
      const old = this.states[i];
      this.states[i] = result.endState;
      this.stale[i] = false;
      if (i + 1 < count && !(old && this.equals(old, result.endState))) this.stale[i + 1] = true;
      out.push({ line: i + 1, tokens: result.tokens });
      let next = i + 1;
      while (next < count && !this.stale[next]) next++;
      this.firstStale = next;
      if (timeUp()) break;
    }
    return out;
  }
}

/**
 * Line number of `line` (1-based) once `edits` are applied (in order), or `null` when an edit
 * touched it: tokens computed on an older version of the text still apply to the lines no edit
 * touched, at their new place.
 */
export function mapLine(line: number, edits: readonly LineEdit[]): number | null {
  let current = line;
  for (const edit of edits) {
    if (current < edit.startLine) continue;
    if (current <= edit.endLine) return null;
    current += splitLines(edit.text).length - 1 - (edit.endLine - edit.startLine);
  }
  return current;
}

/**
 * Tokens (Monaco's encoded form: `[start, metadata…]`) of a line after `length` characters
 * were inserted at `offset`: the token around the insertion grows, the next ones move. Gives
 * the editor plausible tokens for a line being typed in until the worker answers.
 */
export function insertIntoTokens(tokens: Uint32Array, offset: number, length: number) {
  const out = new Uint32Array(tokens);
  for (let i = 2; i < out.length; i += 2) if (out[i] > offset) out[i] += length;
  return out;
}

/**
 * Single insertion that turns `before` into `after`: the offset and the length of the inserted
 * text; offset `-1` when it is not one.
 */
export function insertionOf(before: string, after: string): { offset: number; length: number } {
  const length = after.length - before.length;
  if (length <= 0) return { offset: -1, length: 0 };
  let offset = 0;
  while (offset < before.length && before.charCodeAt(offset) === after.charCodeAt(offset)) offset++;
  return after.slice(offset + length) === before.slice(offset)
    ? { offset, length }
    : { offset: -1, length: 0 };
}
