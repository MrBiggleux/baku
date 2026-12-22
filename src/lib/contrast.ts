// Text colour on a custom accent (Settings › Appearance): a theme chooses its own, a colour picked
// by the user may be anything.

/** Text colours on an accent, as the two families of themes.css (`--on-accent`). */
const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#14111f';
/** For the few mid-tones where neither reaches AA: black always does when white does not. */
const DARKEST_TEXT = '#000000';

/** Minimum contrast of a text (WCAG 2.2 AA). */
const AA = 4.5;

/** Relative luminance (WCAG 2.2) of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio (WCAG 2.2) between two `#rrggbb` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Colours that go with an accent (variables of themes.css). */
export interface AccentColors {
  /** `--on-accent`: the most readable text, 4.5:1 or more on any accent. */
  text: string;
  /** `--accent-hover-tint`: mixed into the accent on hover, away from the text. */
  hoverTint: string;
}

/** Colours of a custom accent; `null`: not a `#rrggbb` colour, the theme's own ones stay. */
export function accentColors(accent: string): AccentColors | null {
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return null;
  const light = contrastRatio(accent, LIGHT_TEXT);
  const dark = contrastRatio(accent, DARK_TEXT);
  // The tints are those of the two families in themes.css.
  if (light >= dark && light >= AA) return { text: LIGHT_TEXT, hoverTint: 'black 15%' };
  return { text: dark >= AA ? DARK_TEXT : DARKEST_TEXT, hoverTint: 'white 20%' };
}
