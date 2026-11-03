// Settings › Integrations (issue #49): each integration turned on or off (off by default), the
// Jira and Confluence sites (Cloud or Server, the hosting chosen by the user), the GitHub accounts
// (personal token, or the device-code login when Baku's OAuth app is configured), and the
// webhooks of the current workspace. Tokens and webhook addresses go to the OS keychain through
// the engine: the forms only know whether one is saved (`hasToken`, `hasUrl`).
import { CheckCircle2, CircleAlert, Copy, KeyRound, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type {
  AtlassianAuth,
  ConfluenceSite,
  Deployment,
  GitHubAccount,
  JiraSite,
} from '@bestiaire/connectors';
import { useT } from '../../i18n';
import {
  AUTH_KINDS,
  editableWebhooks,
  hasSavedToken,
  lenderFor,
  newConfluenceSite,
  newGitHubAccount,
  newJiraSite,
  newWebhook,
  proposedDeployment,
  withAuthKind,
  type AuthKind,
} from '../../lib/connectors/accounts';
import {
  INTEGRATIONS,
  type ConnectorId,
  type IntegrationId,
  type WebhookEvent,
  type WebhookInput,
  type WebhookKind,
} from '../../lib/connectors/types';
import { useConnectors, useEnabled, useIntegrations } from '../../store/integrations';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { Field, Segmented, Setting, Switch } from '../ui';
import '../../styles/connectors.css';

export function IntegrationsSettings() {
  const t = useT();
  return (
    <div className="settings-section cx-settings">
      <p className="faint">{t('connectors.settings.intro')}</p>
      {INTEGRATIONS.map((id) => (
        <Integration key={id} id={id} />
      ))}
    </div>
  );
}

function Integration({ id }: { id: IntegrationId }) {
  const t = useT();
  const on = useEnabled(id);
  return (
    <>
      <h3>{t(`connectors.${id}.name`)}</h3>
      <Setting
        title={t('connectors.settings.enable', { name: t(`connectors.${id}.name`) })}
        desc={t(`connectors.${id}.about`)}
      >
        <Switch
          label={t(`connectors.${id}.name`)}
          on={on}
          onChange={(value) => useIntegrations.getState().setEnabled(id, value)}
        />
      </Setting>
      {on && id === 'jira' && <AtlassianSites id="jira" />}
      {on && id === 'confluence' && <AtlassianSites id="confluence" />}
      {on && id === 'github' && <GitHubAccounts />}
      {on && id === 'webhooks' && <Webhooks />}
    </>
  );
}

/** Test result of a site or account. */
function TestResult({ itemId }: { itemId: string }) {
  const result = useConnectors((s) => s.tests[itemId]);
  if (!result || result.running) return null;
  return (
    <p className={`cx-test ${result.ok ? 'ok' : 'error'}`} role="status">
      {result.ok ? <CheckCircle2 size={14} aria-hidden /> : <CircleAlert size={14} aria-hidden />}
      {result.text}
    </p>
  );
}

function TokenField({
  label,
  saved,
  value,
  onChange,
}: {
  label: string;
  saved: boolean;
  value: string;
  onChange: (token: string) => void;
}) {
  const t = useT();
  return (
    <Field label={label} help={saved ? t('connectors.accounts.tokenSaved') : undefined}>
      <input
        className="input"
        type="password"
        autoComplete="off"
        value={value}
        placeholder={saved ? '••••••••' : ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

function ItemActions({
  id,
  itemId,
  dirty,
  onSave,
  onRemove,
}: {
  id: ConnectorId;
  itemId: string;
  dirty: boolean;
  onSave: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const running = useConnectors((s) => s.tests[itemId]?.running ?? false);
  return (
    <div className="cx-row-line">
      <button type="button" className="btn small primary" disabled={!dirty} onClick={onSave}>
        {t('connectors.save')}
      </button>
      <button
        type="button"
        className="btn small"
        disabled={dirty || running}
        onClick={() => void useConnectors.getState().test(id, itemId)}
      >
        {t('connectors.accounts.test')}
      </button>
      <span className="grow" />
      <button type="button" className="btn small ghost" onClick={onRemove}>
        <Trash2 size={14} />
        {t('connectors.remove')}
      </button>
    </div>
  );
}

/** Jira or Confluence sites: one form per site, saved one at a time. */
function AtlassianSites({ id }: { id: 'jira' | 'confluence' }) {
  const t = useT();
  const config = useConnectors((s) => s.configs[id]);
  const jira = useConnectors((s) => s.configs.jira);
  useEffect(() => {
    void useConnectors.getState().loadConfig(id);
    if (id === 'confluence') void useConnectors.getState().loadConfig('jira');
  }, [id]);
  const [drafts, setDrafts] = useState<(JiraSite | ConfluenceSite)[] | null>(null);
  const sites = drafts ?? config?.sites ?? [];
  const save = async (next: (JiraSite | ConfluenceSite)[]) => {
    try {
      await useConnectors.getState().saveConfig(id, { sites: next } as never);
      setDrafts(null);
      notify.flash(t('connectors.saved'));
    } catch (error) {
      notify.error(t('connectors.saveFailed'), error);
    }
  };
  const saved = config?.sites ?? [];
  return (
    <div className="cx-items">
      {sites.map((site, index) => (
        <SiteForm
          key={site.id}
          id={id}
          site={site}
          lender={id === 'confluence' ? lenderFor(site, jira?.sites ?? []) : null}
          dirty={JSON.stringify(site) !== JSON.stringify(saved.find((s) => s.id === site.id))}
          onChange={(next) => setDrafts(sites.map((s, i) => (i === index ? next : s)))}
          onSave={() =>
            void save(sites.filter((s) => saved.some((o) => o.id === s.id) || s.id === site.id))
          }
          onRemove={() => void save(saved.filter((s) => s.id !== site.id))}
        />
      ))}
      <button
        type="button"
        className="btn small"
        onClick={() => setDrafts([...sites, id === 'jira' ? newJiraSite() : newConfluenceSite()])}
      >
        <Plus size={14} />
        {t('connectors.accounts.addSite')}
      </button>
    </div>
  );
}

function SiteForm({
  id,
  site,
  lender,
  dirty,
  onChange,
  onSave,
  onRemove,
}: {
  id: 'jira' | 'confluence';
  site: JiraSite | ConfluenceSite;
  lender: JiraSite | null;
  dirty: boolean;
  onChange: (site: JiraSite | ConfluenceSite) => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const auth = site.auth;
  const setAuth = (next: AtlassianAuth) => onChange({ ...site, auth: next });
  const borrowing = 'tokenFrom' in site && Boolean(site.tokenFrom);
  return (
    <fieldset className="cx-item">
      <legend>{site.name || site.baseUrl || t('connectors.accounts.newSite')}</legend>
      <div className="cx-grid">
        <Field label={t('connectors.accounts.url')}>
          <input
            className="input"
            value={site.baseUrl}
            placeholder={
              id === 'jira' ? 'https://acme.atlassian.net' : 'https://acme.atlassian.net/wiki'
            }
            onChange={(e) =>
              onChange({
                ...site,
                baseUrl: e.target.value,
                deployment: proposedDeployment(e.target.value, site.deployment),
              })
            }
          />
        </Field>
        <Field label={t('connectors.accounts.name')}>
          <input
            className="input"
            value={site.name}
            onChange={(e) => onChange({ ...site, name: e.target.value })}
          />
        </Field>
      </div>
      <Setting title={t('connectors.accounts.hosting')} desc={t('connectors.accounts.hostingDesc')}>
        <Segmented<Deployment>
          aria-label={t('connectors.accounts.hosting')}
          value={site.deployment}
          onChange={(deployment) =>
            onChange({
              ...site,
              deployment,
              auth: AUTH_KINDS[deployment].includes(auth.type)
                ? auth
                : withAuthKind(auth, AUTH_KINDS[deployment][0]),
            })
          }
          options={(['cloud', 'server'] as const).map((d) => ({
            value: d,
            label: t(`connectors.accounts.deployments.${d}`),
          }))}
        />
      </Setting>
      <div className="cx-grid">
        <Field label={t('connectors.accounts.auth')}>
          <Select<AuthKind>
            aria-label={t('connectors.accounts.auth')}
            value={auth.type}
            onChange={(kind) => setAuth(withAuthKind(auth, kind))}
            options={AUTH_KINDS[site.deployment].map((k) => ({
              value: k,
              label: t(`connectors.accounts.auths.${site.deployment}.${k}`),
            }))}
          />
        </Field>
        {auth.type === 'basic' && (
          <Field label={t(`connectors.accounts.username.${site.deployment}`)}>
            <input
              className="input"
              value={auth.username}
              onChange={(e) => setAuth({ ...auth, username: e.target.value })}
            />
          </Field>
        )}
        {auth.type !== 'none' && !borrowing && (
          <TokenField
            label={t(`connectors.accounts.token.${site.deployment}.${auth.type}`)}
            saved={hasSavedToken(auth)}
            value={auth.token}
            onChange={(token) => setAuth({ ...auth, token })}
          />
        )}
        {id === 'jira' && (
          <Field label={t('connectors.accounts.defaultProject')}>
            <input
              className="input"
              value={(site as JiraSite).defaultProject ?? ''}
              placeholder="SHOP"
              onChange={(e) => onChange({ ...site, defaultProject: e.target.value } as JiraSite)}
            />
          </Field>
        )}
      </div>
      {id === 'confluence' && lender && auth.type !== 'none' && (
        <Setting
          title={t('connectors.accounts.borrow', { site: lender.name || lender.baseUrl })}
          desc={t('connectors.accounts.borrowDesc')}
        >
          <Switch
            label={t('connectors.accounts.borrow', { site: lender.name || lender.baseUrl })}
            on={borrowing}
            onChange={(on) =>
              onChange({ ...site, tokenFrom: on ? lender.id : undefined } as ConfluenceSite)
            }
          />
        </Setting>
      )}
      <Setting
        title={t('connectors.accounts.localNetwork')}
        desc={t('connectors.accounts.localNetworkDesc')}
      >
        <Switch
          label={t('connectors.accounts.localNetwork')}
          on={site.localNetwork ?? false}
          onChange={(localNetwork) => onChange({ ...site, localNetwork })}
        />
      </Setting>
      <ItemActions id={id} itemId={site.id} dirty={dirty} onSave={onSave} onRemove={onRemove} />
      <TestResult itemId={site.id} />
    </fieldset>
  );
}

function GitHubAccounts() {
  const t = useT();
  const config = useConnectors((s) => s.configs.github);
  const deviceLogin = useConnectors((s) => s.state?.deviceLogin ?? false);
  const login = useConnectors((s) => s.login);
  useEffect(() => {
    void useConnectors.getState().loadConfig('github');
    void useConnectors.getState().loadState();
  }, []);
  const [drafts, setDrafts] = useState<GitHubAccount[] | null>(null);
  const accounts = drafts ?? config?.accounts ?? [];
  const saved = config?.accounts ?? [];
  const save = async (next: GitHubAccount[]) => {
    try {
      await useConnectors.getState().saveConfig('github', { accounts: next });
      setDrafts(null);
      notify.flash(t('connectors.saved'));
    } catch (error) {
      notify.error(t('connectors.saveFailed'), error);
    }
  };
  return (
    <div className="cx-items">
      {accounts.map((account, index) => {
        const set = (next: GitHubAccount) =>
          setDrafts(accounts.map((a, i) => (i === index ? next : a)));
        const token = account.auth.type === 'none' ? '' : account.auth.token;
        return (
          <fieldset key={account.id} className="cx-item">
            <legend>{account.login ? `${account.login} · ${account.host}` : account.host}</legend>
            <div className="cx-grid">
              <Field label={t('connectors.accounts.host')} help={t('connectors.accounts.hostHelp')}>
                <input
                  className="input"
                  value={account.host}
                  onChange={(e) => set({ ...account, host: e.target.value })}
                />
              </Field>
              <TokenField
                label={t('connectors.accounts.pat')}
                saved={account.auth.type !== 'none' && hasSavedToken(account.auth)}
                value={token}
                onChange={(value) => set({ ...account, auth: { type: 'pat', token: value } })}
              />
            </div>
            <Setting
              title={t('connectors.accounts.localNetwork')}
              desc={t('connectors.accounts.localNetworkDesc')}
            >
              <Switch
                label={t('connectors.accounts.localNetwork')}
                on={account.localNetwork ?? false}
                onChange={(localNetwork) => set({ ...account, localNetwork })}
              />
            </Setting>
            <ItemActions
              id="github"
              itemId={account.id}
              dirty={
                JSON.stringify(account) !== JSON.stringify(saved.find((a) => a.id === account.id))
              }
              onSave={() =>
                void save(
                  accounts.filter((a) => saved.some((o) => o.id === a.id) || a.id === account.id),
                )
              }
              onRemove={() => void save(saved.filter((a) => a.id !== account.id))}
            />
            <TestResult itemId={account.id} />
          </fieldset>
        );
      })}
      {login && <DeviceCode code={login.userCode} uri={login.verificationUri} />}
      <div className="cx-row-line">
        <button
          type="button"
          className="btn small"
          onClick={() => setDrafts([...accounts, newGitHubAccount()])}
        >
          <KeyRound size={14} />
          {t('connectors.accounts.addToken')}
        </button>
        {deviceLogin && !login && (
          <button
            type="button"
            className="btn small"
            onClick={() => void useConnectors.getState().startLogin('github.com')}
          >
            <Plus size={14} />
            {t('connectors.accounts.deviceLogin')}
          </button>
        )}
      </div>
    </div>
  );
}

function DeviceCode({ code, uri }: { code: string; uri: string }) {
  const t = useT();
  return (
    <div className="cx-device" role="status">
      <p>{t('connectors.accounts.deviceStep', { uri })}</p>
      <div className="cx-row-line">
        <code className="cx-code">{code}</code>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('connectors.copy')}
          data-tip={t('connectors.copy')}
          onClick={() =>
            void navigator.clipboard
              .writeText(code)
              .then(() => notify.flash(t('connectors.copied')))
          }
        >
          <Copy size={14} />
        </button>
        <span className="grow" />
        <button
          type="button"
          className="btn small ghost"
          onClick={() => useConnectors.getState().cancelLogin()}
        >
          {t('connectors.cancel')}
        </button>
      </div>
    </div>
  );
}

const KINDS: WebhookKind[] = ['teams', 'slack', 'discord', 'generic'];
const EVENTS: WebhookEvent[] = ['build', 'test', 'debug'];

/** Webhooks of the workspace of the active tab. */
function Webhooks() {
  const t = useT();
  const workspace = useActiveTab().workspace;
  if (!workspace) return <p className="faint">{t('connectors.webhooks.noWorkspace')}</p>;
  // React tip: `key` gives each workspace its own drafts (reset when the tab changes).
  return <WorkspaceWebhooks key={workspace.path} workspace={workspace} />;
}

function WorkspaceWebhooks({ workspace }: { workspace: { path: string; name: string } }) {
  const t = useT();
  const saved = useConnectors((s) => s.webhooks[workspace.path]);
  const [drafts, setDrafts] = useState<WebhookInput[] | null>(null);
  useEffect(() => {
    void useConnectors.getState().loadWebhooks(workspace.path);
  }, [workspace.path]);
  const hooks = drafts ?? editableWebhooks(saved ?? []);
  const set = (index: number, patch: Partial<WebhookInput>) =>
    setDrafts(hooks.map((h, i) => (i === index ? { ...h, ...patch } : h)));
  const save = async () => {
    if (await useConnectors.getState().saveWebhooks(workspace.path, hooks)) setDrafts(null);
  };
  return (
    <div className="cx-items">
      <p className="faint">{t('connectors.webhooks.forWorkspace', { name: workspace.name })}</p>
      {hooks.map((hook, index) => {
        const view = saved?.find((h) => h.id === hook.id);
        return (
          <fieldset key={hook.id} className="cx-item">
            <legend>{hook.name || t(`connectors.webhooks.kinds.${hook.kind}`)}</legend>
            <div className="cx-grid">
              <Field label={t('connectors.accounts.name')}>
                <input
                  className="input"
                  value={hook.name}
                  onChange={(e) => set(index, { name: e.target.value })}
                />
              </Field>
              <Field label={t('connectors.webhooks.kind')}>
                <Select<WebhookKind>
                  aria-label={t('connectors.webhooks.kind')}
                  value={hook.kind}
                  onChange={(kind) => set(index, { kind })}
                  options={KINDS.map((k) => ({
                    value: k,
                    label: t(`connectors.webhooks.kinds.${k}`),
                  }))}
                />
              </Field>
              <Field
                label={t('connectors.webhooks.url')}
                help={
                  view?.hasUrl ? t('connectors.webhooks.urlSaved', { host: view.host }) : undefined
                }
              >
                <input
                  className="input"
                  type="password"
                  autoComplete="off"
                  value={hook.url}
                  placeholder={view?.hasUrl ? '••••••••' : 'https://'}
                  onChange={(e) => set(index, { url: e.target.value })}
                />
              </Field>
            </div>
            <div
              className="cx-row-line cx-events"
              role="group"
              aria-label={t('connectors.webhooks.events')}
            >
              <span className="faint">{t('connectors.webhooks.events')}</span>
              {EVENTS.map((event) => (
                <Toggle
                  key={event}
                  label={t(`connectors.webhooks.eventNames.${event}`)}
                  on={hook.events.includes(event)}
                  onChange={(on) =>
                    set(index, {
                      events: on ? [...hook.events, event] : hook.events.filter((e) => e !== event),
                    })
                  }
                />
              ))}
              <Toggle
                label={t('connectors.webhooks.failuresOnly')}
                on={hook.failuresOnly}
                onChange={(failuresOnly) => set(index, { failuresOnly })}
              />
              <Toggle
                label={t('connectors.webhooks.enabled')}
                on={hook.enabled}
                onChange={(enabled) => set(index, { enabled })}
              />
            </div>
            <div className="cx-row-line">
              <button
                type="button"
                className="btn small"
                disabled={drafts !== null || !view?.hasUrl}
                onClick={() =>
                  void useConnectors
                    .getState()
                    .testWebhook(
                      workspace.path,
                      hook.id,
                      t('connectors.webhooks.testMessage', { name: workspace.name }),
                    )
                }
              >
                <Send size={14} />
                {t('connectors.webhooks.test')}
              </button>
              <span className="grow" />
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setDrafts(hooks.filter((_, i) => i !== index))}
              >
                <Trash2 size={14} />
                {t('connectors.remove')}
              </button>
            </div>
          </fieldset>
        );
      })}
      <div className="cx-row-line">
        <button
          type="button"
          className="btn small"
          onClick={() => setDrafts([...hooks, newWebhook()])}
        >
          <Plus size={14} />
          {t('connectors.webhooks.add')}
        </button>
        <span className="grow" />
        <button
          type="button"
          className="btn small primary"
          disabled={drafts === null}
          onClick={() => void save()}
        >
          {t('connectors.save')}
        </button>
      </div>
    </div>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}): ReactNode {
  return (
    <label className="cx-switch">
      <Switch on={on} onChange={onChange} />
      {label}
    </label>
  );
}
