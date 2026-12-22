// Settings › General, "Trusted folders" (ADR 0023): the decisions of the user, each one can be
// forgotten (the question comes back when the folder is opened, or at once if it is).
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { TrustedFolder } from '../../lib/types';
import { useTrust } from '../../store/trust';

export function TrustSettings() {
  const t = useT();
  const [folders, setFolders] = useState<TrustedFolder[]>([]);
  // The trust of the open roots changes with every decision: the list is read again then.
  const roots = useTrust((s) => s.roots);
  useEffect(() => {
    let alive = true;
    void backend.listTrust().then(
      (list) => alive && setFolders(list),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [roots]);

  return (
    <>
      <h3>{t('trust.settings.title')}</h3>
      <p className="trust-desc">{t('trust.settings.desc')}</p>
      {folders.length === 0 && <p className="trust-desc faint">{t('trust.settings.none')}</p>}
      <ul className="trust-list">
        {folders.map(({ path, decision }) => (
          <li key={path}>
            {decision === 'trusted' ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
            <span className="trust-folder">{path}</span>
            <span className="faint">{t(`trust.settings.${decision}`)}</span>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('trust.settings.forget', { path })}
              data-tip={t('trust.settings.forget', { path })}
              onClick={() => void useTrust.getState().forget(path)}
            >
              <X size={14} />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
