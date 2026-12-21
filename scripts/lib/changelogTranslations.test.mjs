import { describe, expect, it } from 'vitest';
import { skeleton, translationState, versionsOf, withSkeletons } from './changelogTranslations.mjs';

const ORIGINAL = `# Changelog

## [0.3.0](https://github.com/o/r/compare/v0.2.0...v0.3.0) (2027-01-10)

### ✨ Features

* **debug:** argument sets for the startup project ([#110](https://github.com/o/r/issues/110)) ([34278b2](https://github.com/o/r/commit/34278b2))
* remembered solution configuration ([#110](https://github.com/o/r/issues/110))

### 🐛 Bug fixes

* **editor:** keep the --flag ([abc1234](https://github.com/o/r/commit/abc1234))

## [0.2.0](https://github.com/o/r/compare/v0.1.0...v0.2.0) (2026-12-30)

### ✨ Features

* **git:** blame column

## [0.1.0](https://github.com/o/r/compare/v0.0.1...v0.1.0) (2026-12-01)

### ✨ Features

* first version
`;

const FRENCH = `# Changelog (français)

<!--
  Instructions.
  ## 9.9.9 in a comment is not a version.
-->

## 0.2.0

### ✨ Features

* **git** : colonne d’annotation
`;

describe('changelog translations', () => {
  it('reads versions, sections and items without links', () => {
    const [latest] = versionsOf(ORIGINAL);
    expect(latest.version).toBe('0.3.0');
    expect(latest.sections[0].items).toEqual([
      '**debug:** argument sets for the startup project',
      'remembered solution configuration',
    ]);
    expect(latest.translated).toBe(true);
  });

  it('lists the versions missing and those only scaffolded', () => {
    expect(translationState(ORIGINAL, FRENCH)).toEqual({
      missing: ['0.3.0', '0.1.0'],
      scaffolded: [],
    });
    const scaffolded = withSkeletons(ORIGINAL, FRENCH);
    expect(translationState(ORIGINAL, scaffolded)).toEqual({
      missing: [],
      scaffolded: ['0.3.0', '0.1.0'],
    });
  });

  it('adds the skeletons in the order of the original, after the instructions', () => {
    const out = withSkeletons(ORIGINAL, FRENCH);
    const order = [...out.matchAll(/^## (\S+)$/gm)].map((m) => m[1]);
    expect(order).toEqual(['0.3.0', '0.2.0', '0.1.0']);
    expect(out.indexOf('Instructions.')).toBeLessThan(out.indexOf('## 0.3.0'));
    // The translated version is kept as it was.
    expect(out).toContain('* **git** : colonne d’annotation');
    // Adding again changes nothing.
    expect(withSkeletons(ORIGINAL, out)).toBe(out);
  });

  it('writes the English items in comments, never breaking a comment', () => {
    const text = skeleton(versionsOf(ORIGINAL)[0]);
    expect(text).toContain('### ✨ Features');
    expect(text).toContain('<!-- * **debug:** argument sets for the startup project -->');
    expect(text).toContain('<!-- * **editor:** keep the - -flag -->');
    // No item outside comments: the application keeps showing the English notes.
    expect(versionsOf(text)[0].translated).toBe(false);
  });

  it('keeps Windows line endings', () => {
    const out = withSkeletons(ORIGINAL, FRENCH.replace(/\n/g, '\r\n'));
    expect(out).toContain('## 0.3.0\r\n');
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
  });
});
