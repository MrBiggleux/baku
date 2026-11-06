// From Gitsune ae9906a `src/help/help.test.ts`; differences: English, Baku topics, shortcut names
// in the `help` locale zone, gestures checked, Serbian search without diacritics.
import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { SHORTCUTS, shortcutText, type ShortcutId } from '../lib/shortcuts';
import { en } from './en';
import { fr } from './fr';
import {
  fill,
  HELP_GROUPS,
  HELP_TOPICS,
  helpContent,
  parseInline,
  searchTopics,
  TOPIC_GROUP,
} from './index';
import { sr } from './sr';

describe('built-in help', () => {
  it('provides every topic in every language, with the same blocks, valid links and shortcuts', () => {
    for (const content of [fr, en, sr]) {
      for (const id of HELP_TOPICS) {
        const topic = content.topics[id];
        expect(topic.title, id).toBeTruthy();
        expect(topic.summary, id).toBeTruthy();
        expect(topic.blocks.length, id).toBeGreaterThan(0);
        // A [text](#topic) link to an unknown topic would stay plain text.
        const texts = JSON.stringify(topic.blocks);
        for (const [, target] of texts.matchAll(/\]\(#([\w-]+)\)/g)) {
          expect(HELP_TOPICS, `${id} → ${target}`).toContain(target);
        }
        // Same blocks from one language to the other (the translation loses nothing).
        const shape = (blocks: typeof topic.blocks) =>
          blocks.map((b) =>
            'items' in b
              ? `${b.type}:${b.items.length}`
              : 'rows' in b
                ? `table:${b.rows.length}`
                : b.type,
          );
        expect(shape(topic.blocks), id).toEqual(shape(fr.topics[id].blocks));
      }
      expect(content.gestures.length).toBe(fr.gestures.length);
      const all = JSON.stringify(content);
      for (const [, name] of all.matchAll(/\{key:(\w+)\}/g)) {
        expect([...Object.keys(SHORTCUTS), 'mod', 'inlayHold'], name).toContain(name);
      }
      // Never a hard-coded "Ctrl+…": named shortcuts through {key:…}.
      expect(all).not.toMatch(/Ctrl\+|⌘[A-Z]/);
    }
    expect(helpContent('de')).toBe(en);
    expect(helpContent('sr')).toBe(sr);
    // The table of contents follows the groups: the order of the topics is the one of "next".
    const order = HELP_TOPICS.map((id) => HELP_GROUPS.indexOf(TOPIC_GROUP[id]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('has a translated name for every named shortcut', () => {
    for (const language of ['fr', 'en', 'sr'])
      for (const id of Object.keys(SHORTCUTS) as ShortcutId[]) {
        const key = `help.shortcutNames.${id}` as MessageKey;
        expect(translate(language, key), `${language} ${id}`).not.toBe(key);
      }
    const t = (key: MessageKey) => translate('fr', key);
    expect(shortcutText('help', t, false)).toBe('F1');
    expect(shortcutText('help', t, true)).toBe('⇧⌘?');
  });

  it('replaces the shortcuts, not the other braces', () => {
    const keys = (name: string) => ({ commandPalette: 'Ctrl+Maj+P', mod: 'Ctrl' })[name];
    expect(fill('{key:commandPalette} puis {key:mod} + clic', keys)).toBe(
      'Ctrl+Maj+P puis Ctrl + clic',
    );
    expect(fill('{key:unknown} --cwd {path}', keys)).toBe('{key:unknown} --cwd {path}');
  });

  it('searches without accents nor case, titles first', () => {
    expect(searchTopics(fr, '')).toEqual([...HELP_TOPICS]);
    expect(searchTopics(fr, 'PANNEAUX')[0]).toBe('panels');
    expect(searchTopics(fr, 'theme')[0]).toBe('appearance');
    expect(searchTopics(fr, 'clic du milieu')).toContain('tabs');
    expect(searchTopics(en, 'darcula')).toEqual(['appearance']);
    expect(searchTopics(en, 'slnx')).toContain('start');
    expect(searchTopics(sr, 'precice')[0]).toBe('shortcuts');
    expect(searchTopics(sr, 'kartice', 'sr')[0]).toBe('tabs');
    expect(searchTopics(fr, 'zzz introuvable')).toEqual([]);
  });

  it('formats code, bold and links', () => {
    expect(parseInline('Voir **les panneaux** `Sortie` et [les onglets](#tabs).')).toEqual([
      { kind: 'text', text: 'Voir ' },
      { kind: 'bold', text: 'les panneaux' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'Sortie' },
      { kind: 'text', text: ' et ' },
      { kind: 'link', text: 'les onglets', topic: 'tabs' },
      { kind: 'text', text: '.' },
    ]);
    expect(parseInline('[inconnu](#nowhere)')).toEqual([
      { kind: 'text', text: '[inconnu](#nowhere)' },
    ]);
  });
});
