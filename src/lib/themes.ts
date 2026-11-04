// From Gitsune ae9906a `src/lib/themes.ts`; differences: English comments, Baku palettes
// (lavender) instead of Gitsune's, Visual Studio palettes from Makeneko 08ae795.
// The list of the application themes; the colours are in styles/themes.css.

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
  { id: 'high-contrast-dark', kind: 'dark', highContrast: true },
  { id: 'baku-light', kind: 'light' },
  { id: 'intellij-light', kind: 'light' },
  { id: 'github-light', kind: 'light' },
  { id: 'solarized-light', kind: 'light' },
  { id: 'vs-light', kind: 'light' },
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
