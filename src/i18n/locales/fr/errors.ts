/** Engine errors, by code (`baku_core::ErrorCode`, crates/baku-core/src/error.rs). */
export const errors = {
  unknown: 'Erreur inattendue ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Introuvable : {subject}.',
  'permission-denied': 'Accès refusé : {subject}.',
  'invalid-data': 'Contenu illisible : {subject}.',
  cancelled: 'Opération annulée ({subject}).',
  io: 'Lecture ou écriture impossible : {subject}.',
  internal: 'Erreur interne ({subject}).',
  'outside-workspace': 'Chemin hors de l’espace de travail : {subject}.',
  'too-large': 'Fichier trop volumineux pour l’éditeur : {subject}.',
  /** Same messages when the error has no subject. */
  bare: {
    'not-found': 'Fichier ou dossier introuvable.',
    'permission-denied': 'Accès refusé par le système.',
    'invalid-data': 'Contenu illisible (encodage ou format).',
    cancelled: 'Opération annulée.',
    io: 'Erreur de lecture ou d’écriture.',
    internal: 'Erreur interne.',
    'outside-workspace': 'Chemin hors de l’espace de travail.',
    'too-large': 'Fichier trop volumineux pour l’éditeur.',
  },
};
