// The notes list, loaded after start-up: the notes (store, list, detection) are a lazy chunk of
// their own (LAZY_VIEW_MODULES in vite.config.ts), out of the start-up budget.
import { lazy, Suspense } from 'react';

// React tip: `lazy` takes a module with a default export; `.then` adapts a named one.
const List = lazy(() => import('./NotesList').then((m) => ({ default: m.NotesList })));

export function NotesList({ tabId }: { tabId: string }) {
  return (
    <Suspense fallback={null}>
      <List tabId={tabId} />
    </Suspense>
  );
}
