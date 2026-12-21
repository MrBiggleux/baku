// Translations of the release notes (src/help/changelog/<language>.md) kept in step with
// CHANGELOG.md, which release-please writes in English: the versions not translated yet are
// listed, and their skeleton can be added (version, section headings, the English items in
// comments to replace one by one). A skeleton holds no item, so the application keeps showing
// the English notes of that version until it is translated (src/lib/releaseNotes.ts).
// Pure functions, tested in changelogTranslations.test.mjs.

const VERSION = /^##\s+\[?v?(\d+\.\d+\.\d+[^\]\s]*)\]?/;

/** Text of an item without release-please's links (`([#22](…))`, `([61d4a4a](…))`). */
export function cleanItem(text) {
  return text
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim();
}

/**
 * Versions of a changelog, newest first, with their sections and items (comments ignored).
 * `translated`: the version has at least one item (a skeleton has none).
 */
export function versionsOf(markdown) {
  const versions = [];
  let section = null;
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const version = VERSION.exec(line);
    if (version) {
      versions.push({ version: version[1], sections: [] });
      section = null;
      continue;
    }
    const current = versions.at(-1);
    if (!current) continue;
    const heading = /^###\s+(.+?)\s*$/.exec(line);
    if (heading) {
      section = { title: heading[1], items: [] };
      current.sections.push(section);
      continue;
    }
    const item = /^\s*[*-]\s+(.+?)\s*$/.exec(line);
    if (item && section) section.items.push(cleanItem(item[1]));
  }
  return versions.map((v) => ({ ...v, translated: v.sections.some((s) => s.items.length) }));
}

/** State of a translation: versions missing from it, scaffolded but not translated yet. */
export function translationState(original, translation) {
  const done = new Map(versionsOf(translation).map((v) => [v.version, v]));
  const missing = [];
  const scaffolded = [];
  for (const { version } of versionsOf(original)) {
    const found = done.get(version);
    if (!found) missing.push(version);
    else if (!found.translated) scaffolded.push(version);
  }
  return { missing, scaffolded };
}

/** The skeleton of a version: its headings, its English items in comments. */
export function skeleton(release) {
  const lines = [
    `## ${release.version}`,
    '',
    '<!-- To translate: replace each commented item by its translation, in the same order. -->',
  ];
  for (const section of release.sections) {
    if (!section.items.length) continue;
    lines.push('', `### ${section.title}`, '');
    for (const item of section.items) lines.push(`<!-- * ${item.replace(/--/g, '- -')} -->`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * The translation with the skeleton of every missing version, in the order of the original
 * (newest first): before the first version of the translation that is older, else at the end.
 */
export function withSkeletons(original, translation) {
  const releases = versionsOf(original);
  const { missing } = translationState(original, translation);
  if (!missing.length) return translation;
  const eol = translation.includes('\r\n') ? '\r\n' : '\n';
  const lines = translation.split(/\r?\n/);
  // Positions of the version headings of the translation, outside comments.
  const headings = [];
  let inComment = false;
  lines.forEach((line, index) => {
    const opens = line.includes('<!--');
    const closes = line.includes('-->');
    if (!inComment && !opens) {
      const version = VERSION.exec(line);
      if (version) headings.push({ version: version[1], index });
    }
    if (opens && !closes) inComment = true;
    else if (closes) inComment = false;
  });
  const order = new Map(releases.map((r, i) => [r.version, i]));
  const inserts = new Map();
  for (const version of missing) {
    const rank = order.get(version);
    const before = headings.find((h) => (order.get(h.version) ?? Infinity) > rank);
    const at = before ? before.index : lines.length;
    const text = skeleton(releases[rank]);
    inserts.set(at, [...(inserts.get(at) ?? []), text]);
  }
  const out = [];
  lines.forEach((line, index) => {
    for (const text of inserts.get(index) ?? []) out.push(...text.split('\n'));
    out.push(line);
  });
  for (const text of inserts.get(lines.length) ?? []) {
    if (out.at(-1) !== '') out.push('');
    out.push(...text.split('\n'));
  }
  return out
    .join(eol)
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(\r\n){3,}/g, '\r\n\r\n');
}
