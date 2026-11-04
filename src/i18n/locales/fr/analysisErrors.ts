/**
 * Coded errors of the analyses of the Bestiaire kit (`bestiaire_analysis::ErrorCode`,
 * camelCase) that the connectors do not have, spread into `errors` (issue #52): the CodeQL and
 * SonarQube services of the built-in plugins. The other codes are the connectors' ones. Every
 * code is checked by `src/plugins/builtin.test.ts` (`ANALYSIS_ERROR_CODES`).
 */
export const analysisErrors = {
  invalidSarif: 'Fichier SARIF illisible : {subject}.',
  unexpectedOutput: 'Sortie inattendue de {subject}.',
  projectNotFound:
    'Projet inconnu du serveur, ou invisible pour ce jeton : {subject}. Vérifiez la clé du projet et le jeton.',
  taskTimeout: 'Le serveur n’a pas fini de traiter l’analyse {subject} dans le délai.',
};
