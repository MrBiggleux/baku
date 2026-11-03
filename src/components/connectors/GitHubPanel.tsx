// GitHub panel (issue #49, ADR 0005, Baku's side): issues of the workspace's repository (list,
// view, comment, create), its pull requests with their checks and the review threads shown in
// the editor, and its Actions runs with the log of a job rendered by the log engine (the Output
// panel's `<LogLines>`). Merge, full review, history and branches are Gitsune's.
import { LogLines, type PathLocation } from '@bestiaire/log-render';
import { GitPullRequest, MessageSquareText, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useT } from '../../i18n';
import {
  checkTone,
  ciPathToWorkspace,
  issueDetail,
  issueItem,
  jobItem,
  pullItem,
  runItem,
  workspaceRepo,
} from '../../lib/connectors/github';
import type { DetailView } from '../../lib/connectors/views';
import { openLocation } from '../../lib/navigation';
import { useGitHub, type GitHubTab } from '../../store/github';
import { useConnectors, useEnabled } from '../../store/integrations';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { Segmented, Switch } from '../ui';
import { NoAccount } from './JiraPanel';
import { BadgeView, DetailPanel, ItemList, Status, TurnedOff } from './views';
import '../../../vendor/bestiaire/packages/log-render/src/log-render.css';

export function GitHubPanel() {
  const enabled = useEnabled('github');
  if (!enabled) return <TurnedOff id="github" icon={<GitPullRequest size={28} />} />;
  return <GitHubView />;
}

const TABS: GitHubTab[] = ['pulls', 'issues', 'actions'];

function GitHubView() {
  const t = useT();
  const tab = useGitHub((s) => s.tab);
  const repo = useGitHub((s) => s.repo);
  const loading = useGitHub((s) => s.loading);
  const error = useGitHub((s) => s.error);
  const accounts = useConnectors((s) => s.configs.github?.accounts);
  const active = useActiveTab();
  const root = active.workspace?.root;
  const info = useConnectors((s) => (root ? s.repos[root] : undefined));
  const [manual, setManual] = useState('');

  useEffect(() => {
    void useConnectors.getState().loadConfig('github');
    if (root) void useConnectors.getState().loadRepo(root);
  }, [root]);
  // The repository follows the workspace (its `origin` on a configured host).
  const found = accounts && info ? workspaceRepo(info, accounts) : null;
  useEffect(() => {
    if (found) useGitHub.getState().setRepo(found.fullName);
  }, [found?.fullName]); // eslint-disable-line react-hooks/exhaustive-deps

  if (accounts && accounts.length === 0)
    return (
      <div className="cx-panel">
        <NoAccount />
      </div>
    );

  return (
    <div className="cx-panel">
      <div className="output-toolbar">
        <Segmented<GitHubTab>
          aria-label={t('dock.panels.github')}
          value={tab}
          onChange={(v) => useGitHub.getState().setTab(v)}
          options={TABS.map((v) => ({ value: v, label: t(`connectors.github.tabs.${v}`) }))}
        />
        <span className="grow" />
        {repo && <span className="cx-repo faint ellipsis">{repo}</span>}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('connectors.refresh')}
          data-tip={t('connectors.refresh')}
          disabled={!repo}
          onClick={() => void useGitHub.getState().refresh()}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {!repo && (
        <form
          className="cx-query"
          onSubmit={(e) => {
            e.preventDefault();
            if (manual.includes('/')) useGitHub.getState().setRepo(manual.trim());
          }}
        >
          <input
            className="input"
            aria-label={t('connectors.github.repo')}
            placeholder={t('connectors.github.repoHint')}
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </form>
      )}
      <Status loading={loading} error={error} />
      {repo && tab === 'issues' && <IssuesTab />}
      {repo && tab === 'pulls' && <PullsTab />}
      {repo && tab === 'actions' && <ActionsTab />}
    </div>
  );
}

function IssuesTab() {
  const t = useT();
  const locale = useLocale();
  const issues = useGitHub((s) => s.issues);
  const selected = useGitHub((s) => s.selected);
  const issueState = useGitHub((s) => s.issueState);
  const mine = useGitHub((s) => s.assignedToMe);
  const search = useGitHub((s) => s.search);
  const detail = useGitHub((s) => s.issueDetail);
  const [creating, setCreating] = useState(false);
  const store = useGitHub.getState();
  const items = useMemo(() => issues.map((i) => issueItem(i, locale)), [issues, locale]);
  const select = useCallback((id: string) => void useGitHub.getState().select(Number(id)), []);
  const view = useMemo(() => (detail ? issueDetail(detail, t, locale) : null), [detail, t, locale]);
  return (
    <>
      <div className="cx-query">
        <input
          className="input"
          type="search"
          aria-label={t('connectors.github.search')}
          placeholder={t('connectors.github.search')}
          value={search}
          onChange={(e) => store.setSearch(e.target.value)}
        />
        <Select<'open' | 'closed' | 'all'>
          className="cx-select"
          aria-label={t('connectors.github.state')}
          value={issueState}
          onChange={(v) => store.setIssueFilter({ issueState: v })}
          options={(['open', 'closed', 'all'] as const).map((v) => ({
            value: v,
            label: t(`connectors.github.states.${v}`),
          }))}
        />
        <label className="cx-switch">
          <Switch on={mine} onChange={(on) => store.setIssueFilter({ assignedToMe: on })} />
          {t('connectors.github.mine')}
        </label>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('connectors.github.newIssue')}
          data-tip={t('connectors.github.newIssue')}
          onClick={() => setCreating(true)}
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="cx-split">
        {creating && <NewIssue onDone={() => setCreating(false)} />}
        <ItemList
          items={items}
          selected={selected === null ? null : String(selected)}
          onSelect={select}
          label={t('connectors.github.tabs.issues')}
        />
        <Detail view={view} footer={view ? <CommentBox /> : null} />
      </div>
    </>
  );
}

function NewIssue({ onDone }: { onDone: () => void }) {
  const t = useT();
  const busy = useGitHub((s) => s.busy);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  return (
    <form
      className="cx-comment"
      onSubmit={(e) => {
        e.preventDefault();
        void useGitHub
          .getState()
          .createIssue(title, body)
          .then((ok) => ok && onDone());
      }}
    >
      <input
        className="input"
        aria-label={t('connectors.github.issueTitle')}
        placeholder={t('connectors.github.issueTitle')}
        value={title}
        autoFocus
        onChange={(e) => setTitle(e.target.value)}
      />
      <textarea
        className="input"
        rows={3}
        aria-label={t('connectors.github.issueBody')}
        placeholder={t('connectors.commentHint')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="cx-row-line">
        <span className="grow" />
        <button type="button" className="btn small ghost" onClick={onDone}>
          {t('connectors.cancel')}
        </button>
        <button type="submit" className="btn small primary" disabled={busy || !title.trim()}>
          {t('connectors.github.create')}
        </button>
      </div>
    </form>
  );
}

function CommentBox() {
  const t = useT();
  const busy = useGitHub((s) => s.busy);
  const [text, setText] = useState('');
  return (
    <form
      className="cx-comment"
      onSubmit={(e) => {
        e.preventDefault();
        void useGitHub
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

function Detail({
  view,
  actions,
  footer,
}: {
  view: DetailView | null;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  const loading = useGitHub((s) => s.detailLoading);
  const error = useGitHub((s) => s.detailError);
  if (!view) return <Status loading={loading} error={error} />;
  return (
    <div className="cx-detail-wrap">
      <Status error={error} />
      <DetailPanel detail={view} actions={actions} footer={footer} />
    </div>
  );
}

function PullsTab() {
  const t = useT();
  const locale = useLocale();
  const pulls = useGitHub((s) => s.pulls);
  const selected = useGitHub((s) => s.selected);
  const detail = useGitHub((s) => s.prDetail);
  const review = useGitHub((s) => s.review);
  const active = useActiveTab();
  const root = active.workspace?.root;
  const prefix = useConnectors((s) => (root ? (s.repos[root]?.prefix ?? '') : ''));
  const items = useMemo(() => pulls.map((p) => pullItem(p, t, locale)), [pulls, t, locale]);
  const select = useCallback((id: string) => void useGitHub.getState().select(Number(id)), []);
  const pr = pulls.find((p) => p.number === selected);
  const view: DetailView | null = useMemo(() => {
    if (!pr) return null;
    return {
      ref: `#${pr.number}`,
      title: pr.title,
      url: pr.url,
      badges: pullItem(pr, t, locale).badges,
      fields: [
        { label: t('connectors.github.fields.author'), value: pr.author },
        {
          label: t('connectors.github.fields.branch'),
          value: `${pr.sourceBranch} → ${pr.targetBranch}`,
        },
        {
          label: t('connectors.github.fields.changes'),
          value: pr.additions === null ? '' : `+${pr.additions} −${pr.deletions ?? 0}`,
        },
      ].filter((f) => f.value),
      sections:
        detail?.number === pr.number && detail.body ? [{ id: 'body', markdown: detail.body }] : [],
    };
  }, [pr, detail, t, locale]);
  const shown = review?.number === selected && review.root === root;
  const threads = detail?.number === selected ? detail.threads : [];
  return (
    <div className="cx-split">
      <ItemList
        items={items}
        selected={selected === null ? null : String(selected)}
        onSelect={select}
        label={t('connectors.github.tabs.pulls')}
      />
      {pr && (
        <Detail
          view={view}
          actions={
            <label className="cx-switch">
              <Switch
                on={shown}
                disabled={!root || !threads.length}
                onChange={(on) =>
                  on && root
                    ? useGitHub.getState().showReview(active.id, root, prefix)
                    : useGitHub.getState().hideReview()
                }
              />
              <MessageSquareText size={14} aria-hidden />
              {t('connectors.github.showComments', {
                count: threads.filter((th) => !th.resolved).length,
              })}
            </label>
          }
          footer={
            <section className="cx-section">
              <h4>{t('connectors.github.checksTitle')}</h4>
              <ul className="cx-checks">
                {pr.checkRuns.map((run) => (
                  <li key={run.name}>
                    <BadgeView
                      badge={{
                        text: t(`connectors.github.checks.${run.state}`),
                        tone: checkTone(run.state),
                      }}
                    />
                    <span className="ellipsis">{run.name}</span>
                  </li>
                ))}
              </ul>
            </section>
          }
        />
      )}
    </div>
  );
}

function ActionsTab() {
  const t = useT();
  const locale = useLocale();
  const runs = useGitHub((s) => s.runs);
  const selected = useGitHub((s) => s.selected);
  const jobs = useGitHub((s) => s.jobs);
  const selectedJob = useGitHub((s) => s.selectedJob);
  const log = useGitHub((s) => s.jobLog);
  const error = useGitHub((s) => s.detailError);
  const runItems = useMemo(() => runs.map((r) => runItem(r, t, locale)), [runs, t, locale]);
  const jobItems = useMemo(() => jobs.map((j) => jobItem(j, t)), [jobs, t]);
  const select = useCallback((id: string) => void useGitHub.getState().select(Number(id)), []);
  const active = useActiveTab();
  const prefix = useConnectors((s) => s.repos[active.workspace?.root ?? '']?.prefix ?? '');
  // A build error of the log opens its file in the editor (stable: memoised log rows).
  const onPathClick = useCallback(
    (location: PathLocation) => {
      const path = ciPathToWorkspace(location.path, prefix);
      if (path) openLocation(active.id, path, location.line, location.column ?? 1);
    },
    [active.id, prefix],
  );
  const selectJob = useCallback(
    (id: string) => void useGitHub.getState().selectJob(Number(id)),
    [],
  );
  return (
    <div className="cx-split">
      <ItemList
        items={runItems}
        selected={selected === null ? null : String(selected)}
        onSelect={select}
        label={t('connectors.github.tabs.actions')}
      />
      {jobs.length > 0 && (
        <ItemList
          items={jobItems}
          selected={selectedJob === null ? null : String(selectedJob)}
          onSelect={selectJob}
          label={t('connectors.github.jobs')}
        />
      )}
      <Status error={error} />
      {log && (
        <div className="cx-log">
          {log.truncated && (
            <p className="cx-notice faint">{t('connectors.github.logTruncated')}</p>
          )}
          <LogLines
            rows={log.entries}
            syntax={false}
            onPathClick={onPathClick}
            label={t('connectors.github.log')}
          />
        </div>
      )}
    </div>
  );
}
