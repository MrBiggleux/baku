// From Gitsune ae9906a `src/lib/releaseNotes.ts`; differences: English comments; the original
// CHANGELOG.md is in English (release-please, English commits) and the translations are French
// and Serbian (`help/changelog/fr.md`, `sr.md`); HTML comments of the files ignored; section
// headings mapped to translation keys by their emoji (`sectionKind`), as in
// release-please-config.json.
//
// Release notes: the CHANGELOG.md kept by release-please, read at build time (`?raw`) and split
// by version, and its translations (same versions and items). Pure functions, tested apart
// (`releaseNotes.test.ts`).
import changelog from '../../CHANGELOG.md?raw';
import changelogFr from '../help/changelog/fr.md?raw';
import changelogSr from '../help/changelog/sr.md?raw';

export interface ReleaseSection {
  /** Heading of the section ("✨ Features", "🐛 Bug fixes"…). */
  title: string;
  items: string[];
}

export interface Release {
  version: string;
  /** Publication date (YYYY-MM-DD), when given. */
  date: string | null;
  sections: ReleaseSection[];
  /** Original text (English), for want of a translation of this version. */
  untranslated?: boolean;
}

/** Version of the application (package.json), injected by Vite at build time (vite.config.ts). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/**
 * Sections of release-please-config.json, by the emoji that starts their heading; the label of
 * each one is translated (`help.releases.sections.<kind>`).
 */
export const SECTION_KINDS = {
  '✨': 'features',
  '🐛': 'fixes',
  '⚡': 'performance',
  '♻️': 'refactoring',
  '📚': 'docs',
  '📦': 'build',
  '🤖': 'ci',
  '✅': 'tests',
  '🎨': 'style',
  '🧹': 'chore',
} as const;

export type SectionKind = (typeof SECTION_KINDS)[keyof typeof SECTION_KINDS];

/** Emoji and kind of a section heading; `null` for a heading release-please does not write. */
export function sectionKind(title: string): { emoji: string; kind: SectionKind } | null {
  // "♻️" is two code points (the symbol and its emoji variation selector): also matched without
  // the selector.
  const entry = Object.entries(SECTION_KINDS).find(
    ([emoji]) => title.startsWith(emoji) || title.startsWith(emoji.replace('️', '')),
  );
  return entry ? { emoji: entry[0], kind: entry[1] } : null;
}

/**
 * Versions of a changelog, from the most recent to the oldest. The links written by
 * release-please (commits, issues, comparison) are removed: only the text of the items remains.
 */
export function parseChangelog(markdown: string, scopeSeparator = ': '): Release[] {
  const releases: Release[] = [];
  let section: ReleaseSection | null = null;
  // Comments (instructions for the translators) are not notes.
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const version =
      /^##\s+\[?v?(\d+\.\d+\.\d+[^\]\s]*)\]?(?:\([^)]*\))?\s*(?:\((\d{4}-\d{2}-\d{2})\))?/.exec(
        line,
      );
    if (version) {
      releases.push({ version: version[1], date: version[2] ?? null, sections: [] });
      section = null;
      continue;
    }
    const release = releases[releases.length - 1];
    if (!release) continue;
    const heading = /^###\s+(.+?)\s*$/.exec(line);
    if (heading) {
      section = { title: heading[1], items: [] };
      release.sections.push(section);
      continue;
    }
    const item = /^\s*[*-]\s+(.+?)\s*$/.exec(line);
    if (item && section) section.items.push(cleanItem(item[1], scopeSeparator));
  }
  return releases.filter((r) => r.sections.some((s) => s.items.length > 0));
}

/**
 * Notes of one version as its GitHub release carries them: the block of the changelog, with its
 * heading, or only the sections. Empty: free text, to show as it is.
 */
export const parseNotes = (markdown: string): ReleaseSection[] =>
  (parseChangelog(markdown)[0] ?? parseChangelog(`## 0.0.0\n${markdown}`)[0])?.sections ?? [];

/** Text of an item without its references: `([#22](…))`, `([61d4a4a](…))`, `**scope:**`. */
export function cleanItem(text: string, scopeSeparator = ': '): string {
  return text
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\*\*([^*]+?)\s*:\*\*\s*/, `$1${scopeSeparator}`)
    .trim();
}

/**
 * SemVer comparison: `x.y.z`, then a prerelease (`0.5.0-beta.1`) comes before the final version
 * and prereleases follow each other (`beta.1` < `beta.2` < `beta.10`). Build metadata (`+…`) is
 * ignored.
 */
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => {
    const [core, ...pre] = v.replace(/^v/, '').split('+')[0].split('-');
    const numbers = core.split('.').map((n) => Number.parseInt(n, 10) || 0);
    return { numbers, pre: pre.join('-').split('.').filter(Boolean) };
  };
  const [x, y] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) {
    const delta = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0);
    if (delta) return delta;
  }
  // Without a prerelease: final version, after all its prereleases.
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    const [m, n] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (m && n && Number(p) !== Number(q)) return Number(p) - Number(q);
    // A numeric identifier comes before an alphanumeric one.
    if (m !== n) return m ? -1 : 1;
    if (!m && p !== q) return p < q ? -1 : 1;
  }
  return x.pre.length - y.pre.length;
}

/** Versions published after `seen` (excluded) and up to `current` (included). */
export const releasesSince = (releases: Release[], seen: string | null, current: string) =>
  releases.filter(
    (r) =>
      compareVersions(r.version, current) <= 0 &&
      (seen === null || compareVersions(r.version, seen) > 0),
  );

/** What the start-up needs to know to decide whether to show the release notes. */
export interface StartupState {
  /** Last version whose release notes were seen (`null`: never). */
  seen: string | null;
  /** Installed version. */
  current: string;
  /** Settings already exist: installation from before the release notes. */
  knownUser: boolean;
  /** "Show what's new after an update" (false: "Close and don't show again"). */
  enabled: boolean;
  /** The changelog has notes between `seen` and `current` (empty: nothing to show). */
  hasNotes: boolean;
}

/**
 * At start-up: the release notes after an update, otherwise nothing. New installation: nothing
 * (the version is only recorded). Back to an older version, notes disabled or no notes for this
 * version: nothing.
 */
export function startupNotice({
  seen,
  current,
  knownUser,
  enabled,
  hasNotes,
}: StartupState): 'releases' | null {
  if (!enabled || !hasNotes) return null;
  if (seen === null) return knownUser ? 'releases' : null;
  return compareVersions(current, seen) > 0 ? 'releases' : null;
}

/** Release notes of the application (CHANGELOG.md, read at build time, in English). */
export const RELEASES = parseChangelog(changelog);

/** Translations of the changelog (English is the original). */
export const TRANSLATED_RELEASES: Record<string, Release[]> = {
  fr: parseChangelog(changelogFr, ' : '),
  sr: parseChangelog(changelogSr, ': '),
};

/**
 * Notes in a language: each version of the original, translated when its translation exists,
 * otherwise in English (`untranslated`). Versions translated in advance (not published yet) wait
 * for the original.
 */
export function releasesIn(
  language: string,
  original: Release[] = RELEASES,
  translated: Record<string, Release[]> = TRANSLATED_RELEASES,
): Release[] {
  const list = translated[language];
  if (!list) return original;
  return original.map((release) => {
    const found = list.find((r) => r.version === release.version);
    return found ? { ...found, date: release.date } : { ...release, untranslated: true };
  });
}
