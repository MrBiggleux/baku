// "Open in Gitsune" (issue #75, ADR 0005): a `gitsune://` link opened by the system when Gitsune
// is installed, else the useful text copied (repository path, file, SHA, branch name, commit
// message) with a word saying that Gitsune would have done it.
import { t } from '../../i18n';
import { backend } from '../backend';
import { ensureGitsune, gitTab, useGit } from '../../store/git';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { fallbackText, gitsuneLink, type GitsuneTarget } from './gitsuneLinks';

/** How a hand-off went: Gitsune opened, or the text copied. */
export type HandOff = 'gitsune' | 'copied' | 'failed';

/** Repository of a main tab: the engine's answer, or the workspace root before it. */
function repositoryOf(tabId: string): { repoRoot: string; prefix: string } | null {
  const info = gitTab(tabId)?.info;
  if (info) return { repoRoot: info.repoRoot, prefix: info.prefix };
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
  return root ? { repoRoot: root, prefix: '' } : null;
}

async function copy(text: string, title: string): Promise<HandOff> {
  try {
    await navigator.clipboard.writeText(text);
    notify.info(title, t('git.gitsune.notInstalled'));
    return 'copied';
  } catch (error) {
    notify.error(t('git.gitsune.copyFailed'), error);
    return 'failed';
  }
}

/** Hands a place of the repository of a main tab to Gitsune (or copies it). */
export async function handOff(tabId: string, target: GitsuneTarget): Promise<HandOff> {
  const repository = repositoryOf(tabId);
  if (!repository) return 'failed';
  const text = fallbackText(repository.repoRoot, target);
  const link = gitsuneLink(repository.repoRoot, repository.prefix, target);
  const copied = t(COPIED[target.action], { text: shorten(text) });
  if (!link || !(await ensureGitsune())) return copy(text, copied);
  try {
    await backend.git.openGitsune(link);
    notify.flash(t('git.gitsune.opened'));
    return 'gitsune';
  } catch (error) {
    notify.error(t('git.gitsune.openFailed'), error);
    return copy(text, copied);
  }
}

const COPIED = {
  open: 'git.gitsune.copied.open',
  history: 'git.gitsune.copied.history',
  blame: 'git.gitsune.copied.blame',
  commit: 'git.gitsune.copied.commit',
  branch: 'git.gitsune.copied.branch',
  'commit-message': 'git.gitsune.copied.commitMessage',
} as const;

const shorten = (text: string) => {
  const line = text.split('\n')[0];
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};

/** Gitsune installed (known after the first `ensureGitsune`); React selector. */
export const useGitsune = () => useGit((s) => s.gitsune);
