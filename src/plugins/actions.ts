// Actions of Settings › Plugins: enable (after approving the permissions), install, uninstall,
// settings and secrets typed by the user. Light: the workers (manager.ts) are only loaded if
// needed, to apply the change.
import { t } from '../i18n';
import { backend, inDemo } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import { notify } from '../store/toasts';
import { pluginName } from './model';
import { askApproval, usePlugins } from './store';
import type { PluginInfo } from './types';
import { introduceViews } from './views';
import { useSettings } from '../store/settings';

/** Reads the list again and applies it to the running workers. */
export async function refreshPlugins() {
  const manager = await import('./manager');
  await manager.refresh();
}

/**
 * Enables or disables a plugin for the user (`workspace` null) or in a workspace (`value` null
 * there: follow the user's choice). Enabling a plugin whose permissions were never approved, or
 * an update asking for more, shows them first.
 */
export async function setPluginEnabled(
  info: PluginInfo,
  workspace: string | null,
  value: boolean | null,
) {
  let approve = false;
  if (value === true && info.needsApproval) {
    approve = await askApproval(info, workspace);
    if (!approve) return;
  }
  try {
    const updated = await backend.plugins.setEnabled(info.manifest.id, workspace, value, approve);
    usePlugins.getState().put(updated);
    await refreshPlugins();
    // Enabled with its permissions approved: its first view opens once (where to find them).
    const now = usePlugins.getState().list.plugins.find((p) => p.manifest.id === info.manifest.id);
    if (value === true && now) introduceViews(now, useSettings.getState().language);
  } catch (e) {
    notify.error(t('plugins.enableFailed'), e);
  }
}

export async function installPlugin(kind: 'folder' | 'file') {
  const path = await backend.plugins.pick(kind);
  if (!path) {
    if (inDemo) notify.info(t('plugins.demoInstall'));
    return;
  }
  try {
    const info = await backend.plugins.install(path);
    usePlugins.getState().put(info);
    notify.success(
      t('plugins.installed', { name: pluginName(info, useSettings.getState().language) }),
    );
    await refreshPlugins();
  } catch (e) {
    notify.error(t('plugins.installFailed'), e);
  }
}

export async function uninstallPlugin(info: PluginInfo) {
  const name = pluginName(info, useSettings.getState().language);
  const ok = await askConfirm({
    title: t('plugins.uninstallTitle', { name }),
    message: t('plugins.uninstallMessage'),
    confirmLabel: t('plugins.uninstall'),
    danger: true,
  });
  if (!ok) return;
  try {
    const manager = await import('./manager');
    await manager.stopPlugin(info.manifest.id);
    await backend.plugins.uninstall(info.manifest.id);
    await manager.refresh();
  } catch (e) {
    notify.error(t('plugins.uninstallFailed'), e);
  }
}

export async function savePluginSetting(info: PluginInfo, key: string, value: unknown) {
  try {
    await backend.plugins.setSettings(info.manifest.id, { [key]: value === '' ? null : value });
    usePlugins.getState().put({
      ...info,
      settings: { ...info.settings, [key]: value },
    });
    await refreshPlugins();
  } catch (e) {
    notify.error(t('plugins.settingFailed'), e);
  }
}

/** A secret setting goes straight to the keychain (never to the settings file nor the plugin). */
export async function savePluginSecret(info: PluginInfo, name: string, value: string | null) {
  try {
    if (value) await backend.plugins.secretSet(info.manifest.id, name, value);
    else await backend.plugins.secretDelete(info.manifest.id, name);
    notify.flash(value ? t('plugins.secretSaved') : t('plugins.secretCleared'));
  } catch (e) {
    notify.error(t('plugins.settingFailed'), e);
  }
}

/** Starts a failed plugin again (its next activation event, or now if one already happened). */
export async function restartPlugin(info: PluginInfo) {
  const reason = usePlugins.getState().runtime[info.manifest.id]?.reason;
  const manager = await import('./manager');
  await manager.stopPlugin(info.manifest.id);
  if (reason) await manager.ensureActive(info.manifest.id, reason);
}
