// From Inkoi d5ddf2a `src/bestiaire/Modal.tsx` (initial focus, focus trap, focus returned on
// close, stacked windows) merged with Loginu d1cbe0a `src/components/Modal.tsx` and Gitsune
// ae9906a `Modal` (`src/components/ui.tsx`: icon, `modal-body`, maximise / resize with the
// remembered size); differences: English comments, labels translated with `useT` (`ui` zone),
// title linked to the dialog (`aria-labelledby`), Gitsune class names.
import { Maximize2, Minimize2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { useModalSize } from '../hooks/useModalSize';
import { useT } from '../i18n';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  icon?: ReactNode;
  className?: string;
  /** Buttons of the footer. */
  footer?: ReactNode;
  /** Initial width in pixels. */
  width?: number;
  /**
   * Resizable window (handle at the bottom right) that can be maximised (button, or
   * double-click on the title); its size is remembered under this key.
   */
  resizable?: string;
  /** Accessible name when there is no visible title. */
  'aria-label'?: string;
  children: ReactNode;
}

/** Open windows, the last one on top: only it reacts to Escape and keeps the focus. */
const openModals: object[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), ' +
  '[tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const focusables = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);

/**
 * Centred modal window, closed by Escape, the ✕ button or a click on the backdrop.
 *
 * - **Initial focus**: the element marked `data-autofocus` (or `autoFocus`), otherwise the first
 *   reachable element, otherwise the window itself.
 * - **Focus trap**: Tab and Shift+Tab loop inside the window on top.
 * - **Escape**: ignored while an open list, popover or menu handles it itself (`Select`,
 *   `ContextMenu`, `[data-own-escape]`); a stacked window (confirmation) closes before the one
 *   below.
 * - On close, the focus returns to the element that had it before the window opened.
 * - **`resizable`**: handle at the bottom right (double-click: default size), button and
 *   double-click on the title to maximise; size kept by `useModalSize`. The effective height is
 *   published in `--modal-h` for the contents that fill the window.
 *
 * React tip: the window stays mounted during its exit animation (`AnimatePresence`); the effects
 * therefore depend on `open`, not on the mounting of the component.
 */
export function Modal({
  open,
  onClose,
  title,
  icon,
  className = '',
  footer,
  width = 520,
  resizable,
  'aria-label': ariaLabel,
  children,
}: ModalProps) {
  const t = useT();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const sizing = useModalSize(resizable, box, open);
  // React tip: a ref keeps the latest value without restarting the effect (the listener never
  // calls an outdated `onClose`).
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const token = {};
    openModals.push(token);
    const before = document.activeElement as HTMLElement | null;
    const node = box.current;
    const isTop = () => openModals.at(-1) === token;

    // Initial focus, once the window is in the document.
    const frame = requestAnimationFrame(() => {
      const root = box.current;
      if (!root || root.contains(document.activeElement)) return;
      const wanted = root.querySelector<HTMLElement>('[data-autofocus], [autofocus]');
      (wanted ?? focusables(root)[0] ?? root).focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (!isTop()) return;
      const root = box.current;
      if (e.key === 'Escape') {
        // An open list, popover or context menu closes alone first.
        if (document.querySelector('.menu, .popover')) return;
        if ((e.target as Element | null)?.closest?.('[data-own-escape]')) return;
        e.stopPropagation();
        close.current();
      } else if (e.key === 'Tab' && root) {
        const items = focusables(root);
        if (items.length === 0) {
          e.preventDefault();
          root.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const inside = root.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      openModals.splice(openModals.indexOf(token), 1);
      // Gives the focus back, unless it already went elsewhere (another window opened since).
      const active = document.activeElement;
      const lost = !active || active === document.body || !!node?.contains(active);
      if (before?.isConnected && lost) before.focus();
    };
  }, [open]);

  const sizeLabel = t(sizing.maximized ? 'ui.restoreSize' : 'ui.maximize');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={box}
            className={`modal ${className}${sizing.maximized ? ' maximized' : ''}${sizing.size ? ' sized' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title !== undefined ? titleId : undefined}
            aria-label={title === undefined ? ariaLabel : undefined}
            tabIndex={-1}
            style={
              {
                width: sizing.maximized ? undefined : (sizing.size?.width ?? width),
                height: sizing.maximized ? undefined : sizing.size?.height,
                '--modal-h': sizing.height ? `${sizing.height}px` : undefined,
              } as CSSProperties
            }
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            {title !== undefined && (
              <header
                className="modal-header"
                onDoubleClick={(e) =>
                  resizable && !(e.target as Element).closest('button') && sizing.toggle()
                }
              >
                {icon && <span className="modal-icon">{icon}</span>}
                <h2 id={titleId}>{title}</h2>
                {resizable && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={sizing.toggle}
                    aria-label={sizeLabel}
                    data-tip={sizeLabel}
                  >
                    {sizing.maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={onClose}
                  aria-label={t('ui.close')}
                >
                  <X size={16} />
                </button>
              </header>
            )}
            <div className="modal-body">{children}</div>
            {footer && <footer className="modal-footer">{footer}</footer>}
            {resizable && !sizing.maximized && (
              <span
                className="modal-resize"
                aria-hidden
                onPointerDown={sizing.startResize}
                onDoubleClick={sizing.reset}
                title={t('ui.resizeHint')}
              />
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
