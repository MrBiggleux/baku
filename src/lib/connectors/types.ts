// Contract of the integrations (issue #49): Jira, Confluence, GitHub and webhooks through the
// Bestiaire kit (`bestiaire-connectors`, `src-tauri/src/connectors/`). Types only: the engines
// (`lib/backend/tauriConnectors.ts`, `demoConnectors.ts`) import this file.
//
// One method per operation, as the Rust commands (`jira_my_issues`…): the services that the
// built-in plugins of ADR 0010 will reach. Inputs are the kit actions' (`siteId`, `accountId`,
// `repo`…); failures are the kit's coded errors `{ code, subject?, detail? }`.
import type {
  AccountCheck,
  ConfluenceConfig,
  ConfluencePage,
  ConfluencePageList,
  ConnectorInfo,
  DeviceLogin,
  DeviceLoginResult,
  GitHubConfig,
  Issue,
  IssueComment,
  IssueDetail,
  IssueList,
  JiraConfig,
  JiraFilter,
  JiraIssue,
  JiraIssueList,
  JiraTestResult,
  PrComment,
  PrDetail,
  PrFilter,
  PullRequest,
  RepositoryList,
  RunFilter,
  RunList,
  WorkflowJob,
} from '@bestiaire/connectors';
import type { OutputEntry } from '../types';

/** Integrations, each turned on in Settings › Integrations (off by default). */
export const INTEGRATIONS = ['jira', 'confluence', 'github', 'webhooks'] as const;
export type IntegrationId = (typeof INTEGRATIONS)[number];

/** Connectors with settings (sites, accounts). */
export type ConnectorId = 'jira' | 'confluence' | 'github';

export interface ConnectorsState {
  connectors: ConnectorInfo[];
  /** GitHub's device-code login is offered (Baku's OAuth app configured). */
  deviceLogin: boolean;
  /** Jira details with comments, transitions, comment and assign (not in the kit yet). */
  jiraWrites: boolean;
  /** Body of Confluence pages (not in the kit yet). */
  confluenceBodies: boolean;
}

export interface ConnectorConfigs {
  jira: JiraConfig;
  confluence: ConfluenceConfig;
  github: GitHubConfig;
}

/** Site of a request: the first one when absent. */
export interface SiteInput {
  siteId?: string;
}
export interface AccountInput {
  accountId?: string;
}
export interface RepoInput extends AccountInput {
  /** `owner/name`. */
  repo: string;
}

/* Jira writes and details: shapes proposed for the kit (absent from it today, demo only). */

export interface JiraComment {
  id: string;
  author: string;
  /** Markdown. */
  body: string;
  created: string;
}

export interface JiraTransition {
  id: string;
  name: string;
  to: { name: string; category: string };
}

export interface JiraUser {
  accountId: string;
  name: string;
}

export interface JiraIssueDetail {
  issue: JiraIssue;
  /** Whole description in Markdown. */
  description: string | null;
  comments: JiraComment[];
  transitions: JiraTransition[];
}

/** Repository of a workspace (`.git` read by the engine). */
export interface RepoInfo {
  branch: string | null;
  remotes: { name: string; url: string }[];
  /** Workspace root relative to the repository root (`''`: the same folder). */
  prefix: string;
}

/** Log of an Actions job decoded by the log engine (as an output channel). */
export interface JobEntries {
  jobId: number;
  entries: OutputEntry[];
  truncated: boolean;
}

export type WebhookKind = 'teams' | 'slack' | 'discord' | 'generic';
export type WebhookEvent = 'build' | 'test' | 'debug';

export interface Webhook {
  id: string;
  name: string;
  kind: WebhookKind;
  events: WebhookEvent[];
  failuresOnly: boolean;
  enabled: boolean;
  /** Host of the address (the address itself stays in the keychain). */
  host: string;
}

/** As shown by the engine. */
export interface WebhookView extends Webhook {
  hasUrl: boolean;
}

/** As saved: `url` empty keeps the saved address. */
export interface WebhookInput extends Webhook {
  url: string;
}

/** End of a build, a test run or a debug session; texts in the UI language. */
export interface WebhookNotification {
  event: WebhookEvent;
  status: 'succeeded' | 'failed' | 'stopped';
  title: string;
  text: string;
  workspace: string;
  durationMs: number | null;
}

export interface WebhookDelivery {
  hookId: string;
  status: number | null;
  error: { code: string; subject?: string; detail?: string } | null;
}

/** Operations of the integrations (`Backend.connectors`). */
export interface ConnectorsBackend {
  state(): Promise<ConnectorsState>;
  /** Settings without secrets (`hasToken`). */
  getConfig<K extends ConnectorId>(id: K): Promise<ConnectorConfigs[K]>;
  /** Saves settings (tokens to the keychain; an empty token keeps the saved one). */
  setConfig<K extends ConnectorId>(
    id: K,
    config: ConnectorConfigs[K],
  ): Promise<ConnectorConfigs[K]>;

  jiraTest(input: SiteInput): Promise<JiraTestResult>;
  jiraMyIssues(input: SiteInput & { limit?: number }): Promise<JiraIssueList>;
  jiraQuery(
    input: SiteInput & { jql?: string; filterId?: string; limit?: number },
  ): Promise<JiraIssueList>;
  jiraSearch(input: SiteInput & { query: string; limit?: number }): Promise<JiraIssue[]>;
  jiraIssue(input: SiteInput & { key: string }): Promise<JiraIssue>;
  /** Several issues in one request (`key in (…)`), unknown ones left out. */
  jiraIssues(input: SiteInput & { keys: string[] }): Promise<JiraIssue[]>;
  jiraFilters(input: SiteInput): Promise<JiraFilter[]>;
  /* Proposed for the kit (`jiraWrites`): rejected with `unknownAction` by the desktop engine. */
  jiraDetail(input: SiteInput & { key: string }): Promise<JiraIssueDetail>;
  jiraTransition(input: SiteInput & { key: string; transitionId: string }): Promise<void>;
  jiraComment(input: SiteInput & { key: string; body: string }): Promise<JiraComment>;
  jiraAssignable(input: SiteInput & { key: string; query: string }): Promise<JiraUser[]>;
  /** `accountId` null: unassigned. */
  jiraAssign(input: SiteInput & { key: string; accountId: string | null }): Promise<void>;

  confluenceTest(input: SiteInput): Promise<JiraTestResult>;
  confluenceSearch(
    input: SiteInput & { query: string; limit?: number },
  ): Promise<ConfluencePageList>;
  confluenceFavourites(input: SiteInput & { limit?: number }): Promise<ConfluencePageList>;
  confluenceResolve(input: SiteInput & { reference: string }): Promise<ConfluencePage>;
  /** Body of a page in Markdown (`confluenceBodies`; proposed for the kit). */
  confluenceBody(input: SiteInput & { id: string }): Promise<string>;

  githubTest(input: AccountInput): Promise<AccountCheck>;
  githubLoginStart(input: { host: string; name?: string }): Promise<DeviceLogin>;
  githubLoginWait(input: { flowId: string }): Promise<DeviceLoginResult>;
  githubLoginCancel(input: { flowId: string }): Promise<void>;
  githubRepositories(input: AccountInput): Promise<RepositoryList>;
  githubIssues(
    input: RepoInput & { state?: PrFilter; assignedToMe?: boolean; search?: string },
  ): Promise<IssueList>;
  githubIssue(input: RepoInput & { number: number }): Promise<IssueDetail>;
  githubCreateIssue(input: RepoInput & { title: string; body?: string }): Promise<Issue>;
  githubCommentIssue(input: RepoInput & { number: number; body: string }): Promise<IssueComment>;
  /** PRs with their reviews and checks, in one request. */
  githubPullRequests(input: RepoInput & { state?: PrFilter }): Promise<PullRequest[]>;
  githubPullRequest(input: RepoInput & { number: number }): Promise<PrDetail>;
  githubReplyThread(input: AccountInput & { threadId: string; body: string }): Promise<PrComment>;
  githubResolveThread(
    input: AccountInput & { threadId: string; resolved: boolean },
  ): Promise<{ resolved: boolean }>;
  githubWorkflowRuns(input: RepoInput & RunFilter): Promise<RunList>;
  githubRunJobs(input: RepoInput & { runId: number }): Promise<WorkflowJob[]>;
  /** Log of a job decoded by the log engine. */
  githubJobLog(input: RepoInput & { jobId: number }): Promise<JobEntries>;

  /** Branch and remotes of the repository of a workspace. */
  repoInfo(root: string): Promise<RepoInfo>;

  /** Webhooks of a workspace (path of what was opened). */
  webhooks(workspace: string): Promise<WebhookView[]>;
  setWebhooks(workspace: string, hooks: WebhookInput[]): Promise<WebhookView[]>;
  /** Sends to the webhooks concerned (`only`: one of them, to test it). */
  sendWebhooks(
    workspace: string,
    notification: WebhookNotification,
    only?: string,
  ): Promise<WebhookDelivery[]>;
}
