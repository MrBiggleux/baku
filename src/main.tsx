import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/themes.css';
import './styles/app.css';
import './styles/kit.css';
import './styles/dock.css';
import './styles/shell.css';
import './styles/settings.css';
import './styles/updates.css';
import { startFsWatch } from './store/fsWatch';
import { restoreTabs, seedDemoRecent } from './store/workspace';
import { startIntegrations } from './store/integrations';

// Demo mode (browser): the simulated workspaces appear as recent ones.
void seedDemoRecent();
// Workspaces of the tabs left open in the last session.
restoreTabs();
// Live sync with the file system: one watcher per workspace tab.
startFsWatch();
// Integrations (issue #49): only what is turned on (the webhook notifier), loaded lazily.
startIntegrations();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
