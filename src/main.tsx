import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadLanguage } from './i18n';
import { useSettings } from './store/settings';
import './styles/themes.css';
import './styles/app.css';
import './styles/kit.css';
import './styles/dock.css';
import './styles/shell.css';
import './styles/settings.css';
import './styles/updates.css';
// Seasons and holidays (@bestiaire/seasons): sky and accessory of the logo.
import '../vendor/bestiaire/packages/seasons/src/seasons.css';
import { startFsWatch } from './store/fsWatch';
import { startJumpList } from './store/jumpList';
import { startIngest } from './store/logIngest';
import { restoreTabs, seedDemoRecent } from './store/workspace';
import { startLanguageSettings } from './store/workspaceSettings';

// The texts of the UI language first (every language is loaded on demand, French too): what
// starts below may already translate a text (a tab, a notification).
void loadLanguage(useSettings.getState().language).finally(() => {
  // Demo mode (browser): the simulated workspaces appear as recent ones.
  void seedDemoRecent();
  // Workspaces of the tabs left open in the last session.
  restoreTabs();
  // Live sync with the file system: one watcher per workspace tab.
  startFsWatch();
  // Exclusions and JSON schema downloads given to the engine (issue #72).
  startLanguageSettings();
  // Network reception of logs (issue #60), only when the user turned it on.
  startIngest();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // Windows: the recent workspaces in the Jump List of the taskbar button (title translated).
  void startJumpList();
});
