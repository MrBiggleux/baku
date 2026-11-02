// From Gitsune ae9906a / Makeneko 08ae795 `src/components/Splitter.tsx`; differences: English
// comments, generic (size, bounds and setters passed as props instead of the app's layout store),
// accessible name translated (`ui.resize`), End key for the maximum.
import { useRef } from 'react';
import { useT } from '../i18n';

export interface SplitterProps {
  /** Current size of the panel (px). */
  size: number;
  min: number;
  max: number;
  /** New size requested (already bounded by `min` and `max`). */
  onResize: (size: number) => void;
  /** Back to the default size (double-click, Enter or Home). */
  onReset?: () => void;
  /** Side of the panel where the handle is (`end`: right / bottom of the panel, `start`: left / top). */
  edge: 'start' | 'end';
  /** `vertical`: a vertical bar between two columns; `horizontal`: between two rows. */
  orientation?: 'vertical' | 'horizontal';
  /** Name of the resized panel, for screen readers ("Explorer"). */
  label?: string;
}

/**
 * Resizing handle of a panel: drag (mouse, pen or touch), arrow keys (Shift: bigger steps),
 * double-click, Enter or Home for the default size, End for the maximum.
 */
export function Splitter({
  size,
  min,
  max,
  onResize,
  onReset,
  edge,
  orientation = 'vertical',
  label,
}: SplitterProps) {
  const t = useT();
  // React tip: a ref keeps the drag state without re-rendering on every pixel.
  const drag = useRef<{ start: number; size: number } | null>(null);
  const vertical = orientation === 'vertical';
  const sign = edge === 'end' ? 1 : -1;
  const resize = (value: number) => onResize(Math.round(Math.min(max, Math.max(min, value))));

  return (
    <div
      className={`splitter ${orientation}`}
      role="separator"
      aria-orientation={orientation}
      aria-valuenow={Math.round(size)}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label={label}
      tabIndex={0}
      title={t('ui.resize')}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { start: vertical ? e.clientX : e.clientY, size };
        document.body.classList.add(vertical ? 'resizing-x' : 'resizing-y');
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const delta = (vertical ? e.clientX : e.clientY) - drag.current.start;
        resize(drag.current.size + sign * delta);
      }}
      onPointerUp={(e) => {
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        document.body.classList.remove('resizing-x', 'resizing-y');
      }}
      onLostPointerCapture={() => {
        drag.current = null;
        document.body.classList.remove('resizing-x', 'resizing-y');
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const more = vertical ? 'ArrowRight' : 'ArrowDown';
        const less = vertical ? 'ArrowLeft' : 'ArrowUp';
        if (e.key === more) resize(size + sign * step);
        else if (e.key === less) resize(size - sign * step);
        else if ((e.key === 'Home' || e.key === 'Enter') && onReset) onReset();
        else if (e.key === 'End') resize(max);
        else return;
        e.preventDefault();
      }}
    />
  );
}
