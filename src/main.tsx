import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/themes.css';
import './styles/app.css';
import './styles/kit.css';
import './styles/dock.css';
import './styles/shell.css';
import { seedDemoRecent } from './store/workspace';

// Demo mode (browser): the simulated workspaces appear as recent ones.
void seedDemoRecent();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
