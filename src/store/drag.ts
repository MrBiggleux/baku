// From Makeneko 08ae795 `src/store/drag.ts` and Loginu d1cbe0a `src/store/drag.ts`; differences:
// English comments; Makeneko's version (acceptance per surface, preview under the pointer,
// auto-scroll near the edges, long hover) with the `panel` and explorer `files` kinds (editor tabs
// will add theirs); a surface without `accepts` takes everything.
import { useEffect, useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import type { PanelId } from '../lib/panels';
import type { SolutionItemRef } from '../lib/solutionEdit';

/**
 * Drag and drop based on pointer events. HTML5 drag and drop does not fit: the Tauri window
 * intercepts drags to receive dropped files (`dragDropEnabled`), which blocks it on Windows and
 * macOS. Here everything goes through `pointerdown` / `pointermove` / `pointerup`.
 *
 * Drop zones ("surfaces") carry `data-drop-surface="id"` and register with `useDropSurface`;
 * during the drag, the surface under the pointer computes the target (`over`), highlighted, then
 * receives the drop (`drop`). Escape cancels.
 */

/**
 * What is dragged: the tab of a panel, to dock elsewhere; files and folders of the explorer of
 * a main tab (paths relative to its root), to move into another folder; or a project or a
 * solution folder of the Solution view (issue #34), to move into another solution folder.
 */
export type DragData =
  | { kind: 'panel'; panel: PanelId }
  | { kind: 'files'; tabId: string; paths: string[] }
  | { kind: 'solution'; tabId: string; item: SolutionItemRef }
  // A tab of an editor group (issue #71), to reorder it or move it to another group.
  | { kind: 'editor'; tabId: string; group: string; path: string };

/** Preview under the pointer (`DragGhost`). */
export interface DragPreview {
  label: string;
  icon?: ReactNode;
  /** Number of dragged items, shown when more than one. */
  count?: number;
}

export interface DropSurface<T = unknown> {
  /** Kinds accepted by the surface (absent: everything). */
  accepts?: (data: DragData) => boolean;
  /** Target under the pointer (window coordinates); `null`: nothing to drop here. */
  over: (x: number, y: number, data: DragData) => T | null;
  drop: (data: DragData, target: T) => void;
  /** Long hover (a tab: show the list it stands for). */
  hold?: (data: DragData) => void;
}

interface DragState {
  data: DragData | null;
  preview: DragPreview | null;
  x: number;
  y: number;
  /** Hovered surface and the target computed by it. */
  surface: string | null;
  target: unknown;
}

export const useDrag = create<DragState>(() => ({
  data: null,
  preview: null,
  x: 0,
  y: 0,
  surface: null,
  target: null,
}));

const surfaces = new Map<string, { current: DropSurface<never> }>();

/**
 * Registers a drop zone. React tip: the ref receives the functions on every render, the
 * registration only happens once per id (no re-registration on every keystroke).
 */
export function useDropSurface<T>(id: string, surface: DropSurface<T>) {
  const ref = useRef(surface);
  useEffect(() => {
    ref.current = surface;
  });
  useEffect(() => {
    const entry = ref as unknown as { current: DropSurface<never> };
    surfaces.set(id, entry);
    return () => {
      if (surfaces.get(id) === entry) surfaces.delete(id);
    };
  }, [id]);
}

/** Target of the surface `id` during a drag (highlight), otherwise `null`. */
export function useDropTarget<T>(id: string): T | null {
  return useDrag((s) => (s.surface === id ? (s.target as T | null) : null));
}

/** Distance (px) before a click becomes a drag. */
const THRESHOLD = 5;
/** Auto-scroll band near the edges of a `data-autoscroll` area, in px. */
const EDGE = 40;
const HOLD_MS = 550;

/**
 * To call in `onPointerDown` of a draggable element: the drag only starts after a few pixels, a
 * simple click stays a click. Inner controls (checkbox, chevron) keep their behaviour.
 */
export function beginDrag(
  e: React.PointerEvent,
  data: DragData | (() => DragData),
  preview: DragPreview | (() => DragPreview),
) {
  if (e.button !== 0) return;
  const control = (e.target as Element).closest('input, textarea, button, a');
  if (control && control !== e.currentTarget) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let started = false;
  let payload: DragData | null = null;
  let holdTimer: number | undefined;
  let scrollTimer: number | undefined;

  const hitTest = (x: number, y: number) => {
    const element = document.elementFromPoint(x, y);
    const id = element?.closest<HTMLElement>('[data-drop-surface]')?.dataset.dropSurface ?? null;
    const surface = id ? surfaces.get(id)?.current : undefined;
    const accepted = surface && payload && (surface.accepts?.(payload) ?? true);
    const target = accepted ? surface.over(x, y, payload!) : null;
    const previous = useDrag.getState().surface;
    useDrag.setState({ x, y, surface: accepted ? id : null, target });
    if (id !== previous) {
      window.clearTimeout(holdTimer);
      if (accepted && surface.hold) {
        const hold = surface.hold;
        holdTimer = window.setTimeout(() => hold(payload!), HOLD_MS);
      }
    }
  };

  // Auto-scroll near the edges of an area (tree, list).
  const autoScroll = () => {
    const { x, y } = useDrag.getState();
    const area = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-autoscroll]');
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const speed = (d: number) => Math.ceil(((EDGE - d) / EDGE) * 14);
    if (y - rect.top < EDGE) area.scrollTop -= speed(y - rect.top);
    else if (rect.bottom - y < EDGE) area.scrollTop += speed(rect.bottom - y);
    else return;
    hitTest(x, y);
  };

  const start = () => {
    started = true;
    payload = typeof data === 'function' ? data() : data;
    window.getSelection()?.removeAllRanges();
    document.body.classList.add('dnd-active');
    useDrag.setState({
      data: payload,
      preview: typeof preview === 'function' ? preview() : preview,
    });
    scrollTimer = window.setInterval(autoScroll, 30);
  };

  const finish = (dropIt: boolean) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    window.clearTimeout(holdTimer);
    window.clearInterval(scrollTimer);
    if (!started) return;
    document.body.classList.remove('dnd-active');
    const { surface, target } = useDrag.getState();
    useDrag.setState({ data: null, preview: null, surface: null, target: null });
    // Releasing produces a click on the original element: it is swallowed.
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (dropIt && surface && target !== null && payload)
      surfaces.get(surface)?.current.drop(payload, target as never);
  };

  const move = (event: PointerEvent) => {
    if (!started) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < THRESHOLD) return;
      start();
    }
    hitTest(event.clientX, event.clientY);
  };
  const up = () => finish(true);
  const cancel = () => finish(false);
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && started) {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
}
