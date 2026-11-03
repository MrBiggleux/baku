// Status items of the plugins (`contributes.statusItems`, set by `status.set`) in the status bar;
// a click runs the item's command. Light: only the store, the host is loaded on the click.
import { memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PluginIcon } from './ui/icons';
import { usePlugins } from './store';

export const PluginStatusItems = memo(function PluginStatusItems() {
  // React tip: `useShallow` re-renders only when an item changes, not on other plugin state.
  const items = usePlugins(useShallow((s) => Object.entries(s.status)));
  return items.map(([key, item]) => {
    const content = (
      <>
        <PluginIcon name={item.icon} size={13} />
        {item.text}
      </>
    );
    const tone = item.tone && item.tone !== 'neutral' ? ` tone-${item.tone}` : '';
    return item.command ? (
      <button
        key={key}
        type="button"
        className={`status-item status-button${tone}`}
        data-tip={item.tooltip}
        aria-label={item.tooltip ?? item.text}
        onClick={() =>
          void import('./manager').then((m) => m.runPluginCommand(item.pluginId, item.command!))
        }
      >
        {content}
      </button>
    ) : (
      <span key={key} className={`status-item${tone}`} data-tip={item.tooltip}>
        {content}
      </span>
    );
  });
});
