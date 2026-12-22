// Status bar item of a restricted workspace (ADR 0023): why nothing runs, and the way out.
import { ShieldAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { trustOf, useTrust } from '../../store/trust';
import { useWorkspace } from '../../store/workspace';

export function TrustStatus({ tabId }: { tabId: string }) {
  const t = useT();
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const status = useTrust((s) => trustOf(s.roots, workspace));
  if (!status || status === 'trusted') return null;
  return (
    <button
      type="button"
      className="status-item status-button warn"
      data-tip={t('trust.statusTip')}
      onClick={() => useTrust.getState().review()}
    >
      <ShieldAlert size={13} />
      {t('trust.status')}
    </button>
  );
}
