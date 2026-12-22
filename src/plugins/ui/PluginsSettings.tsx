// Settings › Plugins (ADR 0010): the installed plugins (built-in ones first, all disabled by
// default), enabled for the user or for the workspace of the active tab, their permissions
// (approved when enabling, again when an update asks for more), their own settings (secrets
// go to the keychain), install from a folder or a `.bakuplugin` file, uninstall.
import {
  FolderOpen,
  LayoutList,
  Package,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SettingContribution } from '@baku/plugin-api';
import { describeError, useT } from '../../i18n';
import { useSettings } from '../../store/settings';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../../components/Select';
import { Empty, Setting, Switch } from '../../components/ui';
import { backend } from '../../lib/backend';
import {
  installPlugin,
  refreshPlugins,
  restartPlugin,
  savePluginSecret,
  savePluginSetting,
  setPluginEnabled,
  uninstallPlugin,
} from '../actions';
import { addedPermissions, manifestText, permissionLines, permissionText } from '../model';
import { usePlugins } from '../store';
import type { PluginInfo } from '../types';
import { showPluginView, viewsOf } from '../views';
import { useSettingsDialog } from '../../store/settingsDialog';
import { ListSetting } from './ListSetting';
import './plugins.css';

export function PermissionList({ info }: { info: PluginInfo }) {
  const t = useT();
  const lines = permissionLines(info.manifest);
  const added = new Set(
    (info.approved ? addedPermissions(info.manifest, info.approved) : []).map((l) =>
      JSON.stringify(l),
    ),
  );
  if (!lines.length) return <p className="desc">{t('plugins.permissions.none')}</p>;
  return (
    <ul className="plugin-permissions">
      {lines.map((line) => {
        const key = JSON.stringify(line);
        return (
          <li
            key={key}
            className={[
              added.has(key) && 'added',
              (line.kind === 'processesFull' || line.kind === 'native') && 'full',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {permissionText(line, t)}
            {added.has(key) && ` · ${t('plugins.permissions.new')}`}
          </li>
        );
      })}
    </ul>
  );
}

export function PluginsSettings() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace?.path ?? null;
  const list = usePlugins((s) => s.list);
  const loaded = usePlugins((s) => s.loaded);
  const listed = usePlugins((s) => s.workspace);
  useEffect(() => {
    if (!loaded || listed !== workspace) void usePlugins.getState().load(workspace);
  }, [loaded, listed, workspace]);
  const plugins = [...list.plugins].sort(
    (a, b) =>
      Number(b.source === 'builtin') - Number(a.source === 'builtin') ||
      a.manifest.id.localeCompare(b.manifest.id),
  );
  return (
    <div className="settings-section">
      <p className="desc">{t('plugins.intro')}</p>
      <div className="plugins-toolbar">
        <button type="button" className="btn small" onClick={() => void installPlugin('folder')}>
          <FolderOpen size={14} aria-hidden /> {t('plugins.installFolder')}
        </button>
        <button type="button" className="btn small" onClick={() => void installPlugin('file')}>
          <Package size={14} aria-hidden /> {t('plugins.installFile')}
        </button>
        <button type="button" className="btn small ghost" onClick={() => void refreshPlugins()}>
          <RefreshCw size={14} aria-hidden /> {t('plugins.reload')}
        </button>
      </div>
      {!plugins.length && <Empty icon={<Puzzle size={28} />} title={t('plugins.none')} />}
      {plugins.map((info) => (
        <PluginCard key={info.manifest.id} info={info} workspace={workspace} />
      ))}
      {list.broken.map((b) => (
        <div key={b.dir} className="plugin-card">
          <div className="plugin-card-head">
            <Puzzle size={18} aria-hidden />
            <div className="grow">
              <h4>{b.dir.split(/[\\/]/).pop()}</h4>
              <div className="desc">{describeError(b.error, t)}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function PluginCard({ info, workspace }: { info: PluginInfo; workspace: string | null }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const runtime = usePlugins((s) => s.runtime[info.manifest.id]);
  const m = info.manifest;
  const text = (value: string | undefined) => manifestText(info, value, language);
  const name = text(m.name);
  const settings = m.contributes?.settings ?? [];
  const workspaceValue =
    info.workspaceEnabled === null ? 'follow' : info.workspaceEnabled ? 'on' : 'off';
  return (
    <section className="plugin-card" aria-label={name}>
      <div className="plugin-card-head">
        <Puzzle size={18} aria-hidden />
        <div className="grow">
          <h4>
            {name} <span className="faint">{m.version}</span>
          </h4>
          {m.description && <div className="desc">{text(m.description)}</div>}
          <div className="plugin-tags">
            {info.source === 'builtin' && (
              <span className="plugin-tag">{t('plugins.builtin')}</span>
            )}
            <span className="plugin-tag">{m.license}</span>
            {m.publisher && <span>{m.publisher}</span>}
            <code>{m.id}</code>
            {info.needsApproval && info.enabled && (
              <span className="plugin-tag warn">{t('plugins.needsApproval')}</span>
            )}
            {runtime?.state === 'active' && (
              <span className="plugin-tag">{t('plugins.running')}</span>
            )}
            {runtime?.state === 'failed' && (
              <span
                className="plugin-tag error"
                data-tip={runtime.error ? describeError(runtime.error, t) : undefined}
              >
                {t('plugins.crashed')}
              </span>
            )}
          </div>
        </div>
        <Switch
          label={t('plugins.enabledForMe', { name })}
          on={info.enabled && !info.needsApproval}
          onChange={(on) => void setPluginEnabled(info, null, on)}
        />
      </div>
      <div className="plugin-card-body">
        {workspace && (
          <Setting title={t('plugins.inWorkspace')} desc={t('plugins.inWorkspaceDesc')}>
            <Select<'follow' | 'on' | 'off'>
              aria-label={t('plugins.inWorkspace')}
              value={workspaceValue}
              options={[
                { value: 'follow', label: t('plugins.followUser') },
                { value: 'on', label: t('plugins.enabledHere') },
                { value: 'off', label: t('plugins.disabledHere') },
              ]}
              onChange={(v) =>
                void setPluginEnabled(info, workspace, v === 'follow' ? null : v === 'on')
              }
            />
          </Setting>
        )}
        <details>
          <summary>{t('plugins.permissions.title')}</summary>
          <PermissionList info={info} />
        </details>
        {settings.length > 0 && (
          <details>
            <summary>{t('plugins.settings')}</summary>
            {settings.map((s) => (
              <PluginSetting key={s.key} info={info} setting={s} />
            ))}
          </details>
        )}
        <div className="plugins-toolbar">
          {/* Where its views are: one button each, the Plugin views panel comes forward. */}
          {info.active &&
            viewsOf(info, language).map((v) => (
              <button
                key={v.key}
                type="button"
                className="btn small"
                onClick={() => {
                  useSettingsDialog.getState().hide();
                  showPluginView(v.pluginId, v.view);
                }}
              >
                <LayoutList size={14} aria-hidden /> {t('plugins.views.open', { view: v.title })}
              </button>
            ))}
          {runtime?.state === 'failed' && (
            <button type="button" className="btn small" onClick={() => void restartPlugin(info)}>
              <RotateCcw size={14} aria-hidden /> {t('plugins.restart')}
            </button>
          )}
          {info.source === 'user' && (
            <button
              type="button"
              className="btn small danger"
              onClick={() => void uninstallPlugin(info)}
            >
              <Trash2 size={14} aria-hidden /> {t('plugins.uninstall')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function PluginSetting({ info, setting }: { info: PluginInfo; setting: SettingContribution }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const title = manifestText(info, setting.title, language);
  const desc = setting.description ? manifestText(info, setting.description, language) : undefined;
  const stored = info.settings[setting.key] ?? setting.default;
  const [draft, setDraft] = useState(stored === undefined ? '' : String(stored));
  const [hasSecret, setHasSecret] = useState<boolean | null>(null);
  useEffect(() => {
    if (setting.type !== 'secret') return;
    let live = true;
    void backend.plugins
      .secretHas(info.manifest.id, setting.key)
      .then((has) => live && setHasSecret(has))
      .catch(() => live && setHasSecret(false));
    return () => {
      live = false;
    };
  }, [info.manifest.id, setting.key, setting.type]);

  switch (setting.type) {
    case 'list':
      return <ListSetting info={info} setting={setting} />;
    case 'boolean':
      return (
        <Setting title={title} desc={desc}>
          <Switch
            label={title}
            on={stored === true}
            onChange={(on) => void savePluginSetting(info, setting.key, on)}
          />
        </Setting>
      );
    case 'enum':
      return (
        <Setting title={title} desc={desc}>
          <Select<string>
            aria-label={title}
            value={String(stored ?? '')}
            options={(setting.options ?? []).map((o) => ({
              value: o.value,
              label: manifestText(info, o.title, language),
            }))}
            onChange={(value) => void savePluginSetting(info, setting.key, value)}
          />
        </Setting>
      );
    case 'secret':
      return (
        <Setting
          title={title}
          desc={`${desc ? `${desc} ` : ''}${hasSecret ? t('plugins.secretSet') : t('plugins.secretNotSet')}`}
        >
          <form
            className="plugins-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              void savePluginSecret(info, setting.key, draft).then(() => {
                setDraft('');
                setHasSecret(!!draft);
              });
            }}
          >
            <input
              className="input"
              type="password"
              autoComplete="off"
              aria-label={title}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="btn small" disabled={!draft}>
              {t('common.save')}
            </button>
            {hasSecret && (
              <button
                type="button"
                className="btn small ghost"
                onClick={() =>
                  void savePluginSecret(info, setting.key, null).then(() => setHasSecret(false))
                }
              >
                {t('plugins.clearSecret')}
              </button>
            )}
          </form>
        </Setting>
      );
    default:
      return (
        <Setting title={title} desc={desc}>
          <input
            className="input"
            type={setting.type === 'number' ? 'number' : setting.type === 'url' ? 'url' : 'text'}
            aria-label={title}
            value={draft}
            placeholder={setting.type === 'url' ? 'https://' : undefined}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              const value =
                setting.type === 'number' ? (draft === '' ? '' : Number(draft)) : draft.trim();
              if (value !== (stored ?? '')) void savePluginSetting(info, setting.key, value);
            }}
          />
        </Setting>
      );
  }
}
