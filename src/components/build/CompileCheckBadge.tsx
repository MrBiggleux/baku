// Status bar badge of the compile check (issue #37): outside Windows, a solution with .NET
// Framework projects is built with the .NET SDK alone, into Baku's cache. The badge says so
// before the first build; a click opens its help topic (F1).
import { ScanSearch } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import type { Workspace } from '../../lib/types';
import { useCompileCheck } from '../../store/compileCheck';
import { useHelp } from '../../store/help';
import { useSettings } from '../../store/settings';
import { Switch } from '../ui';

export function CompileCheckBadge({ tabId, workspace }: { tabId: string; workspace: Workspace }) {
  const t = useT();
  const enabled = useSettings((s) => s.netfxCompileCheck);
  // React tip: a narrow selector, the check of this tab only.
  const check = useCompileCheck((s) => s.tabs[tabId]);
  // Asked again when the workspace or the setting changes (the engine reads project files only).
  useEffect(() => {
    void useCompileCheck.getState().load(tabId, workspace.path);
  }, [tabId, workspace.path, enabled]);
  if (!check) return null;
  const checked = check.projects.filter((p) => p.netfx && !p.skipped).length;
  const skipped = check.projects.filter((p) => p.skipped).length;
  const tip = [
    t('netfx.badgeTip', { count: checked }),
    ...(skipped ? [t('netfx.skipped', { count: skipped })] : []),
    t('netfx.help'),
  ].join('\n');
  return (
    <button
      type="button"
      className="status-item compile-check"
      data-tip={tip}
      aria-label={`${t('netfx.badge')}. ${tip}`}
      onClick={() => useHelp.getState().show('netfx')}
    >
      <ScanSearch size={13} aria-hidden />
      {t('netfx.badge')}
    </button>
  );
}

/** Setting of the compile check (Settings, General). */
export function CompileCheckSetting() {
  const t = useT();
  const on = useSettings((s) => s.netfxCompileCheck);
  return (
    <Switch
      label={t('netfx.setting')}
      on={on}
      onChange={(value) => useSettings.getState().set({ netfxCompileCheck: value })}
    />
  );
}
