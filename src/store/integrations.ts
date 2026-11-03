// Integrations (issue #49): Jira, Confluence, GitHub and webhooks, each turned on in Settings ›
// Integrations and off by default. Turned off, nothing of them runs: their panels show how to
// turn them on, the editor asks for no issue, the engine builds its connectors on first use, and
// the webhook notifier is not even loaded (ADR 0008, and the built-in plugins of ADR 0010).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DeviceLogin } from '@bestiaire/connectors';
import { describeError, t } from '../i18n';
import { backend } from '../lib/backend';
import { notify } from './toasts';
import type {
  ConnectorConfigs,
  ConnectorId,
  ConnectorsState,
  IntegrationId,
  RepoInfo,
  WebhookInput,
  WebhookView,
} from '../lib/connectors/types';

interface IntegrationsState {
  enabled: Record<IntegrationId, boolean>;
  setEnabled: (id: IntegrationId, on: boolean) => void;
}

const OFF: Record<IntegrationId, boolean> = {
  jira: false,
  confluence: false,
  github: false,
  webhooks: false,
};

export const useIntegrations = create<IntegrationsState>()(
  persist(
    (set) => ({
      enabled: OFF,
      setEnabled: (id, on) => set((s) => ({ enabled: { ...s.enabled, [id]: on } })),
    }),
    {
      name: 'baku.integrations',
      version: 1,
      merge: (saved, current) => ({
        ...current,
        enabled: { ...OFF, ...((saved as Partial<IntegrationsState>)?.enabled ?? {}) },
      }),
      partialize: (s) => ({ enabled: s.enabled }),
    },
  ),
);

/** React tip: a narrow selector, one boolean: the component re-renders when it changes only. */
export const useEnabled = (id: IntegrationId) => useIntegrations((s) => s.enabled[id]);

interface ConnectorsStore {
  /** What the engine offers (`null` until first asked). */
  state: ConnectorsState | null;
  configs: Partial<ConnectorConfigs>;
  /** Repository of each workspace root (branch, remotes). */
  repos: Record<string, RepoInfo>;
  loadState: () => Promise<ConnectorsState>;
  loadConfig: <K extends ConnectorId>(id: K) => Promise<ConnectorConfigs[K]>;
  saveConfig: <K extends ConnectorId>(id: K, config: ConnectorConfigs[K]) => Promise<void>;
  loadRepo: (root: string, force?: boolean) => Promise<RepoInfo>;
  /** Result of the last connection test of each site or account (by id). */
  tests: Record<string, { ok: boolean; text: string; running?: boolean }>;
  test: (id: ConnectorId, itemId: string) => Promise<void>;
  /** GitHub device-code login in progress: the code to type on GitHub's page. */
  login: DeviceLogin | null;
  startLogin: (host: string) => Promise<void>;
  cancelLogin: () => void;
  /** Webhooks of each workspace (path of what was opened). */
  webhooks: Record<string, WebhookView[]>;
  loadWebhooks: (workspace: string) => Promise<void>;
  saveWebhooks: (workspace: string, hooks: WebhookInput[]) => Promise<boolean>;
  testWebhook: (workspace: string, id: string, title: string) => Promise<void>;
}

/** Settings of the connectors as the engine shows them (never a token: `hasToken`). */
export const useConnectors = create<ConnectorsStore>()((set, get) => ({
  state: null,
  configs: {},
  repos: {},
  async loadState() {
    const known = get().state;
    if (known) return known;
    const state = await backend.connectors.state();
    set({ state });
    return state;
  },
  async loadConfig(id) {
    const known = get().configs[id];
    if (known) return known;
    const config = await backend.connectors.getConfig(id);
    set((s) => ({ configs: { ...s.configs, [id]: config } }));
    return config;
  },
  async saveConfig(id, config) {
    const saved = await backend.connectors.setConfig(id, config);
    set((s) => ({ configs: { ...s.configs, [id]: saved } }));
  },
  async loadRepo(root, force) {
    const known = get().repos[root];
    if (known && !force) return known;
    const info = await backend.connectors.repoInfo(root);
    set((s) => ({ repos: { ...s.repos, [root]: info } }));
    return info;
  },

  tests: {},
  async test(id, itemId) {
    const put = (result: { ok: boolean; text: string; running?: boolean }) =>
      set((s) => ({ tests: { ...s.tests, [itemId]: result } }));
    put({ ok: true, text: '', running: true });
    const c = backend.connectors;
    try {
      if (id === 'github') {
        const check = await c.githubTest({ accountId: itemId });
        const missing = check.missingScopes.length
          ? ` ${t('connectors.accounts.missingScopes', { scopes: check.missingScopes.join(', ') })}`
          : '';
        put({
          ok: !missing,
          text: t('connectors.accounts.signedInAs', { user: check.login }) + missing,
        });
      } else {
        const result =
          id === 'jira'
            ? await c.jiraTest({ siteId: itemId })
            : await c.confluenceTest({ siteId: itemId });
        put({
          ok: true,
          text: result.user
            ? t('connectors.accounts.signedInAs', { user: result.user })
            : t('connectors.accounts.reachable', { server: result.serverTitle ?? '' }),
        });
      }
    } catch (error) {
      put({ ok: false, text: describeError(error, t) });
    }
  },

  login: null,
  async startLogin(host) {
    const c = backend.connectors;
    try {
      const login = await c.githubLoginStart({ host });
      set({ login });
      const result = await c.githubLoginWait({ flowId: login.flowId });
      set((s) => ({ login: null, configs: { ...s.configs, github: undefined } }));
      await get().loadConfig('github');
      notify.success(t('connectors.accounts.signedInAs', { user: result.check.login }));
    } catch (error) {
      set({ login: null });
      if ((error as { code?: string })?.code !== 'cancelled')
        notify.error(t('connectors.accounts.loginFailed'), error);
    }
  },
  cancelLogin() {
    const login = get().login;
    if (login) void backend.connectors.githubLoginCancel({ flowId: login.flowId });
    set({ login: null });
  },

  webhooks: {},
  async loadWebhooks(workspace) {
    const hooks = await backend.connectors.webhooks(workspace);
    set((s) => ({ webhooks: { ...s.webhooks, [workspace]: hooks } }));
  },
  async saveWebhooks(workspace, hooks) {
    try {
      const saved = await backend.connectors.setWebhooks(workspace, hooks);
      set((s) => ({ webhooks: { ...s.webhooks, [workspace]: saved } }));
      notify.flash(t('connectors.saved'));
      return true;
    } catch (error) {
      notify.error(t('connectors.saveFailed'), error);
      return false;
    }
  },
  async testWebhook(workspace, id, title) {
    try {
      const [delivery] = await backend.connectors.sendWebhooks(
        workspace,
        { event: 'build', status: 'succeeded', title, text: '', workspace, durationMs: null },
        id,
      );
      if (!delivery) notify.warning(t('connectors.webhooks.saveFirst'));
      else if (delivery.error) notify.error(t('connectors.webhooks.failed'), delivery.error);
      else if (delivery.status !== null && delivery.status >= 300)
        notify.warning(t('connectors.webhooks.refused', { status: String(delivery.status) }));
      else
        notify.success(
          t('connectors.webhooks.delivered', { status: String(delivery.status ?? '') }),
        );
    } catch (error) {
      notify.error(t('connectors.webhooks.failed'), error);
    }
  },
}));

/**
 * At start-up: the webhook notifier is loaded when webhooks are on (now or later), never
 * otherwise.
 */
export function startIntegrations() {
  let started = false;
  const start = () => {
    if (started || !useIntegrations.getState().enabled.webhooks) return;
    started = true;
    void import('./webhookNotifier').then((m) => m.startWebhookNotifier());
  };
  start();
  useIntegrations.subscribe(start);
}
