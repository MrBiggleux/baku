/*
 * Demo engine: simulated workspaces in memory. It shows the whole UI in a browser
 * (`npm run dev`), without Tauri, for development and screenshots.
 *
 * Internal state is never exposed: every method returns a copy (structuredClone), so that
 * React sees new objects and the UI cannot modify the state by mistake.
 */
import type { AppInfo } from '../types';
import type { Backend } from './index';

const info: AppInfo = { version: __APP_VERSION__, platform: 'web' };

export const demoBackend: Backend = {
  appInfo: async () => structuredClone(info),
  // No-op in the browser: the browser's own zoom (Ctrl +) plays that role.
  setZoom: async () => {},
};
