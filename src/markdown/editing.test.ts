// Markdown editing helpers and diagnostics (issue #74): lists, tables, link completion, pasted
// images, broken links, markdownlint's configuration and the exported HTML's stylesheet.
import { lint } from 'markdownlint/sync';
import { describe, expect, it } from 'vitest';
import {
  brokenLinks,
  continueList,
  documentLinks,
  findTable,
  formatTable,
  headingAnchors,
  linkContext,
  pastedImagePath,
  relativeLink,
  splitRow,
} from './editing';
import { EXPORT_CSS } from './exportHtml';
import { DEFAULT_LINT_CONFIG, parseLintConfig } from './lint';

describe('lists', () => {
  it('continue bullets, numbers, tasks and quotes after their marker', () => {
    expect(continueList('- milk', 7)).toEqual({ kind: 'insert', text: '- ' });
    expect(continueList('  * eggs', 9)).toEqual({ kind: 'insert', text: '  * ' });
    expect(continueList('9. nine', 8)).toEqual({ kind: 'insert', text: '10. ' });
    expect(continueList('1) one', 7)).toEqual({ kind: 'insert', text: '2) ' });
    expect(continueList('- [x] done', 11)).toEqual({ kind: 'insert', text: '- [ ] ' });
    expect(continueList('> quoted', 9)).toEqual({ kind: 'insert', text: '> ' });
  });

  it('end on an empty item, and leave other lines to Enter', () => {
    expect(continueList('- ', 3)).toEqual({ kind: 'end', from: 1 });
    expect(continueList('    - [ ] ', 11)).toEqual({ kind: 'end', from: 5 });
    expect(continueList('> ', 3)).toEqual({ kind: 'end', from: 1 });
    expect(continueList('- milk', 1)).toBeNull();
    expect(continueList('plain text', 5)).toBeNull();
    expect(continueList('-not a list', 5)).toBeNull();
  });
});

describe('tables', () => {
  const doc = [
    'Intro',
    '| Name | Price |',
    '|:--|--:|',
    '| Tea | 3 |',
    '| Coffee `a|b` | 12 |',
    '',
  ];

  it('are found around the cursor, with their delimiter row', () => {
    expect(findTable(doc, 3)).toEqual([1, 4]);
    expect(findTable(doc, 0)).toBeNull();
    expect(findTable(['a | b', 'c | d'], 0)).toBeNull();
  });

  it('are aligned, alignments and pipes in code kept', () => {
    expect(splitRow('| Coffee `a|b` | 12 |')).toEqual(['Coffee `a|b`', '12']);
    expect(formatTable(doc.slice(1, 5))).toEqual([
      '| Name         | Price |',
      '| :----------- | ----: |',
      '| Tea          |     3 |',
      '| Coffee `a|b` |    12 |',
    ]);
    expect(formatTable(['a|b', '-|:-:', '1'])).toEqual([
      '| a   |  b  |',
      '| --- | :-: |',
      '| 1   |     |',
    ]);
  });
});

describe('links', () => {
  it('know what is typed in a target', () => {
    expect(linkContext('See [the docs](docs/ar')).toEqual({ kind: 'path', typed: 'docs/ar' });
    expect(linkContext('![logo](')).toEqual({ kind: 'path', typed: '' });
    expect(linkContext('[up](#get')).toEqual({ kind: 'anchor', file: null, typed: 'get' });
    expect(linkContext('[x](../README.md#ro')).toEqual({
      kind: 'anchor',
      file: '../README.md',
      typed: 'ro',
    });
    expect(linkContext('[ref]: docs/')).toEqual({ kind: 'path', typed: 'docs/' });
    expect(linkContext('[web](https://')).toBeNull();
    expect(linkContext('no link here')).toBeNull();
  });

  it('are made relative, and pasted images go to assets/', () => {
    expect(relativeLink('docs/guide/a.md', 'docs/images/b.png')).toBe('../images/b.png');
    expect(relativeLink('README.md', 'docs/a b.md')).toBe('<docs/a b.md>');
    expect(relativeLink('docs/a.md', 'docs/b.md')).toBe('b.md');
    expect(pastedImagePath('docs/My Guide.md', 'png', new Date('2026-11-03T09:30:12Z'))).toBe(
      'docs/assets/my-guide-20261103-093012.png',
    );
  });

  it('are listed outside code, with the place of their target', () => {
    const text = [
      '[a](docs/a.md) and `[not](x.md)` and ![img](<images/b c.png> "title")',
      '```',
      '[in code](y.md)',
      '```',
      '[ref]: #intro',
      '[^note]: A footnote, not a link.',
    ].join('\n');
    const links = documentLinks(text);
    expect(links.map((l) => [l.line, l.target, l.image])).toEqual([
      [1, 'docs/a.md', false],
      [1, 'images/b c.png', true],
      [5, '#intro', false],
    ]);
    expect(text.split('\n')[0].slice(links[1].start - 1, links[1].end - 1)).toBe('images/b c.png');
  });

  it('report missing files and anchors', async () => {
    const files = new Set(['docs/a.md', 'README.md']);
    const links = documentLinks(
      '[ok](docs/a.md#usage) [gone](docs/gone.md) [bad](docs/a.md#nope) [self](#intro) [x](#none) [web](https://x.test)',
    );
    const broken = await brokenLinks(
      links,
      'README.md',
      new Set(['intro']),
      async (path) => files.has(path),
      async (path) => (path === 'docs/a.md' ? new Set(['usage']) : null),
    );
    expect(broken.map((b) => [b.reason, b.subject])).toEqual([
      ['file', 'docs/gone.md'],
      ['anchor', 'nope'],
      ['anchor', 'none'],
    ]);
  });
});

describe('markdownlint', () => {
  it('reads a configuration with comments, and leaves the line length alone by default', () => {
    expect(parseLintConfig('{ // all\n "default": true, "MD041": false /* c */ }')).toEqual({
      default: true,
      MD041: false,
    });
    expect(parseLintConfig('[1]')).toBeNull();
    expect(parseLintConfig('{ oops')).toBeNull();
    const text = `# Title\n\n${'word '.repeat(40)}\n\n* item\n- item  \n`;
    const issues = lint({ strings: { doc: text }, config: DEFAULT_LINT_CONFIG }).doc;
    const rules = issues.map((i) => i.ruleNames[0]);
    expect(rules).not.toContain('MD013');
    expect(rules).toContain('MD004');
    expect(rules).toContain('MD009');
  });

  it('the exported document follows the system colours, never a colour of its own', () => {
    expect(EXPORT_CSS).toContain('color-scheme: light dark');
    expect(EXPORT_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});

describe('heading anchors', () => {
  it('are those of the preview, without the parser', async () => {
    const { markdownHeadings } = await import('./render');
    const text =
      '# Getting *started*\n\n```\n# not a heading\n```\n\nUsage\n=====\n\n## Usage ##\n\n### [Link](x.md) `code`\n\nTitle two\n---\n';
    expect(headingAnchors(text)).toEqual(markdownHeadings(text).map((h) => h.anchor));
  });
});
