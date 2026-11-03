// GitHub panel (issue #49, ADR 0005, Baku's side): issues, pull requests with their checks,
// Actions runs and job logs of the workspace's repository, and the review threads of a PR shown
// in the editor. Each list is one request (PRs come with their reviews and checks); details are
// asked when selected; the issue search waits for a pause in typing.
import { create } from 'zustand';
import type {
  Issue,
  IssueDetail,
  PrDetail,
  PrFilter,
  PrThread,
  PullRequest,
  WorkflowJob,
  WorkflowRun,
} from '@bestiaire/connectors';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { threadsByFile } from '../lib/connectors/github';
import type { JobEntries } from '../lib/connectors/types';
import { openLocation } from '../lib/navigation';
import { notify } from './toasts';

export type GitHubTab = 'issues' | 'pulls' | 'actions';

/** Review threads of a PR shown over the files of a workspace (editor/review.ts). */
export interface ShownReview {
  root: string;
  /** Workspace in the repository (`RepoInfo.prefix`). */
  prefix: string;
  repo: string;
  number: number;
  title: string;
  threads: PrThread[];
}

const SEARCH_DELAY = 300;

interface GitHubState {
  /** `owner/name` of the panel. */
  repo: string | null;
  accountId: string | null;
  tab: GitHubTab;
  issueState: PrFilter;
  assignedToMe: boolean;
  search: string;
  issues: Issue[];
  pulls: PullRequest[];
  runs: WorkflowRun[];
  loading: boolean;
  error: unknown;
  /** Selected item of the current tab (issue or PR number, run id). */
  selected: number | null;
  issueDetail: IssueDetail | null;
  prDetail: PrDetail | null;
  jobs: WorkflowJob[];
  jobLog: JobEntries | null;
  selectedJob: number | null;
  detailLoading: boolean;
  detailError: unknown;
  review: ShownReview | null;
  busy: boolean;
  setRepo: (repo: string | null, accountId?: string | null) => void;
  setTab: (tab: GitHubTab) => void;
  setIssueFilter: (patch: { issueState?: PrFilter; assignedToMe?: boolean }) => void;
  setSearch: (search: string) => void;
  refresh: () => Promise<void>;
  select: (id: number | null) => Promise<void>;
  selectJob: (jobId: number | null) => Promise<void>;
  comment: (body: string) => Promise<boolean>;
  createIssue: (title: string, body: string) => Promise<boolean>;
  /** Shows the threads of the selected PR in the editor, and opens the first one. */
  showReview: (tabId: string, root: string, prefix: string) => void;
  hideReview: () => void;
  reply: (threadId: string, body: string) => Promise<boolean>;
  resolve: (threadId: string, resolved: boolean) => Promise<void>;
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;

export const useGitHub = create<GitHubState>()((set, get) => {
  const base = () => {
    const { repo, accountId } = get();
    return { repo: repo ?? '', ...(accountId ? { accountId } : {}) };
  };
  const api = () => backend.connectors;

  return {
    repo: null,
    accountId: null,
    tab: 'pulls',
    issueState: 'open',
    assignedToMe: false,
    search: '',
    issues: [],
    pulls: [],
    runs: [],
    loading: false,
    error: null,
    selected: null,
    issueDetail: null,
    prDetail: null,
    jobs: [],
    jobLog: null,
    selectedJob: null,
    detailLoading: false,
    detailError: null,
    review: null,
    busy: false,

    setRepo(repo, accountId = null) {
      if (repo === get().repo && accountId === get().accountId) return;
      set({ repo, accountId, issues: [], pulls: [], runs: [], selected: null, error: null });
      if (repo) void get().refresh();
    },
    setTab(tab) {
      set({ tab, selected: null, issueDetail: null, prDetail: null, jobs: [], jobLog: null });
      void get().refresh();
    },
    setIssueFilter(patch) {
      set(patch);
      void get().refresh();
    },
    setSearch(search) {
      set({ search });
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void get().refresh(), SEARCH_DELAY);
    },
    async refresh() {
      const { repo, tab, issueState, assignedToMe, search } = get();
      if (!repo) return;
      const id = ++generation;
      set({ loading: true, error: null });
      try {
        if (tab === 'issues') {
          const list = await api().githubIssues({
            ...base(),
            state: issueState,
            assignedToMe,
            search,
          });
          if (id === generation) set({ issues: list.items });
        } else if (tab === 'pulls') {
          const pulls = await api().githubPullRequests({ ...base(), state: 'open' });
          if (id === generation) set({ pulls });
        } else {
          const runs = await api().githubWorkflowRuns({ ...base(), limit: 30 });
          if (id === generation) set({ runs: runs.items });
        }
        if (id === generation) set({ loading: false });
      } catch (error) {
        if (id === generation) set({ loading: false, error });
      }
    },

    async select(selected) {
      set({
        selected,
        issueDetail: null,
        prDetail: null,
        jobs: [],
        jobLog: null,
        selectedJob: null,
        detailError: null,
      });
      if (selected === null) return;
      const { tab } = get();
      set({ detailLoading: true });
      try {
        if (tab === 'issues') {
          const issueDetail = await api().githubIssue({ ...base(), number: selected });
          if (get().selected === selected) set({ issueDetail });
        } else if (tab === 'pulls') {
          const prDetail = await api().githubPullRequest({ ...base(), number: selected });
          if (get().selected === selected) set({ prDetail });
        } else {
          const jobs = await api().githubRunJobs({ ...base(), runId: selected });
          if (get().selected === selected) {
            set({ jobs });
            // The first failed job, as on GitHub.
            const failed = jobs.find((j) => j.conclusion === 'failure') ?? jobs[0];
            if (failed) void get().selectJob(failed.id);
          }
        }
        if (get().selected === selected) set({ detailLoading: false });
      } catch (detailError) {
        if (get().selected === selected) set({ detailLoading: false, detailError });
      }
    },
    async selectJob(jobId) {
      set({ selectedJob: jobId, jobLog: null });
      if (jobId === null) return;
      try {
        const jobLog = await api().githubJobLog({ ...base(), jobId });
        if (get().selectedJob === jobId) set({ jobLog });
      } catch (detailError) {
        if (get().selectedJob === jobId) set({ detailError });
      }
    },
    async comment(body) {
      const { selected } = get();
      if (selected === null || !body.trim()) return false;
      set({ busy: true });
      try {
        await api().githubCommentIssue({ ...base(), number: selected, body });
        await get().select(selected);
        return true;
      } catch (error) {
        notify.error(t('connectors.github.writeFailed'), error);
        return false;
      } finally {
        set({ busy: false });
      }
    },
    async createIssue(title, body) {
      if (!title.trim()) return false;
      set({ busy: true });
      try {
        const issue = await api().githubCreateIssue({ ...base(), title, body });
        notify.success(t('connectors.github.created', { number: String(issue.number) }));
        await get().refresh();
        await get().select(issue.number);
        return true;
      } catch (error) {
        notify.error(t('connectors.github.writeFailed'), error);
        return false;
      } finally {
        set({ busy: false });
      }
    },
    showReview(tabId, root, prefix) {
      const { prDetail, repo } = get();
      if (!prDetail || !repo) return;
      const first = [...threadsByFile(prDetail.threads, prefix)]
        .flatMap(([path, threads]) => threads.map((th) => ({ path, th })))
        .find(({ th }) => !th.resolved);
      if (first) openLocation(tabId, first.path, first.th.line!, 1);
      set({
        review: {
          root,
          prefix,
          repo,
          number: prDetail.number,
          title: prDetail.title,
          threads: prDetail.threads,
        },
      });
    },
    hideReview: () => set({ review: null }),
    async reply(threadId, body) {
      const review = get().review;
      if (!review || !body.trim()) return false;
      try {
        const comment = await api().githubReplyThread({
          ...(get().accountId ? { accountId: get().accountId! } : {}),
          threadId,
          body,
        });
        set({
          review: {
            ...review,
            threads: review.threads.map((th) =>
              th.id === threadId ? { ...th, comments: [...th.comments, comment] } : th,
            ),
          },
        });
        return true;
      } catch (error) {
        notify.error(t('connectors.github.writeFailed'), error);
        return false;
      }
    },
    async resolve(threadId, resolved) {
      const review = get().review;
      if (!review) return;
      try {
        const answer = await api().githubResolveThread({
          ...(get().accountId ? { accountId: get().accountId! } : {}),
          threadId,
          resolved,
        });
        set({
          review: {
            ...review,
            threads: review.threads.map((th) =>
              th.id === threadId ? { ...th, resolved: answer.resolved } : th,
            ),
          },
        });
      } catch (error) {
        notify.error(t('connectors.github.writeFailed'), error);
      }
    },
  };
});
