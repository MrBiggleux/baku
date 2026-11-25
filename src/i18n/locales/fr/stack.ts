/** Stack trace analysis: a pasted trace made clickable, explained by the AI. */
export const stack = {
  group: 'Débogage',
  command: 'Analyser une pile d’appels…',
  title: 'Analyser une pile d’appels',
  input: 'Pile d’appels',
  placeholder:
    'Collez ici une exception et sa pile d’appels (journal de production, ticket, e-mail). Les chemins de la machine de génération et les cadres sans fichier sont retrouvés dans l’espace de travail.',
  frames: 'Cadres de la pile',
  paste: 'Coller le presse-papiers',
  resolving: 'Recherche dans l’espace de travail…',
  found: {
    one: '{count} cadre retrouvé dans l’espace de travail',
    other: '{count} cadres retrouvés dans l’espace de travail',
  },
  open: 'Ouvrir {path}',
  analyse: 'Analyser la pile',
  explain: 'Expliquer avec l’IA',
};
