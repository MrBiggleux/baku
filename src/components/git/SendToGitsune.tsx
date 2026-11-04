// "Send to Gitsune" of a commit message (issue #75): the AI's message, with the Jira key of the
// branch as a `Refs:` trailer when it does not name it (`withIssueKey`, issue #74), prefilled in
// Gitsune's commit box (`gitsune://commit-message`; Gitsune never commits by itself). Shown only
// in a repository, when Gitsune is installed: the copy button next to it stays the fallback.
import { GitCommitHorizontal } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { withIssueKey } from '../../lib/ai/commitKey';
import { handOff, useGitsune } from '../../lib/git/handoff';
import { ensureGitsune, gitTab, useGit } from '../../store/git';

export function SendToGitsune({ tabId, message }: { tabId: string; message: string }) {
  const t = useT();
  const inRepository = useGit((s) => !!s.tabs[tabId]?.info);
  const gitsune = useGitsune();
  useEffect(() => {
    if (inRepository) void ensureGitsune();
  }, [inRepository]);
  if (!inRepository || !gitsune) return null;
  const send = () => {
    const branch = gitTab(tabId)?.info?.branch;
    void handOff(tabId, { action: 'commit-message', message: withIssueKey(message, branch) });
  };
  return (
    <button
      type="button"
      className="btn small primary"
      onClick={send}
      data-tip={t('git.gitsune.sendMessageHint')}
    >
      <GitCommitHorizontal size={13} aria-hidden /> {t('git.gitsune.sendMessage')}
    </button>
  );
}
