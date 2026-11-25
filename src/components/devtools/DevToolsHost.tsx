// Developer toolbox (DevToys-like): its commands in the palette (each tool, opened with the
// editor's selection when there is one) and its window, loaded on the first opening (React tip:
// `lazy` + `Suspense`, nothing on the start-up path).
import { Wrench } from 'lucide-react';
import { createElement, lazy, Suspense, useEffect } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { DEV_TOOLS, openTool, useDevTools } from '../../store/devTools';

const DevToolsWindow = lazy(() => import('./DevToolsWindow'));

function registerDevToolsCommands() {
  const group = (t: Translate) => t('devtools.group');
  const icon = createElement(Wrench, { size: 15 });
  return registerCommands(
    {
      id: 'devtools.open',
      label: (t) => t('devtools.command'),
      group,
      icon,
      run: () => useDevTools.getState().show(),
    },
    ...DEV_TOOLS.map((tool) => ({
      id: `devtools.${tool}`,
      label: (t: Translate) =>
        t('devtools.toolCommand', { name: t(`devtools.tools.${tool}.name`) }),
      hint: (t: Translate) => t(`devtools.tools.${tool}.keywords`),
      group,
      icon,
      run: () => openTool(tool),
    })),
  );
}

export function DevToolsHost() {
  const loaded = useDevTools((s) => s.loaded);
  useEffect(registerDevToolsCommands, []);
  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <DevToolsWindow />
    </Suspense>
  );
}
