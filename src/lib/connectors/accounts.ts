// Accounts of the integrations (issue #49), pure: new sites and accounts for the settings forms,
// the authentication offered by each hosting, and what is sent back to the engine (a token left
// empty keeps the saved one; the UI never had it).
import { normalizeBaseUrl, suggestDeployment } from '@bestiaire/connectors';
import type {
  AtlassianAuth,
  ConfluenceSite,
  Deployment,
  GitHubAccount,
  JiraSite,
} from '@bestiaire/connectors';
import type { Webhook, WebhookInput, WebhookView } from './types';

export type AuthKind = AtlassianAuth['type'];

/** Authentications of a hosting: Cloud (e-mail + API token), Server (PAT, user + password). */
export const AUTH_KINDS: Record<Deployment, AuthKind[]> = {
  cloud: ['basic', 'none'],
  server: ['bearer', 'basic', 'none'],
};

const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

export function newJiraSite(): JiraSite {
  return {
    id: uid('jira'),
    name: '',
    baseUrl: '',
    deployment: 'cloud',
    auth: { type: 'basic', username: '', token: '' },
    defaultProject: null,
    localNetwork: false,
  };
}

export function newConfluenceSite(): ConfluenceSite {
  return { ...newJiraSite(), id: uid('wiki') } as ConfluenceSite;
}

export function newGitHubAccount(): GitHubAccount {
  return { id: uid('github'), name: '', host: 'github.com', auth: { type: 'pat', token: '' } };
}

/** Authentication of another kind, keeping the user name when it has one. */
export function withAuthKind(auth: AtlassianAuth, kind: AuthKind): AtlassianAuth {
  if (kind === auth.type) return auth;
  const username = auth.type === 'basic' ? auth.username : '';
  if (kind === 'none') return { type: 'none' };
  if (kind === 'bearer') return { type: 'bearer', token: '' };
  return { type: 'basic', username, token: '' };
}

/** The hosting proposed for an address typed in (`*.atlassian.net`: Cloud), never imposed. */
export function proposedDeployment(baseUrl: string, current: Deployment): Deployment {
  const url = normalizeBaseUrl(baseUrl);
  return url ? suggestDeployment(url) : current;
}

/** The site of a Jira configuration a Confluence site can borrow its token from: same host. */
export function lenderFor(
  site: Pick<ConfluenceSite, 'baseUrl'>,
  jira: readonly JiraSite[],
): JiraSite | null {
  const host = (url: string) => {
    try {
      return new URL(normalizeBaseUrl(url) ?? '').host.toLowerCase();
    } catch {
      return '';
    }
  };
  const mine = host(site.baseUrl);
  return (mine && jira.find((j) => j.auth.type !== 'none' && host(j.baseUrl) === mine)) || null;
}

/** A saved token is shown as "kept" and never sent back: only a new one is. */
export const hasSavedToken = (auth: { hasToken?: boolean }) => Boolean(auth.hasToken);

export function newWebhook(): WebhookInput {
  return {
    id: uid('hook'),
    name: '',
    kind: 'teams',
    events: ['build', 'test'],
    failuresOnly: true,
    enabled: true,
    host: '',
    url: '',
  };
}

/** Webhooks of the engine as editable rows (address empty: the saved one is kept). */
export const editableWebhooks = (hooks: readonly WebhookView[]): WebhookInput[] =>
  hooks.map(({ hasUrl: _hasUrl, ...hook }: WebhookView) => ({ ...(hook as Webhook), url: '' }));
