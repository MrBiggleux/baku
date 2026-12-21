// Release notes translated (src/help/changelog/<language>.md) against CHANGELOG.md, which
// release-please writes in English: `npm run changelog:translations` lists the versions not
// translated yet; with `--write`, adds their skeleton to each translation (headings and the
// English items in comments, to replace by their translation). Run it on the release PR, then
// translate: the application shows a version's English notes until its items are translated.
import { readFile, writeFile } from 'node:fs/promises';
import { translationState, withSkeletons } from './lib/changelogTranslations.mjs';

const root = new URL('../', import.meta.url);
const LANGUAGES = ['fr', 'sr'];
const write = process.argv.includes('--write');

const original = await readFile(new URL('CHANGELOG.md', root), 'utf8');
let pending = 0;
for (const language of LANGUAGES) {
  const file = new URL(`src/help/changelog/${language}.md`, root);
  const translation = await readFile(file, 'utf8');
  const { missing, scaffolded } = translationState(original, translation);
  if (write && missing.length) {
    await writeFile(file, withSkeletons(original, translation));
    console.log(`${language}: skeleton added for ${missing.join(', ')}`);
  } else if (missing.length) console.log(`${language}: not translated: ${missing.join(', ')}`);
  if (scaffolded.length) console.log(`${language}: to translate: ${scaffolded.join(', ')}`);
  if (!missing.length && !scaffolded.length) console.log(`${language}: up to date`);
  pending += (write ? 0 : missing.length) + scaffolded.length;
}
if (pending && !write)
  console.log(`\nAdd the skeletons with: npm run changelog:translations -- --write`);
