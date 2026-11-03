// Jira panel (issue #49): my open issues, a JQL query, a text search or a saved filter; the
// selected issue with its Markdown description and comments; transition, comment and assign
// when the engine has them (`jiraWrites`). The issue of the current branch comes first. Branch
// creation and "start work" are Gitsune's (ADR 0005): the branch name is copied for it.
import { GitBranch, Play, RefreshCw, Ticket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { branchIssueKey, branchName, issueDetail, issueItem } from '../../lib/connectors/jira';
import { useConnectors, useEnabled } from '../../store/integrations';
import { useJira, type JiraMode } from '../../store/jira';
import { useSettingsDialog } from '../../store/settingsDialog';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { DetailPanel, ItemList, Status, TurnedOff } from './views';

export function JiraPanel() {
  const enabled = useEnabled('jira');
  if (!enabled) return <TurnedOff id="jira" icon={<Ticket size={28} />} />;
  return <JiraView />;
}

const MODES: JiraMode[] = ['mine', 'jql', 'search', 'filter'];

function JiraView() {
  const t = useT();
  const locale = useLocale();
  const mode = useJira((s) => s.mode);
  const issues = useJira((s) => s.issues);
  const loading = useJira((s) => s.loading);
  const error = useJira((s) => s.error);
  const selected = useJira((s) => s.selected);
  const truncated = useJira((s) => s.truncated);
  const sites = useConnectors((s) => s.configs.jira?.sites);
  const siteId = useJira((s) => s.siteId);
  const store = useJira.getState();

  useEffect(() => {
    void useConnectors.getState().loadConfig('jira');
    void useConnectors.getState().loadState();
    void useJira.getState().refresh();
  }, []);

  // React tip: the list items are rebuilt only when the issues change (memoised rows).
  const items = useMemo(() => issues.map((i) => issueItem(i, locale)), [issues, locale]);
  const select = useCallback((key: string) => void useJira.getState().select(key), []);

  if (sites && sites.length === 0)
    return (
      <div className="cx-panel">
        <NoAccount />
      </div>
    );

  return (
    <div className="cx-panel">
      <div className="output-toolbar">
        <Select<JiraMode>
          className="cx-select"
          aria-label={t('connectors.jira.mode')}
          value={mode}
          onChange={(m) => store.setMode(m)}
          options={MODES.map((m) => ({ value: m, label: t(`connectors.jira.modes.${m}`) }))}
        />
        {sites && sites.length > 1 && (
          <Select<string>
            className="cx-select"
            aria-label={t('connectors.site')}
            value={siteId ?? sites[0].id}
            onChange={(id) => store.setSite(id)}
            options={sites.map((s) => ({ value: s.id, label: s.name || s.baseUrl }))}
          />
        )}
        <span className="grow" />
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('connectors.refresh')}
          data-tip={t('connectors.refresh')}
          onClick={() => void store.refresh()}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <QueryBar />
      <BranchIssue />
      <Status loading={loading && !issues.length} error={error} />
      <div className="cx-split">
        <ItemList
          items={items}
          selected={selected}
          onSelect={select}
          label={t('dock.panels.jira')}
        />
        {!loading && !error && !issues.length && (
          <p className="cx-notice faint">{t('connectors.jira.none')}</p>
        )}
        {truncated && <p className="cx-notice faint">{t('connectors.truncated')}</p>}
        <IssueDetail />
      </div>
    </div>
  );
}

/** What the current mode asks: a JQL query, a text, a filter. */
function QueryBar() {
  const t = useT();
  const mode = useJira((s) => s.mode);
  const jql = useJira((s) => s.jql);
  const query = useJira((s) => s.query);
  const filterId = useJira((s) => s.filterId);
  const filters = useJira((s) => s.filters);
  const store = useJira.getState();
  if (mode === 'mine') return null;
  if (mode === 'jql')
    return (
      <form
        className="cx-query"
        onSubmit={(e) => {
          e.preventDefault();
          void store.refresh();
        }}
      >
        <input
          className="input code"
          aria-label={t('connectors.jira.jql')}
          placeholder='project = SHOP AND status = "In Progress"'
          value={jql}
          spellCheck={false}
          onChange={(e) => store.setJql(e.target.value)}
        />
        <button
          type="submit"
          className="icon-btn small"
          aria-label={t('connectors.jira.run')}
          data-tip={t('connectors.jira.run')}
        >
          <Play size={14} />
        </button>
      </form>
    );
  if (mode === 'search')
    return (
      <div className="cx-query">
        <input
          className="input"
          type="search"
          aria-label={t('connectors.jira.search')}
          placeholder={t('connectors.jira.searchHint')}
          value={query}
          onChange={(e) => store.setQuery(e.target.value)}
        />
      </div>
    );
  return (
    <div className="cx-query">
      <Select<string>
        className="cx-select grow"
        aria-label={t('connectors.jira.filter')}
        value={filterId}
        placeholder={t('connectors.jira.chooseFilter')}
        onChange={(id) => store.setFilter(id)}
        options={filters.map((f) => ({ value: f.id, label: f.name, hint: f.owner ?? undefined }))}
      />
    </div>
  );
}

/** The issue named by the branch of the workspace (`feature/SHOP-142-…`). */
function BranchIssue() {
  const t = useT();
  const tab = useActiveTab();
  const root = tab.workspace?.root;
  const info = useConnectors((s) => (root ? s.repos[root] : undefined));
  useEffect(() => {
    if (root) void useConnectors.getState().loadRepo(root);
  }, [root]);
  const key = branchIssueKey(info?.branch);
  if (!key) return null;
  return (
    <button type="button" className="cx-branch" onClick={() => void useJira.getState().select(key)}>
      <GitBranch size={14} aria-hidden />
      <span className="ellipsis">
        {t('connectors.jira.branch', { branch: info!.branch!, key })}
      </span>
    </button>
  );
}

function IssueDetail() {
  const t = useT();
  const locale = useLocale();
  const issue = useJira((s) => s.issue);
  const detail = useJira((s) => s.detail);
  const loading = useJira((s) => s.detailLoading);
  const error = useJira((s) => s.detailError);
  const writes = useConnectors((s) => s.state?.jiraWrites ?? false);
  const view = useMemo(
    () => (issue ? issueDetail(issue, detail, t, locale) : null),
    [issue, detail, t, locale],
  );
  if (!view || !issue) return <Status loading={loading} error={error} />;
  const copyBranch = async () => {
    await navigator.clipboard.writeText(branchName(issue));
    notify.flash(t('connectors.jira.branchCopied'));
  };
  return (
    <div className="cx-detail-wrap">
      <Status loading={loading} error={error} />
      <DetailPanel
        detail={view}
        actions={
          <>
            {writes && detail && <Writes />}
            <button type="button" className="btn small ghost" onClick={() => void copyBranch()}>
              <GitBranch size={14} />
              {t('connectors.jira.copyBranch')}
            </button>
          </>
        }
        footer={writes && detail ? <CommentBox /> : null}
      />
    </div>
  );
}

/** Transition and assignee of the selected issue. */
function Writes() {
  const t = useT();
  const detail = useJira((s) => s.detail);
  const busy = useJira((s) => s.busy);
  const users = useJira((s) => s.assignable);
  if (!detail) return null;
  const assignee = users.find((u) => u.name === detail.issue.assignee?.name)?.accountId ?? '';
  return (
    <>
      <Select<string>
        className="cx-select"
        aria-label={t('connectors.jira.transition')}
        value=""
        placeholder={t('connectors.jira.transition')}
        disabled={busy || !detail.transitions.length}
        onChange={(id) => void useJira.getState().transition(id)}
        options={detail.transitions.map((tr) => ({
          value: tr.id,
          label: tr.name,
          hint: tr.to.name,
        }))}
      />
      <Select<string>
        className="cx-select"
        aria-label={t('connectors.jira.assign')}
        value={assignee}
        disabled={busy}
        onChange={(id) => void useJira.getState().assign(id || null)}
        options={[
          { value: '', label: t('connectors.jira.unassigned') },
          ...users.map((u) => ({ value: u.accountId, label: u.name })),
        ]}
      />
    </>
  );
}

function CommentBox() {
  const t = useT();
  const busy = useJira((s) => s.busy);
  const [text, setText] = useState('');
  return (
    <form
      className="cx-comment"
      onSubmit={(e) => {
        e.preventDefault();
        void useJira
          .getState()
          .comment(text)
          .then((ok) => ok && setText(''));
      }}
    >
      <textarea
        className="input"
        rows={3}
        aria-label={t('connectors.comment')}
        placeholder={t('connectors.commentHint')}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn small primary" disabled={busy || !text.trim()}>
        {t('connectors.send')}
      </button>
    </form>
  );
}

export function NoAccount() {
  const t = useT();
  return (
    <p className="cx-notice faint">
      {t('connectors.noAccount')}{' '}
      <button
        type="button"
        className="link-btn"
        onClick={() => useSettingsDialog.getState().show('integrations')}
      >
        {t('connectors.openSettings')}
      </button>
    </p>
  );
}
