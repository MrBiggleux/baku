// Badges of a package in the explorer's Dependencies (issue #35): a newer version, a known
// vulnerability, a deprecation. The metadata of every package of the tab is asked once, in one
// batched request (store/nuget.ts `wantBadges`), when the first package row shows.
import { ArrowUpCircle, ShieldAlert, TriangleAlert } from 'lucide-react';
import { memo, useEffect } from 'react';
import { useT } from '../../i18n';
import {
  compareVersions,
  isPrerelease,
  requestedVersion,
  severityName,
  stateOf,
} from '../../lib/nuget/packages';
import '../../styles/nuget.css';
import { useNuget } from '../../store/nuget';

export const PackageBadge = memo(function PackageBadge({
  tabId,
  id,
  version,
}: {
  tabId: string;
  id: string;
  version?: string;
}) {
  const t = useT();
  // React tip: a narrow selector, this package's metadata only: other answers re-render nothing.
  const meta = useNuget((s) => s.tabs[tabId]?.metadata[id.toLowerCase()]);
  useEffect(() => {
    useNuget.getState().wantBadges(tabId);
  }, [tabId]);
  const installed = requestedVersion(version);
  if (!meta || !installed) return null;
  const latest = isPrerelease(installed) ? meta.latest : (meta.latestStable ?? meta.latest);
  const state = stateOf(meta, installed);
  const severity = Math.max(-1, ...(state?.vulnerabilities.map((v) => v.severity) ?? []));
  const outdated = !!latest && compareVersions(installed, latest) < 0;
  if (!outdated && severity < 0 && !state?.deprecation) return null;
  return (
    <span className="tree-badges nuget-tree-badges">
      {severity >= 0 && (
        <span
          className={`tree-badge nuget-vuln ${severityName(severity)}`}
          data-tip={t('nuget.badge.vulnerable', {
            severity: t(`nuget.severity.${severityName(severity)}`),
          })}
          aria-label={t('nuget.badge.vulnerable', {
            severity: t(`nuget.severity.${severityName(severity)}`),
          })}
        >
          <ShieldAlert size={11} aria-hidden />
        </span>
      )}
      {state?.deprecation && (
        <span
          className="tree-badge warn"
          data-tip={t('nuget.deprecated')}
          aria-label={t('nuget.deprecated')}
        >
          <TriangleAlert size={11} aria-hidden />
        </span>
      )}
      {outdated && (
        <span
          className="tree-badge nuget-outdated"
          data-tip={t('nuget.badge.outdated', { version: latest! })}
          aria-label={t('nuget.badge.outdated', { version: latest! })}
        >
          <ArrowUpCircle size={11} aria-hidden />
        </span>
      )}
    </span>
  );
});
