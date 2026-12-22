import { useMemo } from 'react';
import { useT } from '../../i18n';
import { allFolders } from '../../lib/solutionEdit';
import type { Workspace } from '../../lib/types';
import { Select } from '../Select';

/** Solution folder picker ('' = the root). */
export function FolderSelect({
  workspace,
  value,
  onChange,
  id,
  'aria-label': ariaLabel,
}: {
  workspace: Workspace;
  value: string;
  onChange: (folder: string) => void;
  id?: string;
  'aria-label'?: string;
}) {
  const t = useT();
  const folders = useMemo(() => allFolders(workspace.solution.nodes), [workspace]);
  return (
    <Select
      id={id}
      value={value}
      aria-label={ariaLabel}
      onChange={onChange}
      options={[
        { value: '', label: t('dotnet.solution.root') },
        ...folders.map((f) => ({
          value: f.path,
          label: `${'  '.repeat(f.depth)}${f.name}`,
          hint: f.path,
        })),
      ]}
    />
  );
}
