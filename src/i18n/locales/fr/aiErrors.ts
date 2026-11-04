/**
 * Coded errors of the AI layer of the Bestiaire kit (`bestiaire_ai::ErrorCode`, camelCase) that
 * the connectors do not have, spread into `errors` (issue #58; texts from Gitsune d1e8270). The
 * other codes (`invalidInput`, `io`, `internal`, `invalidUrl`, `blocked`, `timeout`, `network`)
 * are the common ones. Every code is checked against `AI_ERROR_CODES` (lib/ai/chat.test.ts).
 */
export const aiErrors = {
  aiDisabled: 'L’IA est désactivée sur ce poste (variable {subject}).',
  aiKeyMissing: 'Aucune clé d’API pour {subject} : ajoutez-la dans Réglages › IA.',
  aiKeyRejected: 'Clé d’API refusée par {subject} : vérifiez-la dans Réglages › IA.',
  aiKeystore: 'Le trousseau du système est indisponible : la clé n’a pu être lue ni enregistrée.',
  aiBusy: '{subject} est saturé ou la limite de requêtes est atteinte : réessayez dans un instant.',
  aiContextExceeded:
    'La demande dépasse la fenêtre de contexte de {subject} : retirez des puces de contexte, commencez une nouvelle conversation, ou augmentez-la dans le serveur local (LM Studio : Context Length ; Ollama : num_ctx).',
  aiModelMissing:
    'Modèle « {subject} » introuvable : téléchargez-le ou chargez-le, ou choisissez-en un autre dans Réglages › IA.',
  aiServerUnreachable:
    'Le serveur de modèles ne répond pas à « {subject} » : démarrez-le (LM Studio : Developer › Start Server ; Ollama : lancez l’application) ou corrigez l’adresse dans Réglages › IA.',
  aiRefused: 'Le modèle a refusé de répondre ({subject}).',
  aiProvider: '{subject} a répondu par une erreur.',
  copilotMissing: 'GitHub Copilot CLI est introuvable : installez-la (voir Réglages › IA).',
  copilotLogin:
    'GitHub Copilot CLI n’est pas connectée à votre compte : utilisez « Se connecter » dans Réglages › IA, ou lancez `copilot login` dans un terminal.',
  processFailed: '{subject} a échoué.',
  specReviewBase:
    'Branche de base introuvable ({subject}) : indiquez-la dans la revue (origin/main, main…).',
  specReviewNoChanges:
    'Aucune modification par rapport à {subject} : élargissez le périmètre (un dossier, toute la solution).',
  specReviewNoRequirements: 'Aucune exigence trouvée dans la spécification.',
};
