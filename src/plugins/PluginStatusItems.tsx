// Status items of the plugins (`contributes.statusItems`, set by `status.set`) in the status bar;
// a click runs the item's command. Light: only the store, the host is loaded on the click.
import { memo } from 'react';
import { PluginIcon } from './ui/icons';
import { usePlugins } from './store';

export const PluginStatusItems = memo(function PluginStatusItems() {
  // React tip: a narrow selector: the status object is replaced only when an item changes.
  const status = usePlugins((s) => s.status);
  return Object.entries(status).map(([key, item]) => {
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
