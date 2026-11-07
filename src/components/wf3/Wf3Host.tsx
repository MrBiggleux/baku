// WF3 conversion dialog (ADR 0020, WF-M2): loaded when first opened (React tip: `lazy` +
// `Suspense`, nothing of the conversion on the start-up path).
import { lazy, Suspense } from 'react';
import { useWf3 } from '../../store/wf3';

const Wf3ConvertDialog = lazy(() => import('./Wf3ConvertDialog'));

export function Wf3Host() {
  // Mounted once opened, and kept: the dialog's closing animation plays.
  const opened = useWf3((s) => s.dialog !== null || s.dialogLoaded);
  if (!opened) return null;
  return (
    <Suspense fallback={null}>
      <Wf3ConvertDialog />
    </Suspense>
  );
}
