// Collectors of the test projects (issue #77, ADR 0014): their names, and why a project has no
// coverage. The policy itself is the engine's (`testing::coverage`).
import type { CoverageCollector, TestProject } from '../types';

/** Product names, not translated. */
export const COLLECTOR_NAMES: Record<CoverageCollector, string> = {
  'coverlet-collector': 'coverlet.collector',
  'microsoft-code-coverage': 'Microsoft.CodeCoverage',
  'coverlet-mtp': 'coverlet.MTP',
  'mtp-code-coverage': 'Microsoft.Testing.Extensions.CodeCoverage',
  'coverlet-console': 'coverlet.console',
  'vitest-v8': '@vitest/coverage-v8',
  'vitest-istanbul': '@vitest/coverage-istanbul',
  'vitest-missing': '@vitest/coverage-v8',
  jest: 'Jest',
};

/**
 * Why a project cannot run with coverage (a key of `coverage.unavailable`), `null` when it can:
 * `vitestProvider` for Vitest without a provider (what to install), `runner` for Karma,
 * Playwright and Angular's builders.
 */
export function coverageBlocker(project: TestProject): 'vitestProvider' | 'runner' | null {
  if (!project.coverage) return 'runner';
  if (project.coverage === 'vitest-missing') return 'vitestProvider';
  return null;
}
