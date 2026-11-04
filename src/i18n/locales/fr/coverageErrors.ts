/**
 * Coded errors of the coverage readers of the Bestiaire kit (`bestiaire_coverage::ErrorCode`,
 * camelCase), spread into `errors` (issue #77); `io` is Baku's own. Every code is checked by
 * `src/lib/coverage/coverage.test.ts` (`COVERAGE_ERROR_CODES`).
 */
export const coverageErrors = {
  invalidReport: 'Rapport de couverture illisible : {subject}.',
  unknownFormat:
    'Format de rapport de couverture inconnu : {subject} (Cobertura, OpenCover, LCOV ou Istanbul attendu).',
};
