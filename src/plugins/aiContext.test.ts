import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@baku/plugin-api';
import {
  aiContextSources,
  MAX_DOCUMENT,
  MAX_ITEMS,
  sanitizeDocument,
  sanitizeItems,
} from './aiContext';
import type { PluginInfo } from './types';

const plugin = (
  id: string,
  active: boolean,
  aiContext: PluginManifest['contributes'],
): PluginInfo =>
  ({
    manifest: {
      id,
      name: '%name%',
      version: '1.0.0',
      license: 'MIT',
      engines: { baku: '>=0.1.0', api: '^1.2.0' },
      activationEvents: [],
      contributes: aiContext,
    },
    source: 'builtin',
    dir: '',
    enabled: active,
    workspaceEnabled: null,
    active,
    approved: {},
    needsApproval: false,
    settings: {},
    locales: {
      en: { name: 'Confluence', page: 'Confluence page', hint: 'Title or address' },
      fr: { page: 'Page Confluence' },
    },
  }) as PluginInfo;

describe('aiContext of the plugins (API 1.2)', () => {
  it('lists the providers of the active plugins, in the UI language', () => {
    const sources = aiContextSources(
      [
        plugin('baku.confluence', true, {
          aiContext: [
            { id: 'pages', title: '%page%', icon: 'file', placeholder: '%hint%', comment: true },
          ],
        }),
        plugin('baku.off', false, { aiContext: [{ id: 'x', title: 'X' }] }),
        plugin('acme.odd', true, { aiContext: [{ id: 'docs', title: 'Docs', icon: 'rocket' }] }),
      ],
      'fr',
    );
    expect(sources).toEqual([
      {
        pluginId: 'baku.confluence',
        provider: 'pages',
        title: 'Page Confluence',
        plugin: 'Confluence',
        icon: 'file',
        placeholder: 'Title or address',
        comment: true,
      },
      // An unknown icon is left out.
      {
        pluginId: 'acme.odd',
        provider: 'docs',
        title: 'Docs',
        plugin: 'Confluence',
        comment: false,
      },
    ]);
  });

  it('keeps only well-formed results, without duplicates, 50 at most', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `p${i}`, title: `Page ${i}` }));
    expect(sanitizeItems(many)).toHaveLength(MAX_ITEMS);
    expect(
      sanitizeItems([
        { id: 'a', title: 'A', url: 'javascript:alert(1)', icon: 'file', extra: 1 },
        { id: 'a', title: 'again' },
        { id: 'b' },
        { title: 'no id' },
        null,
        { id: 'c', title: ' C ', description: 'in ENG', url: 'https://wiki.example/c' },
      ]),
    ).toEqual([
      { id: 'a', title: 'A', icon: 'file' },
      { id: 'c', title: 'C', description: 'in ENG', url: 'https://wiki.example/c' },
    ]);
    expect(sanitizeItems('nope')).toEqual([]);
  });

  it('checks a fetched document and gives its size', () => {
    expect(sanitizeDocument({ title: 'Spec', markdown: '# Spec', url: 'https://w/1' })).toEqual({
      title: 'Spec',
      markdown: '# Spec',
      url: 'https://w/1',
      size: 6,
    });
    const huge = sanitizeDocument({ title: 'Big', markdown: 'x'.repeat(MAX_DOCUMENT + 10) });
    expect(huge.markdown).toHaveLength(MAX_DOCUMENT);
    expect(huge.size).toBe(MAX_DOCUMENT + 10);
    expect(() => sanitizeDocument({ title: 'No body' })).toThrow();
  });
});
