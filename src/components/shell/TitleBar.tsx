import { FolderOpen, FileCode2, X } from 'lucide-react';
import { useT } from '../../i18n';
import { useWorkspace } from '../../store/workspace';
import { PanelsMenu } from '../dock/PanelsMenu';
import { openWorkspaceWithDialog } from './openWorkspace';

/** Title bar: application, opened workspace, workspace actions and the panels menu. */
export function TitleBar() {
  const t = useT();
  // React tip: narrow selectors (one field each) re-render this bar only when that field changes.
  const workspace = useWorkspace((s) => s.current);
  const close = useWorkspace((s) => s.close);

  return (
    <header className="titlebar">
      <img className="titlebar-logo" src="/baku.svg" alt="" width={20} height={20} />
      <span className="titlebar-app">Baku</span>
      {workspace && (
        <>
          <span className="titlebar-sep" aria-hidden>
            /
          </span>
          <span className="titlebar-workspace ellipsis" title={workspace.path}>
            {workspace.name}
          </span>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('shell.title.closeWorkspace')}
            data-tip={t('shell.title.closeWorkspace')}
            onClick={close}
          >
            <X size={14} />
          </button>
        </>
      )}
      <span className="grow" />
      <button
        type="button"
        className="icon-btn"
        aria-label={t('shell.title.openFolder')}
        data-tip={t('shell.title.openFolder')}
        onClick={() => void openWorkspaceWithDialog('folder')}
      >
        <FolderOpen size={16} />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t('shell.title.openSolution')}
        data-tip={t('shell.title.openSolution')}
        onClick={() => void openWorkspaceWithDialog('solution')}
      >
        <FileCode2 size={16} />
      </button>
      <PanelsMenu />
    </header>
  );
}
