// Code lenses of the language servers (lspConvert.ts): references and implementations.
import { describe, expect, it } from 'vitest';
import { lensAction, toCodeLenses } from './lspConvert';
describe('code lenses', () => {
  it('reads the lenses and the actions of resolved ones', () => {
    const lenses = toCodeLenses([
      {
        range: { start: { line: 2, character: 20 }, end: { line: 2, character: 27 } },
        data: { i: 0 },
      },
      { nothing: true },
    ]);
    expect(lenses).toHaveLength(1);
    expect(lenses[0].range).toEqual({
      startLineNumber: 3,
      startColumn: 21,
      endLineNumber: 3,
      endColumn: 28,
    });
    expect(
      lensAction({ command: { title: '3 references', command: 'roslyn.client.peekReferences' } }),
    ).toEqual({ kind: 'references', count: 3, title: '3 references' });
    expect(
      lensAction({
        command: { title: '1 implementation', command: 'rust-analyzer.showReferences' },
      }),
    ).toEqual({ kind: 'implementations', count: 1, title: '1 implementation' });
    expect(
      lensAction({ command: { title: '▶︎ Run', command: 'rust-analyzer.runSingle' } }),
    ).toBeNull();
    expect(lensAction({ range: {} })).toBeNull();
  });
});
