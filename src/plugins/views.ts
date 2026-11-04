// Views of the enabled plugins and where they open (issue #53): the list shown by the Plugin views
// panel, the title bar's "Plugin views" menu, the palette and Settings › Plugins; showing one
// (the panel comes forward, the plugin is activated by `onView:<view>`); and, once per plugin,
// its first view opened when the user enables it, with a toast to come back to it. The manager is
// only loaded to activate the plugin (never at start-up).
import { t } from '../i18n';
import { useLayout } from '../store/layout';
import { notify } from '../store/toasts';
import { manifestText, pluginName } from './model';
import { usePlugins } from './store';
import type { PluginInfo } from './types';

export interface PluginViewRef {
  /** `<plugin id>\n<view id>`. */
  key: string;
  pluginId: string;
  view: string;
  /** `Jira · Issues`. */
  label: string;
  /** The view's own title (`Issues`). */
  title: string;
}

/** The views of a plugin, in the UI language. */
export function viewsOf(info: PluginInfo, language: string): PluginViewRef[] {
  const name = pluginName(info, language);
  return (info.manifest.contributes?.views ?? []).map((v) => {
    const title = manifestText(info, v.title, language);
    return {
      key: `${info.manifest.id}\n${v.id}`,
      pluginId: info.manifest.id,
      view: v.id,
      label: `${name} · ${title}`,
      title,
    };
  });
}

/** The views of the active plugins (React tip: derive it with `useMemo` in a component). */
export const activeViews = (plugins: readonly PluginInfo[], language: string) =>
  plugins.filter((p) => p.active).flatMap((p) => viewsOf(p, language));

/** Shows a view in the Plugin views panel (the panel comes forward) and activates its plugin. */
export function showPluginView(pluginId: string, view: string) {
  usePlugins.getState().revealItem(pluginId, view, '');
  useLayout.getState().show('pluginViews');
  void import('./manager').then((m) => m.trigger(`onView:${view}`));
}

/** Plugins whose first view was already opened when they were enabled (on this machine). */
const INTRODUCED = 'baku.plugins.viewsIntroduced';

function introduced(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(INTRODUCED) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * A plugin just enabled (its permissions approved): its first view opens once, and a toast says
 * where its views are, with a button to open it again.
 */
export function introduceViews(info: PluginInfo, language: string) {
  const views = viewsOf(info, language);
  if (!info.active || !views.length) return;
  const done = introduced();
  if (done.includes(info.manifest.id)) return;
  try {
    localStorage.setItem(INTRODUCED, JSON.stringify([...done, info.manifest.id]));
  } catch {
    // Storage unavailable: introduced again next time, nothing else.
  }
  const first = views[0];
  showPluginView(first.pluginId, first.view);
  notify.action(
    t('plugins.views.ready', { name: pluginName(info, language) }),
    t('plugins.views.readyDetail'),
    {
      label: t('plugins.views.open', { view: first.title }),
      run: () => showPluginView(first.pluginId, first.view),
    },
  );
}
