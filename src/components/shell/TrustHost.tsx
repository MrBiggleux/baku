// "Do you trust the code of this folder?" (ADR 0023): asked for the active tab when one of its
// folders was never decided about, or shown again from the status bar and the palette.
import { ShieldQuestion } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { rootsToTrust, trustableParent, trustOf, useTrust } from '../../store/trust';
import { useActiveTab } from '../../store/workspace';
import { Modal } from '../Modal';

export function TrustHost() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace;
  // React tip: the selector returns a string, so the dialog renders again only when the trust of
  // this workspace changes, not at every answer of the engine about another one.
  const status = useTrust((s) => trustOf(s.roots, workspace));
  const reviewing = useTrust((s) => s.reviewing === tab.id);
  const later = useTrust((s) => s.later.includes(tab.id));
  const roots = useTrust((s) => s.roots);
  // Tab whose box is ticked: another tab starts with its box unticked, without an effect.
  const [parentOf, setParentOf] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = !!workspace && (reviewing || (status === 'unknown' && !later));
  const all = workspace ? rootsToTrust(workspace).map((r) => r.root) : [];
  const attached = all.slice(1).filter((root) => reviewing || roots[root] === 'unknown');
  const parent = workspace ? trustableParent(workspace.root) : null;
  const withParent = parentOf === tab.id;

  const decide = (decision: 'trusted' | 'restricted') => {
    setBusy(true);
    void useTrust
      .getState()
      .decide(tab.id, decision, withParent)
      .finally(() => {
        setBusy(false);
        setParentOf(null);
      });
  };

  return (
    <Modal
      open={open}
      onClose={() => useTrust.getState().dismiss(tab.id)}
      title={t('trust.title')}
      icon={<ShieldQuestion size={18} />}
      className="trust-dialog"
      width={520}
      footer={
        <>
          {/* The safe choice has the focus: Enter typed for something else runs nothing. */}
          <button
            type="button"
            className="btn"
            data-autofocus
            disabled={busy}
            onClick={() => decide('restricted')}
          >
            {t('trust.restrict')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => decide('trusted')}
          >
            {t('trust.trust')}
          </button>
        </>
      }
    >
      <p className="trust-path">{workspace?.root}</p>
      {attached.length > 0 && (
        <>
          <p className="trust-label">{t('trust.attached')}</p>
          {attached.map((root) => (
            <p key={root} className="trust-path">
              {root}
            </p>
          ))}
        </>
      )}
      {reviewing && (status === 'trusted' || status === 'restricted') && (
        <p className="trust-current">{t(`trust.current.${status}`)}</p>
      )}
      <p>{t('trust.intro')}</p>
      <p>{t('trust.restrictedMeans')}</p>
      {parent && (
        <label className="confirm-option">
          <input
            type="checkbox"
            checked={withParent}
            onChange={(e) => setParentOf(e.target.checked ? tab.id : null)}
          />
          {t('trust.parent', { path: parent })}
        </label>
      )}
    </Modal>
  );
}
