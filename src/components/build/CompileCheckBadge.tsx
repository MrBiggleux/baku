// Status bar badge of the .NET Framework projects (issues #37, #69): built by the compile check
// (the .NET SDK alone, into Baku's cache) or by Visual Studio's MSBuild (Windows), or Visual
// Studio's MSBuild chosen but not found. The badge says so before the first build; a click
// opens its help topic (F1).
import { Hammer, ScanSearch, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useT } from '../../i18n';
import type { NetfxBuild, Workspace } from '../../lib/types';
import { useCompileCheck } from '../../store/compileCheck';
import { useHelp } from '../../store/help';
import { NETFX_BUILDS, useSettings } from '../../store/settings';
import { Select } from '../Select';

export function CompileCheckBadge({ tabId, workspace }: { tabId: string; workspace: Workspace }) {
  const t = useT();
  const setting = useSettings((s) => s.netfxBuild);
  // React tip: a narrow selector, the check of this tab only.
  const check = useCompileCheck((s) => s.tabs[tabId]);
  // Asked again when the workspace or the setting changes (the engine reads project files only).
  useEffect(() => {
    void useCompileCheck.getState().load(tabId, workspace.path);
  }, [tabId, workspace.path, setting]);
  if (!check) return null;
  const built = check.projects.filter((p) => p.netfx && !p.skipped).length;
  const skipped = check.projects.filter((p) => p.skipped).length;
  const visualStudio = check.builder === 'visual-studio';
  const missing = visualStudio && !check.msbuild;
  const [Icon, label, what, tone] = missing
    ? [TriangleAlert, t('netfx.badgeVsMissing'), t('netfx.badgeVsMissingTip'), 'warn']
    : visualStudio
      ? [
          Hammer,
          t('netfx.badgeVs'),
          t('netfx.badgeVsTip', { count: built, path: check.msbuild ?? '' }),
          'ok',
        ]
      : [ScanSearch, t('netfx.badge'), t('netfx.badgeTip', { count: built }), 'compile-check'];
  const tip = [
    what,
    // Projects skipped by the compile check only (Visual Studio builds them).
    ...(skipped && !visualStudio ? [t('netfx.skipped', { count: skipped })] : []),
    t('netfx.help'),
  ].join('\n');
  return (
    <button
      type="button"
      className={`status-item ${tone}`}
      data-tip={tip}
      aria-label={`${label}. ${tip}`}
      onClick={() => useHelp.getState().show('netfx')}
    >
      <Icon size={13} aria-hidden />
      {label}
    </button>
  );
}

/** Setting "MSBuild for .NET Framework" (Settings, General). */
export function CompileCheckSetting() {
  const t = useT();
  const value = useSettings((s) => s.netfxBuild);
  const options = useMemo(
    () => NETFX_BUILDS.map((build) => ({ value: build, label: t(`netfx.builds.${build}`) })),
    [t],
  );
  return (
    <Select<NetfxBuild>
      className="settings-select"
      aria-label={t('netfx.setting')}
      value={value}
      onChange={(build) => useSettings.getState().set({ netfxBuild: build })}
      options={options}
    />
  );
}
