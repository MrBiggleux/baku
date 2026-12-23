// From Gitsune ae9906a `src/lib/releaseNotes.test.ts`; differences: English, English original
// with French and Serbian translations, section headings checked against
// release-please-config.json and the `help` locale zone.
import { describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import releasePlease from '../../release-please-config.json?raw';
import { translate } from '../i18n';
import {
  cleanItem,
  compareVersions,
  parseChangelog,
  parseNotes,
  RELEASES,
  releasesIn,
  releasesSince,
  sectionKind,
  TRANSLATED_RELEASES,
  startupNotice,
  type StartupState,
} from './releaseNotes';

// Form written by release-please (see release-please-config.json: sections with an emoji).
const sample = `# Changelog

## [0.3.0](https://github.com/MrBiggleux/baku/compare/v0.2.0...v0.3.0) (2026-11-02)


### ✨ Features

* built-in help ([#8](https://github.com/MrBiggleux/baku/issues/8)) ([abc1234](https://github.com/MrBiggleux/baku/commit/abc1234))
* **tabs:** drag to reorder ([def5678](https://github.com/MrBiggleux/baku/commit/def5678))

### 🐛 Bug fixes

* panel menu kept open ([0123abc](https://github.com/MrBiggleux/baku/commit/0123abc))

## [0.2.0](https://github.com/MrBiggleux/baku/compare/v0.1.0...v0.2.0) (2026-10-23)

### ✨ Features

* first published version
`;

describe('release notes', () => {
  it('splits the changelog by version and section, without the links', () => {
    const releases = parseChangelog(sample);
    expect(releases.map((r) => [r.version, r.date])).toEqual([
      ['0.3.0', '2026-11-02'],
      ['0.2.0', '2026-10-23'],
    ]);
    expect(releases[0].sections).toEqual([
      { title: '✨ Features', items: ['built-in help', 'tabs: drag to reorder'] },
      { title: '🐛 Bug fixes', items: ['panel menu kept open'] },
    ]);
    expect(cleanItem('see [the docs](https://x) ([#1](https://y))')).toBe('see the docs');
    expect(cleanItem('**aide :** F1', ' : ')).toBe('aide : F1');
    // Changelog without a version (heading only, before the first release): no notes.
    expect(parseChangelog('# Changelog\n\n')).toEqual([]);
    // Instructions for the translators, in an HTML comment, are not notes.
    expect(parseChangelog('<!--\n## 1.0.0\n### ✨ Features\n- example\n-->\n')).toEqual([]);
  });

  it('reads the CHANGELOG.md of the repository', () => {
    // Kept by release-please: it may only have its heading yet.
    for (const release of parseChangelog(changelog)) {
      expect(release.version).toMatch(/^\d+\.\d+\.\d+/);
      for (const item of release.sections.flatMap((s) => s.items))
        expect(item).not.toMatch(/\]\(|https?:/);
    }
  });

  it('knows every section of release-please-config.json, translated in every language', () => {
    const config = JSON.parse(releasePlease) as {
      'changelog-sections': { section: string }[];
    };
    for (const { section } of config['changelog-sections']) {
      const found = sectionKind(section);
      expect(found, section).not.toBeNull();
      const key = `help.releases.sections.${found!.kind}` as const;
      // English is the original: the label is the heading without its emoji.
      expect(`${found!.emoji} ${translate('en', key)}`).toBe(section);
      for (const language of ['fr', 'sr']) expect(translate(language, key)).not.toBe(key);
    }
    expect(sectionKind('♻ Refactoring')?.kind).toBe('refactoring');
    expect(sectionKind('Other')).toBeNull();
  });

  it('translations follow the changelog: same sections, as many items', () => {
    const emoji = (title: string) => sectionKind(title)?.emoji ?? title;
    const latest = RELEASES[0]?.version ?? '0.0.0';
    for (const [language, list] of Object.entries(TRANSLATED_RELEASES)) {
      for (const release of list) {
        const original = RELEASES.find((r) => r.version === release.version);
        if (!original) {
          // Translated in advance: only a version to come.
          expect(
            compareVersions(release.version, latest),
            `${language} ${release.version}`,
          ).toBeGreaterThan(0);
          continue;
        }
        const shape = (r: typeof release) =>
          r.sections.map((s) => [emoji(s.title), s.items.length]);
        expect(shape(release), `${language} ${release.version}`).toEqual(shape(original));
      }
    }
  });

  it('shows the translation, otherwise the original', () => {
    const original = parseChangelog(sample);
    const fr = parseChangelog(
      '## 0.3.0\n\n### ✨ Nouveautés\n\n- aide intégrée\n- **onglets :** glisser pour réordonner',
      ' : ',
    );
    const shown = releasesIn('fr', original, { fr });
    expect(shown[0]).toMatchObject({ version: '0.3.0', date: '2026-11-02' });
    expect(shown[0].sections[0].items).toEqual([
      'aide intégrée',
      'onglets : glisser pour réordonner',
    ]);
    expect(shown[1]).toMatchObject({ version: '0.2.0', untranslated: true });
    expect(releasesIn('en', original, { fr })).toBe(original);
  });

  it('compares versions', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBeGreaterThan(0);
    // Prereleases (SemVer): before the final version, in the order of their number.
    expect(compareVersions('1.2.3', '1.2.3-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-beta.2', '0.5.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-beta.10', '0.5.0-beta.9')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-rc.1', '0.5.0-beta.3')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-beta', '0.5.0-beta.1')).toBeLessThan(0);
    expect(compareVersions('0.5.0-beta.1', '0.4.0')).toBeGreaterThan(0);
    expect(compareVersions('v1.2.3+7', '1.2.3')).toBe(0);
    const releases = parseChangelog(sample);
    expect(releasesSince(releases, '0.2.0', '0.3.0').map((r) => r.version)).toEqual(['0.3.0']);
    expect(releasesSince(releases, null, '0.3.0')).toHaveLength(2);
    expect(releasesSince(releases, '0.3.0', '0.3.0')).toEqual([]);
    // From a prerelease to the final version: its notes are shown.
    expect(releasesSince(releases, '0.3.0-beta.1', '0.3.0').map((r) => r.version)).toEqual([
      '0.3.0',
    ]);
  });

  it('chooses what to show at start-up', () => {
    const at = (state: Partial<StartupState>) =>
      startupNotice({
        seen: '0.2.0',
        current: '0.3.0',
        knownUser: true,
        enabled: true,
        hasNotes: true,
        ...state,
      });
    // Update: the release notes.
    expect(at({})).toBe('releases');
    // New installation: nothing; installation from before the release notes: the notes.
    expect(at({ seen: null, knownUser: false })).toBeNull();
    expect(at({ seen: null, knownUser: true })).toBe('releases');
    // Same version, or back to an older one: nothing.
    expect(at({ seen: '0.3.0' })).toBeNull();
    expect(at({ seen: '0.4.0' })).toBeNull();
    // "Close and don't show again": nothing any more, even after an update.
    expect(at({ enabled: false })).toBeNull();
    expect(at({ seen: null, enabled: false })).toBeNull();
    // No notes for this version: nothing to show.
    expect(at({ hasNotes: false })).toBeNull();
  });
});

describe('notes of a GitHub release', () => {
  it('reads the block of the changelog, without its references', () => {
    const body = sample.slice(sample.indexOf('## [0.3.0]'), sample.indexOf('## [0.2.0]'));
    expect(parseNotes(body)).toEqual([
      { title: '✨ Features', items: ['built-in help', 'tabs: drag to reorder'] },
      { title: '🐛 Bug fixes', items: ['panel menu kept open'] },
    ]);
  });

  it('also reads sections without the heading of the version', () => {
    expect(parseNotes('### ✨ Features\n\n* one')).toEqual([
      { title: '✨ Features', items: ['one'] },
    ]);
  });

  it('leaves free text to the caller', () => {
    expect(parseNotes('Just a sentence.')).toEqual([]);
    expect(parseNotes('')).toEqual([]);
  });
});
