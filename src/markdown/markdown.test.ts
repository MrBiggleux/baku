// Pure parts of the Markdown preview: rendering, anchors, links, scroll synchronisation, and
// the token colours of its code blocks.
import { describe, expect, it } from 'vitest';
import css from '../styles/markdown.css?raw';
import { TOKEN_STYLES } from '../editor/scopes';
import { languageOfFence } from '../editor/languages';
import { setKnownFolders } from '../lib/locations';
import { imageSource, linkTarget, resolvePath } from './links';
import { markdownHeadings, renderMarkdown } from './render';
import { lineOfTop, normalizeAnchors, topOfLine } from './scrollSync';
import { Slugger, slugify } from './slug';

const html = (text: string) =>
  renderMarkdown(text)
    .blocks.map((b) => b.html)
    .join('');

describe('anchors', () => {
  it('are made as on GitHub', () => {
    expect(slugify('Getting started')).toBe('getting-started');
    expect(slugify('What’s new in 1.2?')).toBe('whats-new-in-12');
    expect(slugify('`dotnet ef` & migrations')).toBe('dotnet-ef--migrations');
    expect(slugify('Početna strana')).toBe('početna-strana');
    expect(slugify('🚀 Deploy')).toBe('-deploy');
  });
  it('are unique in a document', () => {
    const slugger = new Slugger();
    expect(['Usage', 'Usage', 'Usage-1', 'Usage'].map((t) => slugger.slug(t))).toEqual([
      'usage',
      'usage-1',
      'usage-1-1',
      'usage-2',
    ]);
  });
});

describe('rendering', () => {
  it('cuts the document into blocks with their source line', () => {
    const { blocks, headings } = renderMarkdown('# Title\n\nSome *text*.\n\n- a\n- b\n');
    expect(blocks.map((b) => b.line)).toEqual([0, 2, 4]);
    expect(blocks[0].html).toBe('<h1 id="title" data-line="0">Title</h1>\n');
    expect(blocks[2].html).toContain('<li data-line="5">b</li>');
    expect(headings).toEqual([{ level: 1, text: 'Title', line: 0, anchor: 'title' }]);
  });
  it('gives the same key to a block moved down', () => {
    const before = renderMarkdown('Para\n\n```cs\nvar x = 1;\n```\n').blocks;
    const after = renderMarkdown('New\n\nlines\n\nPara\n\n```cs\nvar x = 1;\n```\n').blocks;
    expect(after.at(-1)!.key).toBe(before.at(-1)!.key);
    expect(after.at(-1)!.line).toBe(6);
  });
  it('renders GitHub tables, task lists, footnotes and emoji', () => {
    const out = html(
      '| A | B |\n| --- | :-: |\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\nText[^1] :rocket:\n\n[^1]: Note.\n',
    );
    expect(out).toContain('<table data-line="0">');
    expect(out).toContain('<th style="text-align:center">B</th>');
    expect(out).toContain('<ul class="contains-task-list" data-line="4">');
    expect(out).toContain(
      '<li class="task-list-item" data-line="4"><input type="checkbox" class="task-list-item-checkbox" disabled checked> done</li>',
    );
    expect(out).toContain('<input type="checkbox" class="task-list-item-checkbox" disabled> todo');
    expect(out).toContain('href="#fn1"');
    expect(out).toContain('🚀');
    expect(out).toContain('<section class="footnotes">');
  });
  it('turns `> [!NOTE]` into an alert with a translated title', () => {
    const { blocks } = renderMarkdown('> [!WARNING]\n> Never *delete* orders.\n', {
      note: 'Note',
      tip: 'Astuce',
      important: 'Important',
      warning: 'Attention',
      caution: 'Prudence',
    });
    expect(blocks[0].html).toBe(
      '<blockquote class="markdown-alert markdown-alert-warning" data-line="0">\n<p class="markdown-alert-title">Attention</p>\n<p data-line="0">Never <em>delete</em> orders.</p>\n</blockquote>\n',
    );
    expect(blocks[0].raw).toBe(false);
    // Marker alone in its paragraph.
    expect(html('> [!tip]\n>\n> Text\n')).not.toContain('<p data-line="0"></p>');
    // Not an alert.
    expect(html('> [!NOTE] inline\n')).not.toContain('markdown-alert');
  });
  it('marks code blocks and Mermaid diagrams for the preview', () => {
    expect(html('```C#\nvar a = "<b>";\n```\n')).toBe(
      '<pre class="md-code" data-line="0" data-lang="C#"><code>var a = &quot;&lt;b&gt;&quot;;\n</code></pre>\n',
    );
    expect(html('```mermaid\nflowchart LR\n  A --> B\n```\n')).toContain(
      '<div class="md-mermaid" data-line="0"><pre class="md-mermaid-source"><code>flowchart LR\n  A --&gt; B\n</code></pre></div>',
    );
  });
  it('flags the raw HTML of the author', () => {
    const { blocks } = renderMarkdown('<div align="center">x</div>\n\nA <kbd>key</kbd>\n\nplain\n');
    expect(blocks.map((b) => b.raw)).toEqual([true, true, false]);
  });
  it('lists the headings without rendering', () => {
    expect(
      markdownHeadings('Intro\n=====\n\n```\n# not a heading\n```\n\n## Next `step`\n'),
    ).toEqual([
      { level: 1, text: 'Intro', line: 0, anchor: 'intro' },
      { level: 2, text: 'Next step', line: 7, anchor: 'next-step' },
    ]);
  });
});

describe('links and images', () => {
  it('resolve against the document, inside the workspace', () => {
    expect(resolvePath('docs/adr/0001.md', '../architecture.md')).toBe('docs/architecture.md');
    expect(resolvePath('docs/x.md', '/README.md')).toBe('README.md');
    expect(resolvePath('README.md', '../outside.md')).toBeNull();
  });
  it('stay inside an attached folder (issue #38)', () => {
    setKnownFolders([{ id: 'ui', name: 'UI', path: '/front' }]);
    try {
      expect(resolvePath('@ui/docs/a.md', '../README.md')).toBe('@ui/README.md');
      expect(resolvePath('@ui/docs/a.md', '/src/app.ts')).toBe('@ui/src/app.ts');
      expect(resolvePath('@ui/README.md', '../outside.md')).toBeNull();
      expect(linkTarget('@ui/README.md', 'src/main.ts')).toEqual({
        kind: 'file',
        path: '@ui/src/main.ts',
      });
    } finally {
      setKnownFolders([]);
    }
  });
  it('tell what a click does', () => {
    expect(linkTarget('README.md', '#getting-started')).toEqual({
      kind: 'anchor',
      id: 'getting-started',
    });
    expect(linkTarget('README.md', 'https://example.com')).toEqual({
      kind: 'external',
      url: 'https://example.com',
    });
    expect(linkTarget('README.md', 'docs/architecture.md#layers')).toEqual({
      kind: 'file',
      path: 'docs/architecture.md',
      anchor: 'layers',
    });
    expect(linkTarget('docs/a.md', 'my%20file.md')).toEqual({
      kind: 'file',
      path: 'docs/my file.md',
    });
    expect(linkTarget('README.md', 'javascript:alert(1)')).toEqual({ kind: 'none' });
    expect(linkTarget('README.md', 'file:///etc/passwd')).toEqual({ kind: 'none' });
  });
  it('find images', () => {
    expect(imageSource('docs/a.md', 'img/logo.png?raw=1')).toEqual({
      kind: 'file',
      path: 'docs/img/logo.png',
    });
    expect(imageSource('a.md', 'https://x.org/a.png')).toEqual({
      kind: 'url',
      url: 'https://x.org/a.png',
    });
    expect(imageSource('a.md', 'http://x.org/a.png')).toEqual({ kind: 'none' });
  });
});

describe('scroll synchronisation', () => {
  const anchors = normalizeAnchors(
    [
      { line: 10, top: 300 },
      { line: 0, top: 0 },
      { line: 4, top: 100 },
      { line: 4, top: 120 },
      { line: 6, top: 90 },
    ],
    { line: 20, top: 500 },
  );
  it('keeps increasing anchors only', () => {
    expect(anchors).toEqual([
      { line: 0, top: 0 },
      { line: 4, top: 100 },
      { line: 10, top: 300 },
      { line: 20, top: 500 },
    ]);
  });
  it('interpolates both ways', () => {
    expect(topOfLine(anchors, 2)).toBe(50);
    expect(topOfLine(anchors, 7)).toBe(200);
    expect(topOfLine(anchors, 30)).toBe(500);
    expect(lineOfTop(anchors, 200)).toBe(7);
    expect(lineOfTop(anchors, 400)).toBe(15);
    expect(lineOfTop(anchors, topOfLine(anchors, 12.5))).toBeCloseTo(12.5);
  });
});

describe('code blocks', () => {
  it('find the language of a fence', () => {
    const id = (info: string) => languageOfFence(info)?.id;
    expect(id('cs')).toBe('csharp');
    expect(id('C#')).toBe('csharp');
    expect(id('csharp title="Program.cs"')).toBe('csharp');
    expect(id('bash')).toBe('shellscript');
    expect(id('yml')).toBe('yaml');
    expect(id('tsx')).toBe('typescriptreact');
    expect(id('json')).toBe('json');
    expect(id('mermaid')).toBeUndefined();
    expect(id('')).toBeUndefined();
  });
  it('colour every token type with its theme variable', () => {
    for (const [type, style] of Object.entries(TOKEN_STYLES))
      expect(css).toMatch(new RegExp(`\\.tok-${type} \\{[^}]*var\\(--syn-${style.color}\\)`));
  });
});
