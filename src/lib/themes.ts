// From Gitsune ae9906a `src/lib/themes.ts`; differences: English comments, Baku palettes
// (lavender) instead of Gitsune's, Visual Studio palettes from Makeneko 08ae795, "Seasons"
// themes (variant of the occasion of the day, @bestiaire/seasons).
// The list of the application themes; the colours are in styles/themes.css.
import { OCCASIONS, type Occasion } from '@bestiaire/seasons';

export type ThemeKind = 'light' | 'dark';

export interface ThemeInfo {
  id: string;
  kind: ThemeKind;
  /** Proper name (Darcula, Nord…); otherwise translated (`common.themes.<id>`, themeName.ts). */
  name?: string;
  /** High contrast (accessibility): accent imposed by the theme. */
  highContrast?: boolean;
}

export const THEMES: ThemeInfo[] = [
  { id: 'baku-dark', kind: 'dark' },
  { id: 'darcula', kind: 'dark', name: 'Darcula' },
  { id: 'one-dark', kind: 'dark', name: 'One Dark' },
  { id: 'nord', kind: 'dark', name: 'Nord' },
  { id: 'solarized-dark', kind: 'dark' },
  { id: 'github-dark', kind: 'dark' },
  { id: 'vs-dark', kind: 'dark' },
  { id: 'seasonal-dark', kind: 'dark' },
  { id: 'high-contrast-dark', kind: 'dark', highContrast: true },
  { id: 'baku-light', kind: 'light' },
  { id: 'intellij-light', kind: 'light' },
  { id: 'github-light', kind: 'light' },
  { id: 'solarized-light', kind: 'light' },
  { id: 'vs-light', kind: 'light' },
  { id: 'seasonal-light', kind: 'light' },
  { id: 'high-contrast-light', kind: 'light', highContrast: true },
];

/** High contrast theme of each family (used when the system asks for one). */
export const HIGH_CONTRAST_THEMES: Record<ThemeKind, string> = {
  dark: 'high-contrast-dark',
  light: 'high-contrast-light',
};

/** Is it a high contrast theme? */
export const isHighContrast = (id: string) => !!THEMES.find((t) => t.id === id)?.highContrast;

export const DEFAULT_THEMES: Record<ThemeKind, string> = {
  dark: 'baku-dark',
  light: 'baku-light',
};

/** Theme of this family: the chosen one if it exists (and is of the right family). */
export function themeFor(kind: ThemeKind, id: string | undefined) {
  const theme = THEMES.find((t) => t.id === id);
  return theme?.kind === kind ? theme.id : DEFAULT_THEMES[kind];
}

/** "Seasons" themes: their colours follow the occasion of the day (styles/themes.css). */
export const SEASONAL_THEMES: Record<ThemeKind, string> = {
  dark: 'seasonal-dark',
  light: 'seasonal-light',
};

/** Accents offered in the settings: branch colours of the theme (variables), as in Gitsune. */
export const ACCENTS = [
  '--lane-3',
  '--lane-0',
  '--lane-1',
  '--lane-2',
  '--lane-6',
  '--lane-5',
  '--lane-4',
];

/** Is it a "Seasons" theme (the one chosen, or the variant of an occasion)? */
export const isSeasonal = (id: string) => id.startsWith('seasonal-');

/**
 * Palette applied for a theme: the variant of the occasion for a "Seasons" theme
 * (`seasonal-dark-christmas`…), the theme itself otherwise.
 */
export const seasonalPalette = (id: string, occasion: Occasion) =>
  id === SEASONAL_THEMES.dark || id === SEASONAL_THEMES.light ? `${id}-${occasion}` : id;

/** Every variant of the "Seasons" themes (one per family and occasion). */
export const SEASONAL_VARIANTS = Object.values(SEASONAL_THEMES).flatMap((id) =>
  OCCASIONS.map((occasion) => seasonalPalette(id, occasion)),
);
