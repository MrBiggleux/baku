import { FileCode2, Folder, FolderOpen, Import, Keyboard, Layers, X } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useLocale, useT } from '../i18n';
import { backend, inDemo } from '../lib/backend';
import { KEYMAP_IDS, KEYMAP_NAMES } from '../lib/keymaps';
import type { AppInfo, WorkspaceKind } from '../lib/types';
import { useSettings } from '../store/settings';
import { useSettingsDialog } from '../store/settingsDialog';
import { useSettingsImport } from '../store/settingsImport';
import { useWorkspace, useWorkspaceName, type RecentWorkspace } from '../store/workspace';
import { openWorkspaceWithDialog } from './shell/openWorkspace';
import { NotesList } from './notes/LazyNotesList';
import { SeasonalLogo } from './seasons/SeasonalLogo';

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
  const activeId = useWorkspace((s) => s.activeId);

  useEffect(() => {
    void backend.appInfo().then(setInfo);
  }, []);

  return (
    <div className="start">
      <div className="start-hero">
        <SeasonalLogo className="start-logo" size={72} alt="" />
        <div>
          <h1>Baku</h1>
          <p className="muted">{t('common.tagline')}</p>
          {info && <p className="faint">{t('common.version', { version: info.version })}</p>}
        </div>
      </div>
      <KeymapChoice />
      <div className="start-columns">
        <div className="start-column">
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
          {/* Notes: untitled texts kept by Baku (store/notes.ts), without a workspace. */}
          <section className="start-section" aria-labelledby="start-notes">
            <h2 id="start-notes">{t('notes.group')}</h2>
            <NotesList tabId={activeId} />
          </section>
        </div>
        <section className="start-section" aria-labelledby="start-recent">
          <h2 id="start-recent">{t('shell.start.recent')}</h2>
          {recent.length === 0 && <p className="faint">{t('shell.start.noRecent')}</p>}
          <ul className="start-recent">
            {recent.map((item) => (
              <RecentItem key={item.path} item={item} />
            ))}
          </ul>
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
  const name = useWorkspaceName(item.path, item.name);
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
          <span className="start-recent-name">{name}</span>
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

/**
 * Automated browser (Playwright: screenshots, benchmarks): no first-start question over the
 * page, unless `?keymap` is in the address.
 */
const automated = () => {
  if (typeof navigator === 'undefined' || !navigator.webdriver) return false;
  try {
    return !new URLSearchParams(location.search).has('keymap');
  } catch {
    return true;
  }
};

/**
 * First start (issue #28): the keymap of the IDE the user comes from, asked once on the start
 * page until a preset is picked or the question dismissed (Settings › Keymap afterwards).
 */
function KeymapChoice() {
  const t = useT();
  const chosen = useSettings((s) => s.keymapChosen);
  const keymap = useSettings((s) => s.keymap);
  if (chosen || automated()) return null;
  const done = () => useSettings.getState().set({ keymapChosen: true });
  return (
    <section className="start-keymap" aria-labelledby="start-keymap">
      <Keyboard size={22} className="start-keymap-icon" aria-hidden />
      <div className="start-keymap-text">
        <h2 id="start-keymap">{t('shell.start.keymapTitle')}</h2>
        <p className="faint">{t('shell.start.keymapDesc')}</p>
        <div className="start-keymap-choices">
          {KEYMAP_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className={`btn${id === keymap ? ' primary' : ''}`}
              onClick={() => useSettings.getState().set({ keymap: id, keymapChosen: true })}
            >
              {KEYMAP_NAMES[id]}
            </button>
          ))}
          <button
            type="button"
            className="btn ghost"
            onClick={() => useSettingsImport.getState().show()}
          >
            <Import size={14} aria-hidden />
            {t('imports.settings.open')}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              done();
              useSettingsDialog.getState().show('keymap');
            }}
          >
            {t('shell.start.keymapSettings')}
          </button>
          <button type="button" className="btn ghost" onClick={done}>
            {t('shell.start.keymapLater')}
          </button>
        </div>
      </div>
    </section>
  );
}
