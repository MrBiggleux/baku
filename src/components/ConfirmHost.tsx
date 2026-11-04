// From Inkoi d5ddf2a `src/bestiaire/ConfirmHost.tsx`; differences: English comments, default
// cancel label translated (`ui.cancel`), message in Baku's `modal-body`.
import { useT } from '../i18n';
import { answer, useConfirmations } from '../lib/confirm';
import { Modal } from './Modal';

/** Window of the confirmations asked by `askConfirm` (lib/confirm.ts); mounted once in App. */
export function ConfirmHost() {
  const t = useT();
  // React tip: two narrow selectors; `shown` keeps the texts during the closing animation.
  const open = useConfirmations((s) => s.pending !== null);
  const pending = useConfirmations((s) => s.shown);
  const checked = useConfirmations((s) => s.checked);
  const cancel = pending?.cancelLabel ?? t('ui.cancel');
  return (
    <Modal
      open={open}
      onClose={() => answer(false)}
      title={pending?.title ?? ''}
      className="confirm"
      width={440}
      footer={
        <>
          <button type="button" className="btn" onClick={() => answer(false)}>
            {cancel}
          </button>
          <button
            type="button"
            className={`btn ${pending?.danger ? 'danger' : 'primary'}`}
            data-autofocus
            onClick={() => answer(true)}
          >
            {pending?.confirmLabel}
          </button>
        </>
      }
    >
      {pending?.message && <p className="confirm-message">{pending.message}</p>}
      {pending?.option && (
        <label className="confirm-option">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => useConfirmations.setState({ checked: e.target.checked })}
          />
          {pending.option}
        </label>
      )}
    </Modal>
  );
}
