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
import { restoreTabs, seedDemoRecent } from './store/workspace';

// Demo mode (browser): the simulated workspaces appear as recent ones.
void seedDemoRecent();
// Workspaces of the tabs left open in the last session.
restoreTabs();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
