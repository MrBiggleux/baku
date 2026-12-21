/**
 * Coded errors of the coverage readers of the Bestiaire kit (`bestiaire_coverage::ErrorCode`,
 * camelCase), spread into `errors` (issue #77); `io` is Baku's own. Every code is checked by
 * `src/lib/coverage/coverage.test.ts` (`COVERAGE_ERROR_CODES`).
 */
export const coverageErrors = {
  invalidReport: 'Unreadable coverage report: {subject}.',
  unknownFormat:
    'Unknown coverage report format: {subject} (Cobertura, OpenCover, LCOV or Istanbul expected).',
};
