// From Gitsune ae9906a `src/components/dialogs/UpdateDialog.tsx`; differences: English
// comments, open state in the updates store, notes of the GitHub release shown by section like
// those of the help, size formatted with `Intl`, page opened through `backend.openUrl`.
import { motion } from 'motion/react';
import { CircleArrowUp, Download, ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useLocale, useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { parseNotes } from '../../lib/releaseNotes';
import { useUpdates } from '../../store/updates';
import { ReleaseSections } from '../help/ReleaseSections';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

const close = () => useUpdates.getState().set({ dialog: false });

/**
 * New version of Baku: notes, size, verification (digest, signature), then "Install and
 * restart" (download with progress, installer launched, Baku closes), "Later" or "Skip this
 * version".
 */
export default function UpdateDialog() {
  const t = useT();
  const locale = useLocale();
  const info = useUpdates((s) => s.info);
  const phase = useUpdates((s) => s.phase);
  const progress = useUpdates((s) => s.progress);
  const error = useUpdates((s) => s.error);
  const busy = phase === 'downloading' || phase === 'installing' || phase === 'restarting';

  if (!info) {
    return (
      <Modal open onClose={close} title={t('updates.title')}>
        <p className="muted">{t('updates.upToDate')}</p>
      </Modal>
    );
  }

  const date = info.date
    ? new Date(`${info.date}T12:00:00`).toLocaleDateString(locale, { dateStyle: 'long' })
    : null;
  const size = info.file
    ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(info.file.size / 1e6)
    : '';
  const sections = parseNotes(info.notes);
  const action = !info.file
    ? t('updates.openSite')
    : info.installs
      ? t('updates.installRestart')
      : t('updates.downloadOpen');

  return (
    <Modal
      open
      icon={<CircleArrowUp size={18} />}
      title={t('updates.available', { version: info.version })}
      onClose={busy ? () => undefined : close}
      width={620}
      className="update-dialog"
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => {
              useUpdates.getState().skip();
              close();
            }}
          >
            {t('updates.skip')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" disabled={busy} onClick={close}>
            {t('updates.later')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || phase === 'opened'}
            onClick={() => void useUpdates.getState().install()}
          >
            {busy ? (
              <Spinner size={13} />
            ) : info.file ? (
              <Download size={15} aria-hidden />
            ) : (
              <ExternalLink size={15} aria-hidden />
            )}
            {action}
          </button>
        </>
      }
    >
      <div className="update-meta">
        <span className="update-chip">{t('updates.from', { version: info.current })}</span>
        {info.prerelease && <span className="update-chip warn">{t('updates.prerelease')}</span>}
        {date && <span className="faint">{date}</span>}
        {info.file && (
          <span className="faint">
            {info.file.name} · {t('updates.size', { size })}
          </span>
        )}
        <span className="grow" />
        {info.file &&
          (info.signed ? (
            <span className="update-chip ok" data-tip={t('updates.signedHint')}>
              <ShieldCheck size={11} aria-hidden /> {t('updates.signed')}
            </span>
          ) : (
            <span className="update-chip" data-tip={t('updates.checksumHint')}>
              <ShieldAlert size={11} aria-hidden /> {t('updates.checksum')}
            </span>
          ))}
      </div>

      {phase !== 'idle' && (
        <motion.div
          className="update-progress"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
        >
          <div className="update-progress-text" role="status">
            {phase === 'downloading' &&
              t('updates.downloading', { percent: Math.round((progress ?? 0) * 100) })}
            {phase === 'installing' && t('updates.installing')}
            {phase === 'restarting' && t('updates.restarting')}
            {phase === 'opened' && t('updates.opened')}
          </div>
          <div className="update-bar">
            <motion.div
              className="update-bar-fill"
              animate={{
                width: `${Math.round((phase === 'downloading' ? (progress ?? 0) : 1) * 100)}%`,
              }}
              transition={{ ease: 'easeOut', duration: 0.2 }}
            />
          </div>
        </motion.div>
      )}
      {error && (
        <p className="update-error" role="alert">
          {describeError(error, t)}
        </p>
      )}

      <div className="update-notes" tabIndex={0}>
        {sections.length ? (
          <ReleaseSections sections={sections} />
        ) : info.notes.trim() ? (
          <p className="update-notes-text">{info.notes}</p>
        ) : (
          <p className="muted">{t('updates.noNotes')}</p>
        )}
      </div>
      <button
        type="button"
        className="btn ghost small update-site"
        onClick={() => void backend.openUrl(info.pageUrl)}
      >
        {t('updates.site')} <ExternalLink size={11} aria-hidden />
      </button>
    </Modal>
  );
}
