/**
 * Coded errors of the AI layer of the Bestiaire kit (`bestiaire_ai::ErrorCode`, camelCase) that
 * the connectors do not have, spread into `errors` (issue #58; texts from Gitsune d1e8270). The
 * other codes (`invalidInput`, `io`, `internal`, `invalidUrl`, `blocked`, `timeout`, `network`)
 * are the common ones. Every code is checked against `AI_ERROR_CODES` (lib/ai/chat.test.ts).
 */
export const aiErrors = {
  aiDisabled: 'AI is turned off on this workstation ({subject} variable).',
  aiKeyMissing: 'No API key for {subject}: add it in Settings › AI.',
  aiKeyRejected: '{subject} rejected the API key: check it in Settings › AI.',
  aiKeystore: 'The system keychain is unavailable: the key could not be read or saved.',
  aiBusy: '{subject} is overloaded or the rate limit is reached: try again in a moment.',
  aiContextExceeded:
    'The request exceeds the context window of {subject}: remove context chips, start a new conversation, or raise it in the local server (LM Studio: Context Length; Ollama: num_ctx).',
  aiModelMissing:
    'Model “{subject}” was not found: download or load it, or choose another one in Settings › AI.',
  aiServerUnreachable:
    'The model server does not answer at “{subject}”: start it (LM Studio: Developer › Start Server; Ollama: open the app) or fix the address in Settings › AI.',
  aiRefused: 'The model declined to answer ({subject}).',
  aiProvider: '{subject} answered with an error.',
  copilotMissing: 'GitHub Copilot CLI was not found: install it (see Settings › AI).',
  copilotLogin:
    'GitHub Copilot CLI is not signed in: use “Sign in” in Settings › AI, or run `copilot login` in a terminal.',
  processFailed: '{subject} failed.',
  specReviewBase: 'Base branch not found ({subject}): type it in the review (origin/main, main…).',
  specReviewNoChanges:
    'No changes against {subject}: widen the scope (a folder, the whole solution).',
  specReviewNoRequirements: 'No requirement found in the specification.',
};
