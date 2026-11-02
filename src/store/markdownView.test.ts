import { describe, expect, it } from 'vitest';
import { isMarkdownPath, MAX_REMEMBERED, rememberMode } from './markdownView';

describe('Markdown view modes', () => {
  it('recognises Markdown documents', () => {
    expect(isMarkdownPath('README.md')).toBe(true);
    expect(isMarkdownPath('docs/Guide.MARKDOWN')).toBe(true);
    expect(isMarkdownPath('notes.mdx')).toBe(false);
    expect(isMarkdownPath('Program.cs')).toBe(false);
  });
  it('remembers the latest choices, the default one not stored', () => {
    let modes = rememberMode({}, '/a.md', 'split');
    modes = rememberMode(modes, '/b.md', 'preview');
    modes = rememberMode(modes, '/a.md', 'preview');
    expect(Object.entries(modes)).toEqual([
      ['/b.md', 'preview'],
      ['/a.md', 'preview'],
    ]);
    expect(rememberMode(modes, '/b.md', 'editor')).toEqual({ '/a.md': 'preview' });
  });
  it('forgets the oldest documents beyond the limit', () => {
    let modes = {};
    for (let i = 0; i <= MAX_REMEMBERED; i++) modes = rememberMode(modes, `/${i}.md`, 'split');
    expect(Object.keys(modes)).toHaveLength(MAX_REMEMBERED);
    expect(modes).not.toHaveProperty('/0.md');
    expect(modes).toHaveProperty(`/${MAX_REMEMBERED}.md`);
  });
});
