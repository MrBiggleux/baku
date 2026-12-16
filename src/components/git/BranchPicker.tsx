// Branch picker (issue #75): the branches of the active workspace's repository, local ones then
// remote ones, each with its last commit; typing filters, Enter checks one out (safely: the
// engine never overwrites a local change). Opened from the status bar's branch or the palette;
// creating, merging or deleting a branch stays Gitsune's. Loaded on the first opening (GitHost).
import { Check, GitBranch, GitFork, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { handOff } from '../../lib/git/handoff';
import type { BranchInfo } from '../../lib/git/types';
import { relativeTime } from '../../lib/notifications';
import { closeBranchPicker, gitTab, useGit } from '../../store/git';
import { Modal } from '../Modal';
import { checkoutBranch } from './gitActions';
import '../../styles/git.css';

/** Branches whose name holds every word of the query, in any order. */
function filtered(branches: readonly BranchInfo[], query: string): BranchInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return branches.filter((b) => words.every((w) => b.name.toLowerCase().includes(w)));
}

export default function BranchPicker() {
  const t = useT();
  const locale = useLocale();
  const tabId = useGit((s) => s.branchPicker);
  const [branches, setBranches] = useState<BranchInfo[] | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  // React tip: the time of the opening, read once (a render must not depend on the clock).
  const [now] = useState(Date.now);

  useEffect(() => {
    const root = tabId ? gitTab(tabId)?.root : undefined;
    if (!root) return;
    let live = true;
    void backend.git.branches(root).then(
      (found) => live && setBranches(found),
      () => live && setBranches([]),
    );
    return () => {
      live = false;
    };
  }, [tabId]);

  const shown = useMemo(() => filtered(branches ?? [], query), [branches, query]);
  const index = Math.min(active, Math.max(0, shown.length - 1));
  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!tabId) return null;
  const choose = async (branch: BranchInfo | undefined) => {
    if (!branch || busy) return;
    if (branch.current) {
      closeBranchPicker();
      return;
    }
    setBusy(true);
    const done = await checkoutBranch(tabId, branch.name);
    setBusy(false);
    if (done) closeBranchPicker();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) {
      setActive(Math.max(0, Math.min(shown.length - 1, index + step)));
    } else if (e.key === 'Enter') void choose(shown[index]);
    else return;
    e.preventDefault();
  };
  const optionId = (i: number) => `${listId}-${i}`;

  return (
    <Modal
      open
      onClose={closeBranchPicker}
      title={t('git.branches.title')}
      icon={<GitBranch size={16} />}
      width={620}
      className="git-branch-picker"
      footer={
        <>
          <span className="faint git-branch-hint">{t('git.branches.hint')}</span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              closeBranchPicker();
              void handOff(tabId, { action: 'open' });
            }}
          >
            {t('git.branches.gitsune')}
          </button>
        </>
      }
    >
      <div className="git-branch-search">
        <Search size={14} aria-hidden />
        <input
          className="input"
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={shown.length ? optionId(index) : undefined}
          aria-label={t('git.branches.filter')}
          placeholder={t('git.branches.filter')}
          value={query}
          disabled={busy}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div
        ref={list}
        id={listId}
        className="git-branch-list"
        role="listbox"
        aria-label={t('git.branches.list')}
        aria-busy={!branches || busy}
      >
        {!branches && <p className="faint git-branch-empty">{t('git.branches.loading')}</p>}
        {branches && !shown.length && (
          <p className="faint git-branch-empty">{t('git.branches.none')}</p>
        )}
        {shown.map((branch, i) => (
          <div key={branch.name} role="presentation">
            {(i === 0 || shown[i - 1].remote !== branch.remote) && (
              <div className="git-branch-section" role="presentation">
                {t(branch.remote ? 'git.branches.remote' : 'git.branches.local')}
              </div>
            )}
            <div
              id={optionId(i)}
              data-index={i}
              role="option"
              aria-selected={i === index}
              className={`git-branch-row${i === index ? ' active' : ''}${branch.current ? ' current' : ''}`}
              onMouseMove={() => i !== index && setActive(i)}
              onClick={() => void choose(branch)}
            >
              <span className="git-branch-icon" aria-hidden>
                {branch.current ? (
                  <Check size={14} />
                ) : branch.remote ? (
                  <GitFork size={14} />
                ) : (
                  <GitBranch size={14} />
                )}
              </span>
              <span className="git-branch-name ellipsis">
                {branch.name}
                {branch.current && (
                  <span className="git-branch-tag faint"> · {t('git.branches.current')}</span>
                )}
              </span>
              <span className="git-branch-detail faint ellipsis">
                {[
                  branch.upstream && t('git.branches.tracks', { upstream: branch.upstream }),
                  branch.summary,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="git-branch-date faint">
                {branch.time ? relativeTime(branch.time * 1000, now, locale) : ''}
              </span>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
