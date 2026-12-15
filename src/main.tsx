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
import { startFsWatch } from './store/fsWatch';
import { startJumpList } from './store/jumpList';
import { startIngest } from './store/logIngest';
import { restoreTabs, seedDemoRecent } from './store/workspace';
import { startLanguageSettings } from './store/workspaceSettings';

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

// The texts of the UI language first (French is bundled, the others are loaded on demand).
void loadLanguage(useSettings.getState().language).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // Windows: the recent workspaces in the Jump List of the taskbar button (title translated).
  void startJumpList();
});
