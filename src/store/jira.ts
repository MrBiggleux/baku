// Jira panel (issue #49): list (my open issues, a JQL query, a text search, a saved filter),
// selected issue and its details, writes (transition, comment, assign) when the engine has them.
// One request per list or detail, never one per row; the search waits for a pause in typing.
import { create } from 'zustand';
import type { JiraFilter, JiraIssue } from '@bestiaire/connectors';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { createIssueLookup, JQL_PRESETS } from '../lib/connectors/jira';
import type { JiraIssueDetail, JiraUser } from '../lib/connectors/types';
import { useConnectors } from './integrations';
import { useLayout } from './layout';
import { notify } from './toasts';

export type JiraMode = 'mine' | 'jql' | 'search' | 'filter';

/** Pause after the last keystroke of a search (ms). */
const SEARCH_DELAY = 300;

interface JiraState {
  /** Site of the panel (`null`: the first one). */
  siteId: string | null;
  mode: JiraMode;
  jql: string;
  query: string;
  filterId: string;
  filters: JiraFilter[];
  issues: JiraIssue[];
  truncated: boolean;
  loading: boolean;
  error: unknown;
  selected: string | null;
  detail: JiraIssueDetail | null;
  /** The selected issue (from the list, or asked alone). */
  issue: JiraIssue | null;
  detailLoading: boolean;
  detailError: unknown;
  /** People the selected issue can be assigned to (with `jiraWrites`). */
  assignable: JiraUser[];
  /** A write in progress (transition, comment, assign). */
  busy: boolean;
  refresh: () => Promise<void>;
  setSite: (siteId: string | null) => void;
  setMode: (mode: JiraMode) => void;
  setJql: (jql: string) => void;
  setQuery: (query: string) => void;
  setFilter: (filterId: string) => void;
  loadFilters: () => Promise<void>;
  select: (key: string | null) => Promise<void>;
  transition: (transitionId: string) => Promise<void>;
  comment: (body: string) => Promise<boolean>;
  assign: (accountId: string | null) => Promise<void>;
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
/** Answers of older requests are dropped (the user typed on). */
let generation = 0;

export const useJira = create<JiraState>()((set, get) => {
  const site = () => (get().siteId ? { siteId: get().siteId! } : {});
  const writes = backend.connectors;

  async function reloadSelected() {
    const key = get().selected;
    if (key) await get().select(key);
    void get().refresh();
  }

  return {
    siteId: null,
    mode: 'mine',
    jql: JQL_PRESETS.mine,
    query: '',
    filterId: '',
    filters: [],
    issues: [],
    truncated: false,
    loading: false,
    error: null,
    selected: null,
    detail: null,
    issue: null,
    detailLoading: false,
    detailError: null,
    assignable: [],
    busy: false,

    async refresh() {
      const { mode, jql, query, filterId } = get();
      const id = ++generation;
      set({ loading: true, error: null });
      try {
        const connectors = backend.connectors;
        const list =
          mode === 'mine'
            ? await connectors.jiraMyIssues(site())
            : mode === 'jql'
              ? await connectors.jiraQuery({ ...site(), jql, limit: 200 })
              : mode === 'filter'
                ? filterId
                  ? await connectors.jiraQuery({ ...site(), filterId, limit: 200 })
                  : { issues: [], truncated: false }
                : {
                    issues: await connectors.jiraSearch({ ...site(), query, limit: 20 }),
                    truncated: false,
                  };
        if (id === generation)
          set({ issues: list.issues, truncated: list.truncated, loading: false });
      } catch (error) {
        if (id === generation) set({ issues: [], loading: false, error });
      }
    },
    setSite(siteId) {
      set({ siteId, selected: null, issue: null, detail: null, filters: [] });
      void get().refresh();
    },
    setMode(mode) {
      set({ mode });
      if (mode === 'filter') void get().loadFilters();
      void get().refresh();
    },
    setJql: (jql) => set({ jql }),
    setQuery(query) {
      set({ query });
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void get().refresh(), SEARCH_DELAY);
    },
    setFilter(filterId) {
      set({ filterId });
      void get().refresh();
    },
    async loadFilters() {
      try {
        set({ filters: await backend.connectors.jiraFilters(site()) });
      } catch (error) {
        set({ error });
      }
    },

    async select(key) {
      set({ selected: key, detailError: null });
      if (!key) {
        set({ issue: null, detail: null });
        return;
      }
      const fromList = get().issues.find((i) => i.key === key) ?? null;
      set({ issue: fromList, detail: null, detailLoading: true });
      try {
        const state = await useConnectors.getState().loadState();
        const [issue, detail, assignable] = await Promise.all([
          backend.connectors.jiraIssue({ ...site(), key }),
          state.jiraWrites
            ? backend.connectors.jiraDetail({ ...site(), key })
            : Promise.resolve(null),
          state.jiraWrites
            ? backend.connectors.jiraAssignable({ ...site(), key, query: '' }).catch(() => [])
            : Promise.resolve([]),
        ]);
        if (get().selected === key) set({ issue, detail, assignable, detailLoading: false });
      } catch (detailError) {
        if (get().selected === key) set({ detailLoading: false, detailError });
      }
    },
    async transition(transitionId) {
      const key = get().selected;
      if (!key) return;
      set({ busy: true });
      try {
        await writes.jiraTransition({ ...site(), key, transitionId });
        notify.flash(t('connectors.jira.moved', { key }));
        await reloadSelected();
      } catch (error) {
        notify.error(t('connectors.jira.writeFailed', { key }), error);
      } finally {
        set({ busy: false });
      }
    },
    async comment(body) {
      const key = get().selected;
      if (!key || !body.trim()) return false;
      set({ busy: true });
      try {
        await writes.jiraComment({ ...site(), key, body });
        await reloadSelected();
        return true;
      } catch (error) {
        notify.error(t('connectors.jira.writeFailed', { key }), error);
        return false;
      } finally {
        set({ busy: false });
      }
    },
    async assign(accountId) {
      const key = get().selected;
      if (!key) return;
      set({ busy: true });
      try {
        await writes.jiraAssign({ ...site(), key, accountId });
        await reloadSelected();
      } catch (error) {
        notify.error(t('connectors.jira.writeFailed', { key }), error);
      } finally {
        set({ busy: false });
      }
    },
  };
});

/** Issues named in the editor: batched and cached (lib/connectors/jira.ts). */
export const lookupIssues = createIssueLookup((keys) =>
  backend.connectors.jiraIssues({
    keys,
    ...(useJira.getState().siteId ? { siteId: useJira.getState().siteId! } : {}),
  }),
);

/** Shows an issue in the Jira panel (a key clicked in the editor). */
export function openIssue(key: string) {
  useLayout.getState().show('jira');
  void useJira.getState().select(key);
}
