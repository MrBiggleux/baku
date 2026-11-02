/** Engine errors, by code (`baku_core::ErrorCode`, crates/baku-core/src/error.rs). */
export const errors = {
  unknown: 'Erreur inattendue ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Introuvable : {subject}.',
  'permission-denied': 'Accès refusé : {subject}.',
  'invalid-data': 'Contenu illisible : {subject}.',
  cancelled: 'Opération annulée ({subject}).',
  'invalid-pattern': 'Motif de recherche invalide : {subject}.',
  io: 'Lecture ou écriture impossible : {subject}.',
  internal: 'Erreur interne ({subject}).',
  /** Same messages when the error has no subject. */
  bare: {
    'not-found': 'Fichier ou dossier introuvable.',
    'permission-denied': 'Accès refusé par le système.',
    'invalid-data': 'Contenu illisible (encodage ou format).',
    cancelled: 'Opération annulée.',
    'invalid-pattern': 'Motif de recherche invalide.',
    io: 'Erreur de lecture ou d’écriture.',
    internal: 'Erreur interne.',
  },
};
