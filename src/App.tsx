import { MotionConfig } from 'motion/react';
import { useEffect, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmHost } from './components/ConfirmHost';
import { ContextMenu } from './components/Menu';
import { Toasts } from './components/Toasts';
import { TooltipLayer } from './components/TooltipLayer';
import { useCommandShortcuts } from './hooks/useCommandShortcuts';
import { useAnimations, useTheme } from './hooks/useTheme';
import { describeError, useT } from './i18n';
import { backend } from './lib/backend';
import type { AppInfo } from './lib/types';
import { useSettings } from './store/settings';

/** Application shell (temporary start page until the IDE layout, issue #9). */
export function App() {
  // Applies the theme, accessibility settings and text size on <html>.
  useTheme();
  // Keyboard shortcuts of the registered commands (lib/commands.ts).
  useCommandShortcuts();
  const animations = useAnimations();
  const t = useT();
  const language = useSettings((s) => s.language);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    void backend.appInfo().then(setInfo, setError);
  }, []);

  // The document language follows the UI language (screen readers, hyphenation).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    // React tip: `MotionConfig` sets every `motion` animation of the tree below: none when the
    // animations are off (setting, or "reduce motion" of the system).
    <MotionConfig reducedMotion={animations ? 'never' : 'always'}>
      <main className="start">
        <img src="/baku.svg" alt="" width={96} height={96} />
        <h1>Baku</h1>
        <p className="muted">{t('common.tagline')}</p>
        <p className="faint" aria-live="polite">
          {error
            ? describeError(error, t)
            : info
              ? t('common.version', { version: info.version })
              : t('common.loading')}
        </p>
      </main>
      {/* Hosts of the UI kit: invisible until something shows a toast, a menu, a confirmation,
          a tooltip or the command palette. */}
      <Toasts />
      <ConfirmHost />
      <ContextMenu />
      <CommandPalette />
      <TooltipLayer />
    </MotionConfig>
  );
}
