import type { analysisErrors as reference } from '../en/analysisErrors';

export const analysisErrors: typeof reference = {
  invalidSarif: 'Fichier SARIF illisible : {subject}.',
  unexpectedOutput: 'Sortie inattendue de {subject}.',
  projectNotFound:
    'Projet inconnu du serveur, ou invisible pour ce jeton : {subject}. Vérifiez la clé du projet et le jeton.',
  taskTimeout: 'Le serveur n’a pas fini de traiter l’analyse {subject} dans le délai.',
};
