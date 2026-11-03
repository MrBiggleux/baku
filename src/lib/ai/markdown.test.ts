import { describe, expect, it } from 'vitest';
import { blocks, inline } from './markdown';

describe('AI answers in Markdown', () => {
  it('reads inline code, emphasis and links', () => {
    expect(inline('Use `Ship()` **now**, *maybe* [docs](https://x.dev)')).toEqual([
      { kind: 'text', text: 'Use ' },
      { kind: 'code', text: 'Ship()' },
      { kind: 'text', text: ' ' },
      { kind: 'strong', text: 'now' },
      { kind: 'text', text: ', ' },
      { kind: 'em', text: 'maybe' },
      { kind: 'text', text: ' ' },
      { kind: 'link', text: 'docs', url: 'https://x.dev' },
    ]);
    expect(inline('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }]);
  });

  it('reads paragraphs, lists, headings, quotes and code, even unclosed', () => {
    const parsed = blocks(
      '# Title\nOne\ntwo\n\n- a\n- b\n  more\n1. c\n> note\n```cs\nvar x = 1;\n',
    );
    expect(parsed.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'quote',
      'code',
    ]);
    expect(parsed[1]).toEqual({ kind: 'paragraph', inline: [{ kind: 'text', text: 'One two' }] });
    expect(parsed[2]).toMatchObject({
      ordered: false,
      items: [[{ text: 'a' }], [{ text: 'b' }, { text: ' ' }, { text: 'more' }]],
    });
    expect(parsed[5]).toEqual({ kind: 'code', language: 'cs', code: 'var x = 1;\n' });
  });
});
