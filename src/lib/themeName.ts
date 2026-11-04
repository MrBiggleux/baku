// From Gitsune ae9906a `src/lib/themeName.ts`; differences: English comments.
import { t, type MessageKey } from '../i18n';
import type { ThemeInfo } from './themes';

/**
 * Displayed name of a theme, in the UI language. Kept apart from themes.ts: that one is
 * imported by the settings store, which the i18n imports in turn (circular import).
 */
export const themeName = (theme: ThemeInfo) =>
  theme.name ?? t(`common.themes.${theme.id}` as MessageKey);
