// "Plugin views" button of the title bar (issue #53): shown once an enabled plugin has views
// (Jira issues, Confluence pages, GitHub, SonarQube…), a menu of them; each opens in the Plugin
// views panel. The same keyboard menu as the Panels button (arrows, Enter, Escape).
import { LayoutList, Puzzle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { DockMenu, type DockMenuEntry } from '../../components/dock/DockMenu';
import { useSettings } from '../../store/settings';
import { usePlugins } from '../store';
import { activeViews, showPluginView } from '../views';

export function PluginViewsMenu() {
  const t = useT();
  const plugins = usePlugins((s) => s.list.plugins);
  const language = useSettings((s) => s.language);
  // React tip: derived once per change of the list or the language (`useMemo`).
  const views = useMemo(() => activeViews(plugins, language), [plugins, language]);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  if (!views.length) return null;
  const items: DockMenuEntry[] = views.map((v) => ({
    label: v.label,
    icon: <LayoutList size={14} />,
    onSelect: () => showPluginView(v.pluginId, v.view),
  }));
  const label = t('plugins.views.menu');
  return (
    <>
      <button
        type="button"
        className={`icon-btn${at ? ' active' : ''}`}
        aria-label={label}
        data-tip={label}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: rect.left, y: rect.bottom + 4 });
        }}
      >
        <Puzzle size={16} />
      </button>
      {at && <DockMenu title={label} items={items} at={at} onClose={() => setAt(null)} />}
    </>
  );
}
