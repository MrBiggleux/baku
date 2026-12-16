import { describeError, useT } from '../../i18n';
import { useWorkspaceName, type WorkspaceTab } from '../../store/workspace';
import { Keys } from '../ui';
import { NotesList } from '../notes/LazyNotesList';

/**
 * Centre of a workspace tab while no file is open (the editor comes with issue #17): the
 * workspace, and the shortcuts to start working, as an empty editor area in Rider or VS Code.
 */
export function WorkspaceHome({ tab }: { tab: WorkspaceTab }) {
  const t = useT();
  const name = useWorkspaceName(tab.workspace?.path, tab.workspace?.name ?? '');
  if (tab.error != null)
    return (
      <div className="ws-home">
        <p className="start-error" role="alert">
          {describeError(tab.error, t)}
        </p>
      </div>
    );
  if (!tab.workspace)
    return (
      <div className="ws-home">
        <p className="faint" aria-live="polite">
          {t('shell.start.opening', { name: tab.path ?? '' })}
        </p>
      </div>
    );
  return (
    <div className="ws-home">
      <h2>{name}</h2>
      <p className="faint">{tab.workspace.path}</p>
      <dl className="ws-home-keys">
        <dt>{t('shell.home.commandPalette')}</dt>
        <dd>
          <Keys id="commandPalette" />
        </dd>
        <dt>{t('shell.home.quickOpen')}</dt>
        <dd>
          <Keys id="quickOpen" />
        </dd>
        <dt>{t('shell.home.findInFiles')}</dt>
        <dd>
          <Keys id="findInFiles" />
        </dd>
        <dt>{t('shell.home.newTab')}</dt>
        <dd>
          <Keys id="newWorkspaceTab" />
        </dd>
      </dl>
      {/* Notes: kept by Baku, open in any workspace (store/notes.ts). */}
      <section className="ws-home-notes start-section" aria-labelledby="ws-home-notes">
        <h2 id="ws-home-notes">{t('notes.group')}</h2>
        <NotesList tabId={tab.id} />
      </section>
    </div>
  );
}
