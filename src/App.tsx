import { useEffect, useState } from 'react';
import { useTheme } from './hooks/useTheme';
import { describeError, useT } from './i18n';
import { backend } from './lib/backend';
import type { AppInfo } from './lib/types';
import { useSettings } from './store/settings';

/** Application shell (temporary start page until the IDE layout, issue #9). */
export function App() {
  // Applies the theme, accessibility settings and text size on <html>.
  useTheme();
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
  );
}
