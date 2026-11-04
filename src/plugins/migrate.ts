// Once (issue #56): the integrations of #49 turned on in Settings › Integrations
// (`baku.integrations` of the local storage) become the built-in plugins they now are, enabled
// for the user with their permissions approved (the user had turned them on; the plugins only
// do what the integrations did). Their settings and secrets are moved by the engine
// (`src-tauri/src/connectors/migrate.rs`). The old key is removed once done, so it never runs
// again; on a failure it stays and is tried at the next start.
import { backend } from '../lib/backend';

export const INTEGRATIONS_KEY = 'baku.integrations';

const PLUGINS: Record<string, string> = {
  jira: 'baku.jira',
  confluence: 'baku.confluence',
  github: 'baku.github',
  webhooks: 'baku.webhooks',
};

/** Ids of the plugins to enable, from the old stored state (persisted zustand store). */
export function enabledIntegrations(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const enabled = (JSON.parse(stored) as { state?: { enabled?: Record<string, unknown> } }).state
      ?.enabled;
    return Object.entries(enabled ?? {})
      .filter(([id, on]) => on === true && PLUGINS[id])
      .map(([id]) => PLUGINS[id]);
  } catch {
    return [];
  }
}

/** Moves the enabled integrations to the plugins; `true` when something changed. */
export async function migrateIntegrations(): Promise<boolean> {
  let stored: string | null;
  try {
    stored = localStorage.getItem(INTEGRATIONS_KEY);
  } catch {
    return false;
  }
  if (stored === null) return false;
  const ids = enabledIntegrations(stored);
  try {
    for (const id of ids) await backend.plugins.setEnabled(id, null, true, true);
    localStorage.removeItem(INTEGRATIONS_KEY);
  } catch {
    // Tried again at the next start.
  }
  return ids.length > 0;
}
