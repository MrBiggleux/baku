/**
 * Coded errors of the analyses of the Bestiaire kit (`bestiaire_analysis::ErrorCode`,
 * camelCase) that the connectors do not have, spread into `errors` (issue #52): the CodeQL and
 * SonarQube services of the built-in plugins. The other codes are the connectors' ones. Every
 * code is checked by `src/plugins/builtin.test.ts` (`ANALYSIS_ERROR_CODES`).
 */
export const analysisErrors = {
  invalidSarif: 'Unreadable SARIF file: {subject}.',
  unexpectedOutput: 'Unexpected output of {subject}.',
  projectNotFound:
    'Project unknown to the server, or not visible to this token: {subject}. Check the project key and the token.',
  taskTimeout: 'The server did not finish processing the analysis {subject} in time.',
};
