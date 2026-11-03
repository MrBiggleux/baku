import { describe, expect, it } from 'vitest';
import { buildDecorations, gitStateOf, mergeStatus } from './decorations';
import { fallbackText, gitsuneLink, MAX_MESSAGE, repoPath, withJiraKey } from './gitsuneLinks';
import type { GitStatusEntry } from './types';

const entry = (path: string, state: GitStatusEntry['state'], directory = false) => ({
  path,
  state,
  directory,
});

describe('explorer decorations', () => {
  const deco = buildDecorations([
    entry('src/Api/Program.cs', 'modified'),
    entry('src/Api/New.cs', 'added'),
    entry('src/Domain/Order.cs', 'conflicted'),
    entry('docs/notes', 'untracked', true),
    entry('README.md', 'deleted'),
  ]);

  it('gives files their state and folders the most telling one', () => {
    expect(gitStateOf(deco, 'src/Api/Program.cs', false)).toBe('modified');
    expect(gitStateOf(deco, 'src/Api', true)).toBe('modified');
    expect(gitStateOf(deco, 'src/Domain', true)).toBe('conflicted');
    expect(gitStateOf(deco, 'src', true)).toBe('conflicted');
    expect(gitStateOf(deco, 'docs', true)).toBe('untracked');
    expect(gitStateOf(deco, '', true)).toBe('conflicted');
    expect(gitStateOf(deco, 'src/Api/Other.cs', false)).toBeUndefined();
    // A folder state is not a file state.
    expect(gitStateOf(deco, 'src', false)).toBeUndefined();
    expect(deco.count).toBe(5);
  });

  it('marks the content of an untracked folder', () => {
    expect(gitStateOf(deco, 'docs/notes', true)).toBe('untracked');
    expect(gitStateOf(deco, 'docs/notes/a/b.md', false)).toBe('untracked');
    expect(gitStateOf(deco, 'docs/other.md', false)).toBeUndefined();
  });

  it('merges a batch: the paths and what is below them are replaced', () => {
    const before = new Map(
      [
        entry('a.cs', 'modified'),
        entry('dir/x.cs', 'modified'),
        entry('dir/y.cs', 'added'),
        entry('dirx/z.cs', 'modified'),
      ].map((e) => [e.path, e]),
    );
    const after = mergeStatus(before, ['a.cs', 'dir'], {
      entries: [entry('dir/y.cs', 'added')],
      truncated: false,
    });
    expect([...after.keys()].sort()).toEqual(['dir/y.cs', 'dirx/z.cs']);
    const all = mergeStatus(before, null, {
      entries: [entry('b.cs', 'untracked')],
      truncated: false,
    });
    expect([...all.keys()]).toEqual(['b.cs']);
  });
});

describe('gitsune:// links', () => {
  it('builds every action with encoded parameters', () => {
    const repo = 'C:\\src\\shop';
    expect(gitsuneLink(repo, '', { action: 'open' })).toBe('gitsune://open?repo=C%3A%5Csrc%5Cshop');
    expect(gitsuneLink('/src/shop', 'web', { action: 'history', path: 'app/main.ts' })).toBe(
      'gitsune://history?repo=%2Fsrc%2Fshop&path=web%2Fapp%2Fmain.ts',
    );
    expect(gitsuneLink('/r', '', { action: 'blame', path: 'a b.cs', line: 12 })).toBe(
      'gitsune://blame?repo=%2Fr&path=a%20b.cs&line=12',
    );
    expect(gitsuneLink('/r', '', { action: 'commit', sha: 'abc123' })).toBe(
      'gitsune://commit?repo=%2Fr&sha=abc123',
    );
    expect(
      gitsuneLink('/r', '', { action: 'branch', name: 'feature/SHOP-1+x', create: true }),
    ).toBe('gitsune://branch?repo=%2Fr&name=feature%2FSHOP-1%2Bx&create=1');
    expect(gitsuneLink('/r', '', { action: 'commit-message', message: 'feat: a\n\nb & c' })).toBe(
      'gitsune://commit-message?repo=%2Fr&message=feat%3A%20a%0A%0Ab%20%26%20c',
    );
  });

  it('refuses an empty or too long message, and copies a fallback text', () => {
    expect(gitsuneLink('/r', '', { action: 'commit-message', message: '  ' })).toBeNull();
    expect(
      gitsuneLink('/r', '', { action: 'commit-message', message: 'x'.repeat(MAX_MESSAGE + 1) }),
    ).toBeNull();
    expect(fallbackText('/r', { action: 'blame', path: 'a.cs', line: 3 })).toBe('a.cs:3');
    expect(fallbackText('/r', { action: 'open' })).toBe('/r');
    expect(repoPath('', '\\a\\b.cs')).toBe('a/b.cs');
  });

  it('adds the Jira key of the branch to a commit message once', () => {
    expect(withJiraKey('feat: paging\n', 'SHOP-142')).toBe('feat: paging\n\nSHOP-142');
    expect(withJiraKey('SHOP-142 feat: paging', 'SHOP-142')).toBe('SHOP-142 feat: paging');
    expect(withJiraKey('feat: paging', null)).toBe('feat: paging');
  });
});
