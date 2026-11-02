// From Gitsune ae9906a `src/components/UpdateBadge.tsx`; differences: English comments, placed
// in the title bar next to the settings button, `data-tip` tooltip, and it also starts the
// automatic checks and hosts the (lazy) update window, so that the feature only touches the
// title bar.
import { AnimatePresence, motion } from 'motion/react';
import { CircleArrowUp } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { useT } from '../../i18n';
import { startUpdateChecks, useUpdates, useUpdateToShow } from '../../store/updates';

// Rarely opened: loaded on first use (React tip: `lazy` + `Suspense`).
const UpdateDialog = lazy(() => import('./UpdateDialog'));

/**
 * Title bar badge when a newer version is published: a click opens its notes and the
 * installation. During the download, it shows the progress.
 */
export function UpdateBadge() {
  const t = useT();
  const info = useUpdateToShow();
  const phase = useUpdates((s) => s.phase);
  const progress = useUpdates((s) => s.progress);
  const dialog = useUpdates((s) => s.dialog);

  // Automatic checks: shortly after launch, then every 6 hours (once per session).
  useEffect(() => {
    startUpdateChecks();
  }, []);

  const label = info ? t('updates.available', { version: info.version }) : '';
  return (
    <>
      <AnimatePresence>
        {info && (
          <motion.button
            type="button"
            className="update-badge"
            aria-label={label}
            data-tip={label}
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            onClick={() => useUpdates.getState().set({ dialog: true })}
          >
            <CircleArrowUp size={14} aria-hidden />
            <span>
              {phase === 'downloading'
                ? `${Math.round((progress ?? 0) * 100)} %`
                : t('updates.badge', { version: info.version })}
            </span>
          </motion.button>
        )}
      </AnimatePresence>
      {dialog && (
        <Suspense fallback={null}>
          <UpdateDialog />
        </Suspense>
      )}
    </>
  );
}
