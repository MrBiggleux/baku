// WF3 conversion dialog (ADR 0020, WF-M2): loaded when first opened (React tip: `lazy` +
// `Suspense`, nothing of the conversion on the start-up path).
import { lazy, Suspense } from 'react';
import { useWf3Dialog } from '../../store/wf3Dialog';

const Wf3ConvertDialog = lazy(() => import('./Wf3ConvertDialog'));

export function Wf3Host() {
  // Mounted once opened, and kept: the dialog's closing animation plays. A flag of its own: the
  // WF3 store (loaded by its panel or a workflow, which open the dialog) is not at start-up.
  const opened = useWf3Dialog((s) => s.loaded);
  if (!opened) return null;
  return (
    <Suspense fallback={null}>
      <Wf3ConvertDialog />
    </Suspense>
  );
}
