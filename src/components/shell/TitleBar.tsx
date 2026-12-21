import { CircleHelp, FileCode2, FolderOpen, Settings, Wrench } from 'lucide-react';
import { useT } from '../../i18n';
import { useSettingsDialog } from '../../store/settingsDialog';
import { withShortcut } from '../../lib/shortcuts';
import { useHelp } from '../../store/help';
import { useDevTools } from '../../store/devTools';
import { PanelsMenu } from '../dock/PanelsMenu';
import { SeasonalLogo } from '../seasons/SeasonalLogo';
import { PluginViewsMenu } from '../../plugins/ui/PluginViewsMenu';
import { BoardsToolbar } from '../boards/BoardsToolbar';
import { DebugToolbar } from '../debug/DebugToolbar';
import { UpdateBadge } from '../updates/UpdateBadge';
import { openWorkspaceWithDialog } from './openWorkspace';
import { WorkspaceTabs } from './WorkspaceTabs';

/** Title bar: application, main tabs (one per workspace), workspace actions, help and panels menu. */
export function TitleBar() {
  const t = useT();
  return (
    <header className="titlebar">
      <SeasonalLogo className="titlebar-logo" size={20} alt="Baku" />
      <WorkspaceTabs />
      {/* Sketch, board and port, Verify and Upload of a workspace with sketches (ADR 0019). */}
      <BoardsToolbar />
      {/* Startup project and "start debugging", or the controls of the running session. */}
      <DebugToolbar />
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
      <button
        type="button"
        className="icon-btn"
        aria-label={t('devtools.title')}
        data-tip={t('devtools.title')}
        onClick={() => useDevTools.getState().show()}
      >
        <Wrench size={16} />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t('shell.title.help')}
        data-tip={withShortcut(t('shell.title.help'), 'help', t)}
        onClick={() => useHelp.getState().show()}
      >
        <CircleHelp size={16} />
      </button>
      <PluginViewsMenu />
      <PanelsMenu />
      <UpdateBadge />
      <button
        type="button"
        className="icon-btn"
        aria-label={t('shell.title.settings')}
        data-tip={t('shell.title.settings')}
        onClick={() => useSettingsDialog.getState().show()}
      >
        <Settings size={16} />
      </button>
    </header>
  );
}
