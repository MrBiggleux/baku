// From Makeneko 08ae795 `src/components/ColumnResizer.tsx`; differences: English comments, the
// width and its saving given by the caller (no `store/layout.ts` table), a handle on the left or
// right edge of the header (the column right of a flexible one grows when dragged left),
// double click fits the content (as Loginu d1cbe0a `LogTable.tsx`) instead of the initial width,
// focusable with ← → and Enter (fit), `data-tip` instead of `title`.
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

export interface ColumnResizerProps {
  /** Accessible name and tooltip ("Resize the column File"). */
  label: string;
  /** Edge of the header cell the handle sits on. */
  edge: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  /** New width wanted (the caller keeps it within its bounds and saves it). */
  onResize: (width: number) => void;
  /** Fits the column to its content (double click, Enter). */
  onFit: () => void;
}

/** Keyboard step, in px. */
const STEP = 10;

/**
 * Handle between two column headers: dragging it (pointer events, never HTML5 drag and drop)
 * resizes the column, double click fits it to its content. Keyboard: ← → move the separator.
 */
export function ColumnResizer({
  label,
  edge,
  width,
  min,
  max,
  onResize,
  onFit,
}: ColumnResizerProps) {
  // The separator follows the pointer: on the left edge, moving right makes the column narrower.
  const sign = edge === 'right' ? 1 : -1;

  const onPointerDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = width;
    const handle = e.currentTarget;
    // React tip: the pointer is captured by the handle, so the moves outside the header (or the
    // window) still reach it; the listeners are plain DOM ones, removed at the end of the drag.
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('active');
    document.body.classList.add('col-resizing');
    const move = (event: PointerEvent) => onResize(startWidth + sign * (event.clientX - startX));
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      handle.classList.remove('active');
      document.body.classList.remove('col-resizing');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === 'ArrowLeft') onResize(width - sign * STEP);
    else if (e.key === 'ArrowRight') onResize(width + sign * STEP);
    else if (e.key === 'Enter') onFit();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <span
      className={`col-resizer ${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-tip={label}
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onFit();
      }}
      onKeyDown={onKeyDown}
    />
  );
}
