// Search everywhere (issue #50): its command (Shift twice, or the preset's shortcut), registered
// at start-up; the popup itself is a chunk of its own, loaded on first use.
import { Telescope } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { registerCommands } from '../../lib/commands';
import { useEverywhere } from '../../store/searchEverywhere';

const SearchEverywhere = lazy(() => import('./SearchEverywhere'));

export function SearchEverywhereHost() {
  const loaded = useEverywhere((s) => s.loaded);
  // React tip: `registerCommands` returns the unregistering function, the cleanup of the effect.
  useEffect(() => {
    return registerCommands({
      id: 'workbench.searchEverywhere',
      label: (t) => t('search.everywhere.title'),
      icon: <Telescope size={15} />,
      shortcut: 'searchEverywhere',
      // Pressed again, the popup closes (as the palette's shortcuts).
      run: () => {
        const state = useEverywhere.getState();
        if (state.open) state.hide();
        else state.show();
      },
    });
  }, []);
  return loaded ? (
    <Suspense fallback={null}>
      <SearchEverywhere />
    </Suspense>
  ) : null;
}
