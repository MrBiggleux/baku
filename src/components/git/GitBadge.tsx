// Git state of an explorer row (issue #75): a letter for a file (M, A, D, R, U, C: readable without
// the colours), a dot for a folder holding changes; the row's label is coloured by the theme.
import { memo } from 'react';
import { useT } from '../../i18n';
import { GIT_LETTERS } from '../../lib/git/decorations';
import type { FileState } from '../../lib/git/types';
import '../../styles/git.css';

export const GitBadge = memo(function GitBadge({
  state,
  folder,
}: {
  state: FileState;
  folder: boolean;
}) {
  const t = useT();
  const label = folder
    ? t('git.folderState', { state: t(`git.states.${state}`) })
    : t(`git.states.${state}`);
  return (
    <span className={`git-badge git-${state}`} data-tip={label} aria-label={label} role="img">
      {folder ? '•' : GIT_LETTERS[state]}
    </span>
  );
});
