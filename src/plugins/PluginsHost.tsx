// Entry of the plugin host in the shell (ADR 0010, issue #53). Nothing on the start-up path:
// the host (manager.ts) is loaded once the window is idle, lists the plugins, and starts a
// plugin's worker only on one of its activation events. Its dialogs load when first needed.
import { lazy, Suspense, useEffect } from 'react';
import { usePluginDialogs } from './store';

const PluginDialogs = lazy(() => import('./ui/PluginDialogs'));

/** After the first paint and the idle time of the start-up (ADR 0008). */
function whenIdle(run: () => void): () => void {
  const idle = (
    window as {
      requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }
  ).requestIdleCallback;
  if (idle) {
    const id = idle(run, { timeout: 3000 });
    return () => (window as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
  }
  const timer = setTimeout(run, 1500);
  return () => clearTimeout(timer);
}

export function PluginsHost() {
  const open = usePluginDialogs((s) => !!(s.approval || s.device || s.reply || s.pick || s.input));
  useEffect(() => {
    return whenIdle(() => {
      void import('./manager').then((m) => m.startPluginHost());
    });
  }, []);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <PluginDialogs />
    </Suspense>
  );
}
