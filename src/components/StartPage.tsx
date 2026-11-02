import { FileCode2, Folder, FolderOpen, Layers, X } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { describeError, useLocale, useT } from '../i18n';
import { backend, inDemo } from '../lib/backend';
import type { AppInfo, WorkspaceKind } from '../lib/types';
import { useWorkspace, type RecentWorkspace } from '../store/workspace';
import { openWorkspaceWithDialog } from './shell/openWorkspace';

const KIND_ICONS: Record<WorkspaceKind, typeof Folder> = {
  folder: Folder,
  sln: Layers,
  slnx: Layers,
  project: FileCode2,
};

/** Start page, in the centre of the dock while no file is open: open a workspace, recents. */
export function StartPage() {
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const recent = useWorkspace((s) => s.recent);
  const opening = useWorkspace((s) => s.opening);
  const error = useWorkspace((s) => s.error);

  useEffect(() => {
    void backend.appInfo().then(setInfo);
  }, []);

  return (
    <div className="start">
      <div className="start-hero">
        <img src="/baku.svg" alt="" width={72} height={72} />
        <div>
          <h1>Baku</h1>
          <p className="muted">{t('common.tagline')}</p>
          {info && <p className="faint">{t('common.version', { version: info.version })}</p>}
        </div>
      </div>
      <div className="start-columns">
        <section className="start-section" aria-labelledby="start-open">
          <h2 id="start-open">{t('shell.start.open')}</h2>
          <button
            type="button"
            className="start-action"
            disabled={inDemo}
            onClick={() => void openWorkspaceWithDialog('folder')}
          >
            <FolderOpen size={18} />
            {t('shell.start.openFolder')}
          </button>
          <button
            type="button"
            className="start-action"
            disabled={inDemo}
            onClick={() => void openWorkspaceWithDialog('solution')}
          >
            <FileCode2 size={18} />
            {t('shell.start.openSolution')}
          </button>
          <p className="faint">{inDemo ? t('shell.start.demo') : t('shell.start.openHint')}</p>
        </section>
        <section className="start-section" aria-labelledby="start-recent">
          <h2 id="start-recent">{t('shell.start.recent')}</h2>
          {recent.length === 0 && <p className="faint">{t('shell.start.noRecent')}</p>}
          <ul className="start-recent">
            {recent.map((item) => (
              <RecentItem key={item.path} item={item} />
            ))}
          </ul>
          {opening && (
            <p className="faint" aria-live="polite">
              {t('shell.start.opening', { name: opening })}
            </p>
          )}
          {error != null && (
            <p className="start-error" role="alert">
              {describeError(error, t)}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

// React tip: `memo` skips re-rendering a row whose props did not change; `item` comes straight
// from the store, so it keeps the same identity until that entry changes.
const RecentItem = memo(function RecentItem({ item }: { item: RecentWorkspace }) {
  const t = useT();
  const locale = useLocale();
  const Icon = KIND_ICONS[item.kind];
  const date = new Date(item.openedAt).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
  });
  return (
    <li className="start-recent-item">
      <button
        type="button"
        className="start-recent-open"
        onClick={() => void useWorkspace.getState().open(item.path)}
      >
        <Icon size={16} className="start-recent-icon" />
        <span className="start-recent-text">
          <span className="start-recent-name">{item.name}</span>
          <span className="start-recent-path faint ellipsis">{item.path}</span>
        </span>
        <span className="faint start-recent-date">{date}</span>
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('shell.start.forget')}
        data-tip={t('shell.start.forget')}
        onClick={() => useWorkspace.getState().forget(item.path)}
      >
        <X size={12} />
      </button>
    </li>
  );
});
