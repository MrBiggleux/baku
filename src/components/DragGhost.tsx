// From Makeneko 08ae795 `src/components/DragGhost.tsx`; differences: English comments, label and
// icon only (no action colours), CSS fade instead of `motion`.
import { useDrag } from '../store/drag';

/**
 * Preview of what is dragged, under the pointer (pointer drag and drop of `store/drag.ts`).
 * Rendered once, at the root of the app.
 */
export function DragGhost() {
  const preview = useDrag((s) => s.preview);
  const x = useDrag((s) => s.x);
  const y = useDrag((s) => s.y);
  const dropping = useDrag((s) => s.target !== null);
  if (!preview) return null;
  return (
    <div
      className={`drag-ghost${dropping ? ' can-drop' : ''}`}
      style={{ left: x + 14, top: y + 10 }}
      aria-hidden
    >
      {preview.icon}
      <span className="ellipsis">{preview.label}</span>
      {(preview.count ?? 1) > 1 && <span className="drag-ghost-count">{preview.count}</span>}
    </div>
  );
}
