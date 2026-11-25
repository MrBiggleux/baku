// What the editor says about a package version: the latest version (stable, and a newer
// prerelease), the update to propose, and whether the version written is vulnerable or
// deprecated. NuGet from the host's metadata (versions newest first), npm from the registry's
// (a range resolved to its highest matching version, the update written with the same `^` / `~`).
// Pure, tested.
import type { NugetPackageMetadata } from '../nuget/types';
import { compareVersions, isRegistryRange, rangeFor, rangeVersion } from '../npm/packages';
import { satisfies } from '../npm/semver';
import type { NpmAdvisory, NpmVersions } from '../types';

export interface VersionAdvice {
  /** The version the reference resolves to (an npm range's highest match; NuGet: as written). */
  resolved: string | null;
  latestStable?: string;
  /** A prerelease newer than the latest stable. */
  latestPrerelease?: string;
  /** What to write instead (the version, or an npm range); absent when up to date. */
  update?: string;
  /** Vulnerabilities of the resolved version: highest severity first. */
  vulnerabilities: {
    severity: 'low' | 'moderate' | 'high' | 'critical';
    title?: string;
    url?: string;
  }[];
  /** Why the resolved version is deprecated, when it is. */
  deprecated?: string;
  /** Another package to use instead (NuGet). */
  alternate?: string;
  /** The version written does not exist (a typo, an unpublished version). */
  unknown: boolean;
}

const SEVERITIES = ['low', 'moderate', 'high', 'critical'] as const;
const isPrerelease = (v: string) => v.includes('-');

/** NuGet: from the metadata of the package (its `states` include the version written). */
export function nugetAdvice(meta: NugetPackageMetadata, version: string | null): VersionAdvice {
  const versions = meta.versions;
  const latestStable = meta.latestStable ?? versions.find((v) => !isPrerelease(v));
  const latest = meta.latest ?? versions[0];
  const advice: VersionAdvice = {
    resolved: version,
    ...(latestStable ? { latestStable } : {}),
    ...(latest &&
    latest !== latestStable &&
    (!latestStable || versions.indexOf(latest) < versions.indexOf(latestStable))
      ? { latestPrerelease: latest }
      : {}),
    vulnerabilities: [],
    unknown: false,
  };
  // A property (`$(SerilogVersion)`), a range or a floating version: nothing to say about it.
  if (!version || /[$[(*]/.test(version)) return { ...advice, resolved: null };
  const at = versions.findIndex((v) => v.toLowerCase() === version.toLowerCase());
  advice.unknown = at < 0 && versions.length > 0;
  // A prerelease written is compared with every version, a stable one with the stable ones.
  const target = isPrerelease(version) ? latest : latestStable;
  if (target && at >= 0 && versions.indexOf(target) < at) advice.update = target;
  const state = meta.states.find((s) => s.version.toLowerCase() === version.toLowerCase());
  if (state) {
    advice.vulnerabilities = [...state.vulnerabilities]
      .sort((a, b) => b.severity - a.severity)
      .map((v) => ({
        severity: SEVERITIES[Math.min(3, Math.max(0, v.severity))],
        ...(v.advisoryUrl ? { url: v.advisoryUrl } : {}),
      }));
    if (state.deprecation) {
      advice.deprecated = state.deprecation.message || state.deprecation.reasons.join(', ');
      if (state.deprecation.alternateId) advice.alternate = state.deprecation.alternateId;
    }
  }
  return advice;
}

/** npm: from the registry's versions and the advisories of the resolved version. */
export function npmAdvice(
  meta: NpmVersions,
  range: string,
  advisories: readonly NpmAdvisory[] = [],
): VersionAdvice {
  const stable = meta.versions.filter((v) => !isPrerelease(v));
  const latestStable = meta.distTags.latest ?? [...stable].sort(compareVersions).pop();
  const advice: VersionAdvice = {
    resolved: null,
    ...(latestStable ? { latestStable } : {}),
    vulnerabilities: [],
    unknown: false,
  };
  const next = meta.distTags.next;
  if (next && latestStable && compareVersions(next, latestStable) > 0)
    advice.latestPrerelease = next;
  if (!isRegistryRange(range)) return advice;
  // As npm: a prerelease matches only a range that names one (`^8.0.0-rc.1`).
  const withPrereleases = range.includes('-');
  const matching = meta.versions
    .filter((v) => (withPrereleases || !isPrerelease(v)) && satisfies(v, range))
    .sort(compareVersions);
  advice.resolved = matching.pop() ?? null;
  advice.unknown = !advice.resolved && meta.versions.length > 0;
  // A range no version matches: the latest only if it is above what the range names (not a
  // step back from a version not published yet).
  const floor = advice.resolved ?? rangeVersion(range);
  if (
    latestStable &&
    !satisfies(latestStable, range) &&
    (!floor || compareVersions(latestStable, floor) > 0)
  )
    advice.update = rangeFor(latestStable, range);
  if (advice.resolved) {
    if (meta.deprecated[advice.resolved]) advice.deprecated = meta.deprecated[advice.resolved];
    advice.vulnerabilities = advisories
      .filter((a) => satisfies(advice.resolved!, a.vulnerableVersions))
      .sort((a, b) => SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity))
      .map((a) => ({ severity: a.severity, title: a.title, ...(a.url ? { url: a.url } : {}) }));
  }
  return advice;
}
