// From Inkoi d5ddf2a `src/bestiaire/useModalSize.ts` (itself from Gitsune's `useModalSize` in
// `src/components/ui.tsx`, also in Loginu d1cbe0a `src/hooks/useModalSize.ts`); differences:
// English comments, storage key `baku.modal.<key>`, storage passed to `readModalSize` (tests).
import { useEffect, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

export interface ModalSize {
  width: number;
  height: number;
}

export interface ModalSizeState {
  size: ModalSize | null;
  maximized: boolean;
}

const MIN_WIDTH = 560;
const MIN_HEIGHT = 420;
/** Margin kept around the window (16 px on each side, like the `.modal-backdrop` padding). */
const MARGIN = 32;

const storageKey = (key: string) => `baku.modal.${key}`;

/** Local storage, if the environment has one (not in tests, nor in a private context). */
const localStore = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

/** Saved size; nothing when the key is missing or unreadable. */
export function readModalSize(
  key: string | undefined,
  storage: Pick<Storage, 'getItem'> | undefined = localStore(),
): ModalSizeState {
  if (!key || !storage) return { size: null, maximized: false };
  try {
    const saved = JSON.parse(storage.getItem(storageKey(key)) ?? 'null') as {
      size?: ModalSize | null;
      maximized?: boolean;
    } | null;
    const size = saved?.size;
    const valid = !!size && Number.isFinite(size.width) && Number.isFinite(size.height);
    return { size: valid ? size : null, maximized: !!saved?.maximized };
  } catch {
    return { size: null, maximized: false };
  }
}

/**
 * Size while dragging the handle: the window is centred, it grows on both sides, hence twice
 * the movement; bounded by the minimum size and by the screen.
 */
export function resizedTo(
  start: { width: number; height: number },
  delta: { x: number; y: number },
  viewport: { width: number; height: number },
): ModalSize {
  const clamp = (value: number, min: number, max: number) =>
    Math.round(Math.min(max, Math.max(Math.min(min, max), value)));
  return {
    width: clamp(start.width + delta.x * 2, MIN_WIDTH, viewport.width - MARGIN),
    height: clamp(start.height + delta.y * 2, MIN_HEIGHT, viewport.height - MARGIN),
  };
}

/**
 * Size of a resizable window: handle (pointer drag), maximise, remembered size. While dragging,
 * the size is written directly on the element (no React render on every move) and saved on
 * release.
 *
 * React tip: the initial state is read only once (`useState(() => …)`), like a constructor; the
 * function is not called again on the next renders.
 */
export function useModalSize(
  key: string | undefined,
  ref: RefObject<HTMLDivElement | null>,
  open: boolean,
) {
  const [state, setState] = useState<ModalSizeState>(() => readModalSize(key));
  // Effective height (CSS variable `--modal-h`): for the contents that want to fill the window.
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    // The window is mounted in the same render as `open`: the ref is already set here.
    const el = ref.current;
    if (!key || !open || !el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHeight(Math.round(el.offsetHeight)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [key, ref, open, state.maximized]);

  const save = (next: ModalSizeState) => {
    setState(next);
    if (!key) return;
    try {
      localStore()?.setItem(storageKey(key), JSON.stringify(next));
    } catch {
      // Storage unavailable: the size holds for this session.
    }
  };

  const startResize = (e: ReactPointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, width: el.offsetWidth, height: el.offsetHeight };
    const sizeAt = (ev: PointerEvent) =>
      resizedTo(
        start,
        { x: ev.clientX - start.x, y: ev.clientY - start.y },
        { width: window.innerWidth, height: window.innerHeight },
      );
    const move = (ev: PointerEvent) => {
      const size = sizeAt(ev);
      el.style.width = `${size.width}px`;
      el.style.height = `${size.height}px`;
    };
    const up = (ev: PointerEvent) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      save({ size: sizeAt(ev), maximized: false });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  return {
    size: state.size,
    maximized: state.maximized,
    height,
    toggle: () => save({ ...state, maximized: !state.maximized }),
    reset: () => save({ size: null, maximized: false }),
    startResize,
  };
}
