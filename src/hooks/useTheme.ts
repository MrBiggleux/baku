// From Gitsune ae9906a `src/hooks/useTheme.ts`; differences: English comments, stronger focus
// (`data-focus`) and text size (window zoom through the backend contract) from Makeneko
// 08ae795, density also exposed as `data-density`, "Seasons" themes and their sky (`useSkyState`,
// from Datanuki 6a39788 `useSnowState`, without the lite display Baku does not have).
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { accentColors } from '../lib/contrast';
import { backend } from '../lib/backend';
import {
  HIGH_CONTRAST_THEMES,
  isHighContrast,
  seasonalPalette,
  themeFor,
  type ThemeKind,
} from '../lib/themes';
import { skyState, type SkyState } from '../lib/seasons';
import { CODE_FONTS, ROW_HEIGHTS, useSettings } from '../store/settings';
import { useOccasion } from './useSeason';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const contrastQuery = window.matchMedia('(prefers-contrast: more)');
/** Forced colours: Windows contrast themes (the browser imposes its colours). */
const forcedQuery = window.matchMedia('(forced-colors: active)');

/**
 * Follows a media query. React tip: `useSyncExternalStore` subscribes a component to an
 * external source (here the browser) and re-renders it when the value changes.
 */
function useMedia(query: MediaQueryList) {
  return useSyncExternalStore(
    (notify) => {
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => query.matches,
  );
}

/**
 * System forced colours followed (setting "System high contrast"): Baku then uses the colours
 * of the contrast theme (styles/themes.css, `data-forced`).
 */
export function useForcedColors(): boolean {
  const follow = useSettings((s) => s.systemContrast);
  return useMedia(forcedQuery) && follow;
}

/**
 * Displayed family: the one of the chosen mode, or the system one. With forced colours, the
 * one of the contrast theme (the browser reflects it in `prefers-color-scheme`).
 */
export function useThemeKind(): ThemeKind {
  const theme = useSettings((s) => s.theme);
  const systemDark = useMedia(darkQuery);
  const forced = useForcedColors();
  if (forced || theme === 'system') return systemDark ? 'dark' : 'light';
  return theme;
}

/**
 * Displayed palette for the family `kind`: the chosen theme (for a "Seasons" theme, the variant
 * of the occasion of the day), or the high contrast one when the system asks for it (and the
 * setting follows it).
 */
export function useThemePalette(kind: ThemeKind): string {
  const chosen = useSettings((s) => (kind === 'dark' ? s.darkTheme : s.lightTheme));
  const follow = useSettings((s) => s.systemContrast);
  // React tip: two separate calls, never `a || useMedia(…)` (a hook is never called under a
  // condition: the order of the hooks must stay the same on every render).
  const contrast = useMedia(contrastQuery);
  const forced = useMedia(forcedQuery);
  const occasion = useOccasion();
  return follow && (contrast || forced)
    ? HIGH_CONTRAST_THEMES[kind]
    : seasonalPalette(themeFor(kind, chosen), occasion);
}

/** The system asks for high contrast. */
export const useSystemContrast = () => useMedia(contrastQuery);

/** A system contrast theme imposes its colours (Windows). */
export const useSystemForcedColors = () => useMedia(forcedQuery);

/** Animations on: setting of the application and preference of the system. */
export function useAnimations() {
  const enabled = useSettings((s) => s.animations);
  const reduced = useMedia(motionQuery);
  return enabled && !reduced;
}

/** Sky of the "Seasons" themes: shown, or why not (lib/seasons.ts `skyState`). */
export function useSkyState(): SkyState {
  const setting = useSettings((s) => s.seasonalSky);
  const animations = useSettings((s) => s.animations);
  const reducedMotion = useMedia(motionQuery);
  const palette = useThemePalette(useThemeKind());
  return skyState({ setting, palette, animations, reducedMotion });
}

/**
 * Applies the appearance settings on `<html>`: theme (`data-palette`, `data-kind`, see
 * styles/themes.css), forced colours (`data-forced`), animations (`data-motion`), focus
 * (`data-focus`), density (`data-density`), CSS variables, and the text size (window zoom).
 */
export function useTheme(): ThemeKind {
  // React tip: one narrow selector per field rather than `useSettings()`, which would
  // re-render on every change of any setting.
  const chosenAccent = useSettings((s) => s.accent);
  const density = useSettings((s) => s.density);
  const codeFont = useSettings((s) => s.codeFont);
  const codeSize = useSettings((s) => s.codeSize);
  const textScale = useSettings((s) => s.textScale);
  const strongFocus = useSettings((s) => s.strongFocus);
  const animations = useAnimations();
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const forced = useForcedColors();
  const highContrast = isHighContrast(palette);
  // High contrast: the accent of the theme, chosen to stay readable.
  const accent = highContrast ? '' : chosenAccent;
  const focus = strongFocus || highContrast || forced ? 'strong' : 'normal';

  // Before painting (React tip: `useLayoutEffect`), so the previous theme is never shown for
  // an instant.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.kind = kind;
    root.dataset.palette = palette;
    if (forced) root.dataset.forced = 'on';
    else delete root.dataset.forced;
    root.dataset.motion = animations ? 'on' : 'off';
    root.dataset.focus = focus;
    root.dataset.density = density;
    if (accent) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    // The text on a custom accent and its hover follow it; otherwise the values of the theme.
    const colors = accentColors(accent);
    if (colors) {
      root.style.setProperty('--on-accent', colors.text);
      root.style.setProperty('--accent-hover-tint', colors.hoverTint);
    } else {
      root.style.removeProperty('--on-accent');
      root.style.removeProperty('--accent-hover-tint');
    }
    root.style.setProperty('--font-code', CODE_FONTS[codeFont] ?? CODE_FONTS.system);
    root.style.setProperty('--code-size', `${codeSize}px`);
    root.style.setProperty('--row-height', `${ROW_HEIGHTS[density] ?? ROW_HEIGHTS.normal}px`);
  }, [kind, palette, forced, accent, density, codeFont, codeSize, animations, focus]);

  // Text size: zoom of the window (like Ctrl+ in a browser), through the engine.
  useLayoutEffect(() => {
    void backend.setZoom(textScale);
  }, [textScale]);

  return kind;
}
