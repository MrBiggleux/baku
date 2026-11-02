// From Loginu d1cbe0a `src/components/TooltipLayer.tsx`; differences: English comments, Escape
// hides the tooltip (WCAG 1.4.13, dismissible without moving the pointer or the focus), kept in
// the window horizontally.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const DELAY_MS = 450;
const MARGIN = 8;

interface Tip {
  text: string;
  x: number;
  y: number;
  /** Above the element (not enough room below). */
  above: boolean;
}

/**
 * Tooltips of the application: any element with `data-tip` shows its text on hover (or keyboard
 * focus), after a short delay. Native tooltips (`title`) are not shown reliably in every
 * WebView; these also follow the theme. A `\n` in the text starts a new line. Escape hides the
 * tooltip.
 *
 * React tip: one single listener on the document (event delegation) instead of a component per
 * element; the rendering goes through a portal, out of the scrolling containers that would cut
 * it.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Kept in the window: a tooltip of an element near the right edge is moved to the left,
  // measured before painting (no visible jump).
  useLayoutEffect(() => {
    const el = box.current;
    if (!tip || !el) return;
    const overflow = el.getBoundingClientRect().right - (window.innerWidth - MARGIN);
    if (overflow > 0) el.style.left = `${Math.max(MARGIN, tip.x - overflow)}px`;
  }, [tip]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let target: HTMLElement | null = null;

    const show = (element: HTMLElement) => {
      const text = element.dataset.tip;
      if (!text || !element.isConnected) return;
      const rect = element.getBoundingClientRect();
      const above = rect.bottom + 80 > window.innerHeight;
      setTip({
        text,
        x: Math.min(Math.max(rect.left, MARGIN), window.innerWidth - MARGIN),
        y: above ? rect.top - MARGIN : rect.bottom + MARGIN,
        above,
      });
    };
    const enter = (element: HTMLElement | null) => {
      if (element === target) return;
      clearTimeout(timer);
      target = element;
      setTip(null);
      if (element) timer = setTimeout(() => show(element), DELAY_MS);
    };
    const find = (e: Event) =>
      e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null;
    const over = (e: MouseEvent) => enter(find(e));
    const focus = (e: FocusEvent) => enter(find(e));
    const hide = () => enter(null);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      clearTimeout(timer);
      setTip(null);
    };

    document.addEventListener('mouseover', over);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('mousedown', hide);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mouseover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('mousedown', hide);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);

  if (!tip) return null;
  return createPortal(
    <div
      ref={box}
      className={`tooltip${tip.above ? ' above' : ''}`}
      role="tooltip"
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.text}
    </div>,
    document.body,
  );
}
