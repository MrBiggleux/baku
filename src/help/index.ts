// From Gitsune ae9906a `src/help/index.ts`; differences: English comments, the language passed
// to `searchTopics` (instead of being found back from the content object), Baku topics.
//
// Built-in help: content by language, search, formatting of the texts. Pure functions, tested
// apart (`help.test.ts`). Loaded with the help dialog (`React.lazy`): the texts do not weigh on
// the start-up.
import type { Language } from '../i18n/languages';
import { releasesIn } from '../lib/releaseNotes';
import { en } from './en';
import { fr } from './fr';
import { sr } from './sr';
import { HELP_TOPICS, type HelpBlock, type HelpContent, type HelpTopicId } from './types';

export {
  HELP_GROUPS,
  HELP_TOPICS,
  TOPIC_GROUP,
  type HelpBlock,
  type HelpContent,
  type HelpGroup,
  type HelpTopicId,
} from './types';

const CONTENT: Record<Language, HelpContent> = { fr, en, sr };

/** Help in the UI language (English otherwise, Baku's fallback language). */
export const helpContent = (language: string) => CONTENT[language as Language] ?? en;

/**
 * Replaces `{key:name}` with the shortcut of `lib/shortcuts.ts` (keys of the system); other
 * braces stay (`{path}` of a command…).
 */
export const fill = (text: string, shortcut: (name: string) => string | undefined) =>
  text.replace(/\{key:(\w+)\}/g, (all, name: string) => shortcut(name) ?? all);

/** Plain text of a block, for the search (release notes in `language`). */
function blockText(block: HelpBlock, language: string): string {
  switch (block.type) {
    case 'p':
    case 'h':
    case 'tip':
      return block.text;
    case 'list':
    case 'steps':
      return block.items.join(' ');
    case 'code':
      return `${block.title ?? ''} ${block.code}`;
    case 'table':
      return [...block.head, ...block.rows.flat()].join(' ');
    case 'releases':
      return releasesIn(language)
        .flatMap((r) => [r.version, ...r.sections.flatMap((s) => s.items)])
        .join(' ');
    case 'shortcuts':
      return '';
  }
}

/** Lower case, without accents: "Thème" is found with "theme", "Početna" with "pocetna". */
export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/g, 'dj')
    .replace(/Đ/g, 'Dj')
    .toLowerCase();

/**
 * Topics matching the search: each word must appear in the title, the summary, the keywords or
 * the content. Topics whose title matches come first.
 */
export function searchTopics(content: HelpContent, query: string, language = 'fr'): HelpTopicId[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...HELP_TOPICS];
  const scored = HELP_TOPICS.flatMap((id) => {
    const topic = content.topics[id];
    const title = normalize(topic.title);
    const all = normalize(
      [
        topic.title,
        topic.summary,
        topic.keywords ?? '',
        ...topic.blocks.map((b) => blockText(b, language)),
      ].join(' '),
    );
    if (!words.every((w) => all.includes(w))) return [];
    return [{ id, inTitle: words.some((w) => title.includes(w)) }];
  });
  return [...scored.filter((s) => s.inTitle), ...scored.filter((s) => !s.inTitle)].map((s) => s.id);
}

export type InlinePart =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'link'; text: string; topic: HelpTopicId };

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(#[\w-]+\))/g;

/** Splits a text into parts: `code`, **bold**, [link](#topic) and plain text. */
export function parseInline(text: string): InlinePart[] {
  return text
    .split(INLINE)
    .filter(Boolean)
    .map((part): InlinePart => {
      if (part.startsWith('`') && part.endsWith('`') && part.length > 1)
        return { kind: 'code', text: part.slice(1, -1) };
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
        return { kind: 'bold', text: part.slice(2, -2) };
      const link = /^\[([^\]]+)\]\(#([\w-]+)\)$/.exec(part);
      if (link && (HELP_TOPICS as readonly string[]).includes(link[2]))
        return { kind: 'link', text: link[1], topic: link[2] as HelpTopicId };
      return { kind: 'text', text: part };
    });
}
