import { useEffect } from 'react';
import { DragGhost } from './components/DragGhost';
import { StartPage } from './components/StartPage';
import { Dock } from './components/dock/Dock';
import { StatusBar } from './components/shell/StatusBar';
import { TitleBar } from './components/shell/TitleBar';
import { useTheme } from './hooks/useTheme';
import { useSettings } from './store/settings';

/** Application shell: the dock panels around the centre (start page until the editor). */
export function App() {
  // Applies the theme, accessibility settings and text size on <html>.
  useTheme();
  const language = useSettings((s) => s.language);

  // The document language follows the UI language (screen readers, hyphenation).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    <>
      <div className="shell">
        <TitleBar />
        <div className="shell-body">
          <Dock center={<StartPage />} />
        </div>
        <StatusBar />
      </div>
      <DragGhost />
    </>
  );
}
