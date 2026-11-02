// Tokenisation of a document in the TextMate worker (session.ts), with a fake grammar: a line
// is a comment from `/*` to `*/`, which may span lines, so the end state of a line matters.
import { describe, expect, it } from 'vitest';
import {
  insertIntoTokens,
  insertionOf,
  mapLine,
  splitLines,
  TokenizerSession,
  type Tokenize,
} from './session';

type State = 'code' | 'comment';

const calls: string[] = [];
/** Type 1: code, 2: comment; one run per line (enough to check what is sent). */
const tokenize: Tokenize<State> = (line, state) => {
  calls.push(line);
  let inComment = state === 'comment';
  if (line.includes('/*')) inComment = true;
  const type = inComment ? 2 : 1;
  if (line.includes('*/')) inComment = false;
  return { tokens: [0, type], endState: inComment ? 'comment' : 'code' };
};

const session = (text: string) => new TokenizerSession<State>(text, 1, 'code', (a, b) => a === b);
const run = (s: TokenizerSession<State>) => {
  calls.length = 0;
  return s.work(tokenize, () => false);
};
const types = (lines: { line: number; tokens: number[] }[]) =>
  Object.fromEntries(lines.map((l) => [l.line, l.tokens[1]]));

describe('TextMate worker session', () => {
  it('tokenises every line once, in order', () => {
    const s = session('a\nb\nc');
    expect(run(s).map((l) => l.line)).toEqual([1, 2, 3]);
    expect(s.done).toBe(true);
    expect(run(s)).toEqual([]);
  });

  it('re-tokenises an edited line only when its end state does not change', () => {
    const s = session('a\nb\nc\nd');
    run(s);
    s.edit(2, [{ startLine: 2, startColumn: 2, endLine: 2, endColumn: 2, text: 'x' }]);
    expect(run(s).map((l) => l.line)).toEqual([2]);
    expect(calls).toEqual(['bx']);
    expect(s.version).toBe(2);
  });

  it('follows a changed end state to the lines after it, and stops where states agree', () => {
    const s = session('a\nb\nc */\nd');
    run(s);
    s.edit(2, [{ startLine: 1, startColumn: 1, endLine: 1, endColumn: 1, text: '/* ' }]);
    const lines = run(s);
    expect(types(lines)).toEqual({ 1: 2, 2: 2, 3: 2 });
    // Line 4 ends in the state it had: not tokenised again.
    expect(calls).toEqual(['/* a', 'b', 'c */']);
  });

  it('inserts and removes lines', () => {
    const s = session('a\nb\nc');
    run(s);
    s.edit(2, [{ startLine: 1, startColumn: 2, endLine: 1, endColumn: 2, text: '\nx\ny' }]);
    expect(s.lines).toEqual(['a', 'x', 'y', 'b', 'c']);
    expect(run(s).map((l) => l.line)).toEqual([1, 2, 3]);
    s.edit(3, [{ startLine: 1, startColumn: 2, endLine: 4, endColumn: 1, text: '' }]);
    expect(s.lines).toEqual(['ab', 'c']);
    expect(run(s).map((l) => l.line)).toEqual([1]);
  });

  it('gives the viewport provisional tokens while the first pass is above it', () => {
    const s = session(Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n'));
    s.setViewport(50, 52);
    let budget = 3;
    const first = s.work(tokenize, () => --budget <= 0);
    expect(first.map((l) => l.line)).toEqual([50, 51, 52, 1, 2, 3]);
    // The regular pass then reaches the viewport and sends final tokens.
    const rest = s.work(tokenize, () => false);
    expect(rest.some((l) => l.line === 50)).toBe(true);
    expect(s.done).toBe(true);
  });

  it('invalidates a range of lines', () => {
    const s = session('a\nb\nc\nd');
    run(s);
    s.invalidate(2, 4);
    expect(run(s).map((l) => l.line)).toEqual([2, 3]);
  });

  it('stops a slice when the time is up', () => {
    const s = session('a\nb\nc');
    const lines = s.work(tokenize, () => true);
    expect(lines.map((l) => l.line)).toEqual([1]);
    expect(s.done).toBe(false);
  });
});

describe('late tokens', () => {
  it('maps a line through later edits, or drops it when they touched it', () => {
    const insert = { startLine: 3, startColumn: 1, endLine: 3, endColumn: 1, text: 'a\nb\n' };
    expect(mapLine(2, [insert])).toBe(2);
    expect(mapLine(3, [insert])).toBeNull();
    expect(mapLine(5, [insert])).toBe(7);
    const remove = { startLine: 1, startColumn: 1, endLine: 3, endColumn: 1, text: '' };
    expect(mapLine(7, [insert, remove])).toBe(7);
  });

  it('splits lines as Monaco does', () => {
    expect(splitLines('a\r\nb\rc\nd')).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('tokens of a line being typed in', () => {
  it('finds a single insertion', () => {
    expect(insertionOf('abc', 'abXc')).toEqual({ offset: 2, length: 1 });
    expect(insertionOf('abc', 'Xabc')).toEqual({ offset: 0, length: 1 });
    expect(insertionOf('abc', 'abcde')).toEqual({ offset: 3, length: 2 });
    expect(insertionOf('abc', 'aXbYc').offset).toBe(-1);
    expect(insertionOf('abc', 'ab').offset).toBe(-1);
  });

  it('grows the token around the insertion and moves the next ones', () => {
    // Tokens at 0 (meta 7) and 4 (meta 9); 2 characters inserted at 2, then at 4.
    expect([...insertIntoTokens(new Uint32Array([0, 7, 4, 9]), 2, 2)]).toEqual([0, 7, 6, 9]);
    expect([...insertIntoTokens(new Uint32Array([0, 7, 4, 9]), 4, 2)]).toEqual([0, 7, 4, 9]);
  });
});
