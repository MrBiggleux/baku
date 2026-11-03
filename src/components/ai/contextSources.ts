import { useMemo } from 'react';
import { aiContextSources } from '../../plugins/aiContext';
import { usePlugins } from '../../plugins/store';
import { useSettings } from '../../store/settings';

/**
 * Document providers of the enabled plugins (`aiContext`, issue #64), in the UI language.
 * React tip: two narrow selectors, then `useMemo`: the list is rebuilt only when the plugins or
 * the language change, so the composer's menus keep the same objects between renders.
 */
export function useAiContextSources() {
  const plugins = usePlugins((s) => s.list.plugins);
  const language = useSettings((s) => s.language);
  return useMemo(() => aiContextSources(plugins, language), [plugins, language]);
}
