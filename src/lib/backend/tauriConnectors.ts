// Integrations through the Rust engine (issue #49, `src-tauri/src/connectors/`): one Tauri command
// per operation. `invoke` comes from tauri.ts (the only module allowed to import Tauri).
import type { ConnectorsBackend } from '../connectors/types';

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** Operations not in the kit yet: the same coded error as an unknown action of a connector. */
const missing = (action: string) => Promise.reject({ code: 'unknownAction', subject: action });

export function tauriConnectors(invoke: Invoke): ConnectorsBackend {
  const op =
    <I, R>(command: string) =>
    (input: I) =>
      invoke<R>(command, { input });
  return {
    state: () => invoke('connectors_state'),
    getConfig: (id) => invoke('connectors_get_config', { id }),
    setConfig: (id, config) => invoke('connectors_set_config', { id, config }),
    jiraTest: op('jira_test'),
    jiraMyIssues: op('jira_my_issues'),
    jiraQuery: op('jira_query'),
    jiraSearch: op('jira_search'),
    jiraIssue: op('jira_issue'),
    jiraIssues: op('jira_issues'),
    jiraFilters: op('jira_filters'),
    jiraDetail: () => missing('issue_detail'),
    jiraTransition: () => missing('transition'),
    jiraComment: () => missing('comment'),
    jiraAssignable: () => missing('assignable_users'),
    jiraAssign: () => missing('assign'),
    confluenceTest: op('confluence_test'),
    confluenceSearch: op('confluence_search'),
    confluenceFavourites: op('confluence_favourites'),
    confluenceResolve: op('confluence_resolve'),
    confluenceBody: () => missing('page_body'),
    githubTest: op('github_test'),
    githubLoginStart: op('github_login_start'),
    githubLoginWait: op('github_login_wait'),
    githubLoginCancel: op('github_login_cancel'),
    githubRepositories: op('github_repositories'),
    githubIssues: op('github_issues'),
    githubIssue: op('github_issue'),
    githubCreateIssue: op('github_create_issue'),
    githubCommentIssue: op('github_comment_issue'),
    githubPullRequests: op('github_pull_requests'),
    githubPullRequest: op('github_pull_request'),
    githubReplyThread: op('github_reply_thread'),
    githubResolveThread: op('github_resolve_thread'),
    githubWorkflowRuns: op('github_workflow_runs'),
    githubRunJobs: op('github_run_jobs'),
    githubJobLog: op('github_job_log'),
    repoInfo: (root) => invoke('git_repo_info', { root }),
    webhooks: (workspace) => invoke('webhooks_get', { workspace }),
    setWebhooks: (workspace, hooks) => invoke('webhooks_set', { workspace, hooks }),
    sendWebhooks: (workspace, notification, only) =>
      invoke('webhooks_send', { workspace, notification, only: only ?? null }),
  };
}
