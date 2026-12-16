import { describe, expect, it } from 'vitest';
import { gitSide, parseGitSide, repoPathOf, shortRevision } from './revisions';

describe('git revisions', () => {
  it('round-trips a revision, with paths holding separators', () => {
    const revision = {
      revision: 'a1b2c3d4e5^',
      location: 'src/A:B|C.cs',
      path: 'app/src/A:B|C.cs',
    };
    expect(parseGitSide(gitSide(revision))).toEqual(revision);
    expect(parseGitSide(gitSide({ ...revision, revision: 'HEAD' }))?.revision).toBe('HEAD');
  });

  it('refuses what is not a revision', () => {
    expect(parseGitSide('src/a.cs')).toBeNull();
    expect(parseGitSide('git:main:a:b')).toBeNull();
    expect(parseGitSide('git:HEAD::b')).toBeNull();
  });

  it('names revisions and repository paths', () => {
    expect(shortRevision('e3b1c9a47d2f8c1b6a0e5d4c3b2a19f8e7d6c5b4^')).toBe('e3b1c9a^');
    expect(shortRevision('HEAD')).toBe('HEAD');
    expect(repoPathOf('', 'a.cs')).toBe('a.cs');
    expect(repoPathOf('app', 'a.cs')).toBe('app/a.cs');
  });
});
