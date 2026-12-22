// From Gitsune ae9906a `src/lib/themes.test.ts`; differences: English, every palette must define
// every variable (syntax and editor colours included), contrasts of the editor in the high
// contrast palettes, contrasts of the Baku and "Seasons" palettes, values resolved by the cascade
// of themes.css (`computed`).
import { describe, expect, it } from 'vitest';
import { OCCASIONS } from '@bestiaire/seasons';
import css from '../styles/themes.css?raw';
import { accentColors, contrastRatio } from './contrast';
import { hoverColour } from './contrast.fixture';
import {
  ACCENTS,
  DEFAULT_THEMES,
  HIGH_CONTRAST_THEMES,
  isHighContrast,
  isSeasonal,
  SEASONAL_THEMES,
  SEASONAL_VARIANTS,
  seasonalPalette,
  THEMES,
  themeFor,
  type ThemeKind,
} from './themes';

/** `#rrggbb` variables of a palette block of themes.css. */
function block(id: string): Record<string, string> {
  const body = new RegExp(`\\[data-palette='${id}'\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
  );
}

/** Variables a palette defines itself; a "Seasons" variant completes the base of its family. */
function palette(id: string): Record<string, string> {
  const base = SEASONAL_VARIANTS.includes(id) ? id.split('-').slice(0, 2).join('-') : null;
  return base ? { ...block(base), ...block(id) } : block(id);
}

/** Rules of themes.css in source order: selectors and declarations. */
const RULES = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
  (m) => ({
    selectors: m[1].split(',').map((selector) => selector.trim()),
    variables: [...m[2].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((v) => [v[1], v[2].trim()]),
  }),
);

/**
 * Specificity of a selector of themes.css on `<html>` with these attributes, 0 when it does not
 * match. `:root` and an attribute selector weigh the same: between two of them, the last rule
 * wins. Anything else than those two is refused, rather than resolved wrongly.
 */
function specificity(selector: string, attributes: Record<string, string>): number {
  if (/\s/.test(selector)) return 0; // Descendant (`… :disabled`): not `<html>`.
  const parts = selector.match(/:root|\[[^\]]*\]/g) ?? [];
  if (parts.join('') !== selector) throw new Error(`Unsupported selector: ${selector}`);
  const matches = parts.every((part) => {
    if (part === ':root') return true;
    const [, name, operator, value] = /^\[([\w-]+)(?:(\^?=)'([^']*)')?\]$/.exec(part) ?? [];
    if (!name) throw new Error(`Unsupported selector: ${selector}`);
    const actual = attributes[name];
    if (actual === undefined || !operator) return actual !== undefined;
    return operator === '=' ? actual === value : actual.startsWith(value);
  });
  return matches ? parts.length : 0;
}

/**
 * Variables of `<html>` for a theme, as the browser resolves them (hooks/useTheme.ts sets
 * `data-kind` and `data-palette`): its own, and those it takes from its family or from `:root`.
 * The values are those written in themes.css (`var()` and `color-mix()` are not evaluated).
 */
function computed(id: string): Record<string, string> {
  const kind = THEMES.find((theme) => theme.id === id)?.kind ?? id.split('-')[1];
  const attributes = { 'data-kind': kind, 'data-palette': id };
  const winners: Record<string, { value: string; weight: number }> = {};
  for (const { selectors, variables } of RULES) {
    const weight = Math.max(...selectors.map((selector) => specificity(selector, attributes)));
    if (!weight) continue;
    for (const [name, value] of variables)
      if (weight >= (winners[name]?.weight ?? 0)) winners[name] = { value, weight };
  }
  return Object.fromEntries(Object.entries(winners).map(([name, { value }]) => [name, value]));
}

/** Block of a family (`data-kind`) of themes.css: the first one, which defines its variables. */
function family(kind: ThemeKind): string {
  return new RegExp(`\\[data-kind='${kind}'\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}

/** Variables every palette defines (the family ones, `--lane-*`, `--ft-*`… are inherited). */
const REQUIRED = [
  ...['bg', 'bg-elev', 'bg-elev-2', 'bg-hover', 'border', 'border-strong'],
  ...['text', 'text-muted', 'text-faint', 'highlight', 'highlight-text', 'accent'],
  ...['error', 'warn', 'info', 'ok'],
  ...[
    'keyword',
    'control',
    'string',
    'number',
    'comment',
    'type',
    'interface',
    'struct',
    'enum',
    'function',
    'method',
    'variable',
    'parameter',
    'property',
    'namespace',
    'operator',
    'punctuation',
    'tag',
    'attribute',
    'constant',
    'regexp',
    'escape',
    'deprecated',
    'key',
    'path',
    'readonly',
  ].map((name) => `syn-${name}`),
  ...[
    'bg',
    'line-highlight',
    'selection',
    'gutter',
    'line-number',
    'cursor',
    'whitespace',
    'indent-guide',
    'indent-guide-active',
    'bracket-match',
    'invisible',
  ].map((name) => `editor-${name}`),
  // The 16 colours of the terminal (xterm.js theme, components/terminal/xtermTheme.ts).
  ...['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'].flatMap((name) => [
    `ansi-${name}`,
    `ansi-bright-${name}`,
  ]),
];

describe('themes', () => {
  it('every theme has its palette in themes.css, with every variable', () => {
    for (const theme of THEMES) {
      expect(css).toContain(`[data-palette='${theme.id}']`);
      const v = palette(theme.id);
      for (const name of REQUIRED) expect(v[name], `${theme.id}: --${name}`).toBeDefined();
    }
  });

  it('no palette in themes.css outside the list (and the variants of the "Seasons" themes)', () => {
    const ids = [...css.matchAll(/\[data-palette='([\w-]+)'\]/g)].map((m) => m[1]);
    for (const id of ids) expect([...THEMES.map((t) => t.id), ...SEASONAL_VARIANTS]).toContain(id);
    // Every variant has its block.
    for (const id of SEASONAL_VARIANTS) expect(css).toContain(`[data-palette='${id}'] {`);
  });

  it('"Seasons" themes: the variant of the occasion, other themes unchanged', () => {
    expect(seasonalPalette(SEASONAL_THEMES.dark, 'christmas')).toBe('seasonal-dark-christmas');
    expect(seasonalPalette(SEASONAL_THEMES.light, 'autumn')).toBe('seasonal-light-autumn');
    expect(seasonalPalette('baku-dark', 'easter')).toBe('baku-dark');
    expect(SEASONAL_VARIANTS).toHaveLength(2 * OCCASIONS.length);
    expect(isSeasonal('seasonal-light-spring')).toBe(true);
    expect(isSeasonal('baku-light')).toBe(false);
    expect(isHighContrast('seasonal-dark-winter')).toBe(false);
    // The sky of the kit draws with these colours.
    for (const id of SEASONAL_VARIANTS) {
      const body = new RegExp(`\\[data-palette='${id}'\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
      for (const name of ['particle-1', 'particle-2', 'particle-3', 'ridge', 'passer', 'glow'])
        expect(body, `${id}: --season-${name}`).toContain(`--season-${name}:`);
    }
  });

  it('forced colours (Windows): system colours, without letting the browser impose them', () => {
    const forced = /:root\[data-forced='on'\] \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(forced).toContain('forced-color-adjust: none');
    for (const name of [
      '--bg: Canvas',
      '--text: CanvasText',
      '--accent: Highlight',
      '--editor-bg: Canvas',
      '--editor-selection: Highlight',
    ])
      expect(forced).toContain(name);
  });

  // Semantic colours (issue #27): variables, parameters, properties and read-only symbols differ
  // from plain text (the editor's default colour) in these palettes, as in the themes they
  // follow; the Baku palettes also keep them apart from each other and from functions and types.
  it.each(['baku-dark', 'baku-light', 'one-dark', 'darcula', 'vs-dark', 'vs-light'])(
    '%s: semantic colours distinct from plain text',
    (id) => {
      const v = computed(id);
      for (const name of ['variable', 'parameter', 'property', 'readonly'])
        expect(v[`syn-${name}`], `${id}: --syn-${name}`).not.toBe(v['text']);
      if (id.startsWith('baku-')) {
        const names = ['variable', 'parameter', 'property', 'readonly', 'function', 'type'];
        const colours = names.map((name) => v[`syn-${name}`]);
        expect(new Set(colours).size, colours.join(' ')).toBe(names.length);
      }
    },
  );

  it('one high contrast theme per family, default themes of the right family', () => {
    expect(isHighContrast(HIGH_CONTRAST_THEMES.dark)).toBe(true);
    expect(isHighContrast(HIGH_CONTRAST_THEMES.light)).toBe(true);
    expect(themeFor('light', HIGH_CONTRAST_THEMES.dark)).toBe('baku-light');
    expect(themeFor('dark', 'nope')).toBe('baku-dark');
    expect(themeFor('dark', 'vs-dark')).toBe('vs-dark');
    for (const kind of ['dark', 'light'] as const)
      expect(THEMES.find((t) => t.id === DEFAULT_THEMES[kind])?.kind).toBe(kind);
  });

  it.each(Object.values(HIGH_CONTRAST_THEMES))('%s: WCAG contrasts', (id) => {
    const v = computed(id);
    const surfaces = [
      'bg',
      'bg-elev',
      'bg-elev-2',
      'bg-hover',
      'editor-bg',
      'editor-line-highlight',
    ];
    for (const bg of surfaces) {
      for (const text of ['text', 'text-muted', 'text-faint'])
        expect(contrastRatio(v[text], v[bg]), `${text} / ${bg}`).toBeGreaterThanOrEqual(7);
      for (const [name, color] of Object.entries(v)) {
        if (/^(syn-|error$|warn$|info$|ok$|accent$|editor-line-number$)/.test(name))
          expect(contrastRatio(color, v[bg]), `${name} / ${bg}`).toBeGreaterThanOrEqual(4.5);
        if (/^(lane-|border)/.test(name))
          expect(contrastRatio(color, v[bg]), `${name} / ${bg}`).toBeGreaterThanOrEqual(3);
      }
    }
    // Selected code stays readable.
    for (const [name, color] of Object.entries(v))
      if (name.startsWith('syn-'))
        expect(
          contrastRatio(color, v['editor-selection']),
          `${name} / selection`,
        ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['editor-cursor'], v['editor-bg'])).toBeGreaterThanOrEqual(7);
    // Hidden symbols (issue #63): whitespace and guides at 3:1 (non-text contrast).
    for (const name of ['editor-whitespace', 'editor-indent-guide-active'])
      expect(contrastRatio(v[name], v['editor-bg']), name).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(v['accent'], v['on-accent'])).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(v['error'], v['on-error'])).toBeGreaterThanOrEqual(7);
  });

  // The main and dangerous buttons, in every theme.
  it.each([...THEMES.map((theme) => theme.id), ...SEASONAL_VARIANTS])(
    '%s: text on the accent and on an error (WCAG AA)',
    (id) => {
      const v = computed(id);
      expect(contrastRatio(v['accent'], v['on-accent'])).toBeGreaterThanOrEqual(4.5);
      // Hovered: the tint goes away from the text (`solarized-light` has a dark one).
      expect(
        contrastRatio(hoverColour(v['accent'], v['accent-hover-tint']), v['on-accent']),
        'hover',
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v['error'], v['on-error'])).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('leaves the text on the accent to the families, not to `:root`', () => {
    const root = block('baku-dark');
    expect(root['on-accent']).toBeUndefined();
    expect(root['on-error']).toBeUndefined();
  });

  it.each(['dark', 'light'] as const)(
    '%s family: readable text on every accent offered',
    (kind) => {
      for (const name of ACCENTS) {
        const accent = new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(family(kind))![1];
        const { text, hoverTint } = accentColors(accent)!;
        expect(contrastRatio(accent, text), accent).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(hoverColour(accent, hoverTint), text),
          `${accent} hovered`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  // Hidden symbols (issue #63): whitespace dots and arrows discreet but visible, the guide of the
  // cursor's block above the others, invisible characters framed at 3:1 at least (WCAG 1.4.11)
  // on the editor and on the current line.
  it.each([...THEMES.map((theme) => theme.id), ...SEASONAL_VARIANTS])(
    '%s: whitespace, guides and invisible characters',
    (id) => {
      const v = computed(id);
      const bg = v['editor-bg'];
      expect(contrastRatio(v['editor-whitespace'], bg), 'whitespace').toBeGreaterThanOrEqual(1.5);
      expect(contrastRatio(v['editor-whitespace'], bg), 'whitespace / text').toBeLessThan(
        contrastRatio(v['text'], bg),
      );
      expect(contrastRatio(v['editor-indent-guide-active'], bg), 'active guide').toBeGreaterThan(
        contrastRatio(v['editor-indent-guide'], bg),
      );
      for (const surface of ['editor-bg', 'editor-line-highlight'])
        expect(
          contrastRatio(v['editor-invisible'], v[surface]),
          `invisible / ${surface}`,
        ).toBeGreaterThanOrEqual(3);
    },
  );

  it.each([...Object.values(DEFAULT_THEMES), ...SEASONAL_VARIANTS])(
    '%s: accent and editor contrasts (WCAG AA)',
    (id) => {
      const v = computed(id);
      // The accent as text or focus ring on the surfaces.
      for (const bg of ['bg', 'bg-elev', 'bg-elev-2', 'editor-bg'])
        expect(contrastRatio(v['accent'], v[bg]), `accent / ${bg}`).toBeGreaterThanOrEqual(4.5);
      for (const bg of ['bg', 'bg-elev', 'bg-elev-2']) {
        expect(contrastRatio(v['text'], v[bg]), `text / ${bg}`).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(v['text-muted'], v[bg]), `text-muted / ${bg}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
      // Every syntax colour readable on the editor, and on the current line.
      for (const bg of ['editor-bg', 'editor-line-highlight'])
        for (const [name, color] of Object.entries(v))
          if (name.startsWith('syn-'))
            expect(contrastRatio(color, v[bg]), `${name} / ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v['editor-cursor'], v['editor-bg'])).toBeGreaterThanOrEqual(3);
    },
  );
});
