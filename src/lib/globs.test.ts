import { describe, expect, it } from 'vitest';
import { matcher, parseRule, patternLines } from './globs';

describe('gitignore-style patterns', () => {
  it('matches names anywhere, anchored paths and folders', () => {
    const excluded = matcher(['dist/', '*.min.js', '/build', 'docs/generated/**', 'secrets.json']);
    expect(excluded('dist/main.js')).toBe(true);
    expect(excluded('web/dist/main.js')).toBe(true);
    // `dist/` is a folder: not a file named dist.
    expect(excluded('dist')).toBe(false);
    expect(excluded('src/app.min.js')).toBe(true);
    expect(excluded('build/out.txt')).toBe(true);
    expect(excluded('src/build/out.txt')).toBe(false);
    expect(excluded('docs/generated/a/b.md')).toBe(true);
    expect(excluded('docs/guide.md')).toBe(false);
    expect(excluded('config/secrets.json')).toBe(true);
    expect(excluded('src/app.js')).toBe(false);
  });

  it('keeps a path again with !, the last rule winning', () => {
    const excluded = matcher(['*.json', '!package.json']);
    expect(excluded('a/tsconfig.json')).toBe(true);
    expect(excluded('a/package.json')).toBe(false);
  });

  it('crosses folders with ** only, and ignores case when asked', () => {
    expect(matcher(['src/*.ts'])('src/a/b.ts')).toBe(false);
    expect(matcher(['src/**/*.ts'])('src/a/b.ts')).toBe(true);
    expect(matcher(['src/**/*.ts'])('src/b.ts')).toBe(true);
    expect(matcher(['*.PFX'])('certs/dev.pfx')).toBe(false);
    expect(matcher(['*.PFX'], true)('certs/dev.pfx')).toBe(true);
    expect(matcher(['.env*'])('.env.local')).toBe(true);
    expect(matcher(['file?.[ct]s'])('file1.cs')).toBe(true);
  });

  it('skips blanks and comments', () => {
    expect(parseRule('  ')).toBeNull();
    expect(parseRule('# note')).toBeNull();
    expect(matcher([])('a')).toBe(false);
    expect(patternLines(' dist/ \n\n# c\n*.log\r\n')).toEqual(['dist/', '*.log']);
  });
});
