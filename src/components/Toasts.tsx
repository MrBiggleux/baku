// From Gitsune ae9906a `src/components/Toasts.tsx`; differences: English comments, narrow
// selector, errors announced assertively, named live region.
import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useT } from '../i18n';
import { useToasts } from '../store/toasts';
import { Spinner } from './ui';

const ICONS = {
  info: <Info size={16} />,
  success: <CircleCheck size={16} />,
  error: <CircleAlert size={16} />,
  progress: <Spinner size={14} />,
};

/** Toasts stacked at the bottom right (progress of long operations included); mounted once in App. */
export function Toasts() {
  const t = useT();
  // React tip: a narrow selector (one field) and the action read from `getState()`: the
  // component only re-renders when the list changes.
  const toasts = useToasts((s) => s.toasts);
  const { dismiss } = useToasts.getState();
  return (
    <section className="toasts" aria-label={t('ui.toasts.region')}>
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            className={`toast ${toast.kind}`}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          >
            <span className="toast-icon" aria-hidden>
              {ICONS[toast.kind]}
            </span>
            <div className="toast-text">
              <div className="toast-title">{toast.title}</div>
              {toast.detail && <div className="toast-detail">{toast.detail}</div>}
              {toast.action && (
                <button
                  type="button"
                  className="btn small toast-action"
                  onClick={() => {
                    dismiss(toast.id);
                    toast.action?.run();
                  }}
                >
                  {toast.action.label}
                </button>
              )}
              {toast.kind === 'progress' && (
                <div
                  className="toast-bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    toast.progress == null ? undefined : Math.round(toast.progress * 100)
                  }
                >
                  <div
                    className={toast.progress == null ? 'indeterminate' : ''}
                    style={
                      toast.progress == null ? undefined : { width: `${toast.progress * 100}%` }
                    }
                  />
                </div>
              )}
            </div>
            {toast.kind !== 'progress' && (
              <button
                type="button"
                className="icon-btn small"
                onClick={() => dismiss(toast.id)}
                aria-label={t('ui.close')}
              >
                <X size={14} />
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </section>
  );
}
