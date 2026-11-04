// Outline panel (issue #70): symbols of the active document.
export const outline = {
  tree: 'Symboles de {name}',
  filter: 'Filtrer les symboles',
  filterPlaceholder: 'Filtrer…',
  sort: 'Ordre des symboles',
  sorts: {
    position: 'Par position',
    name: 'Par nom',
    kind: 'Par type',
  },
  follow: 'Suivre le curseur',
  expandAll: 'Tout déplier',
  collapseAll: 'Tout replier',
  count: { one: '{count} symbole', other: '{count} symboles' },
  sources: {
    lsp: 'serveur de langage',
    markdown: 'titres',
    json: 'structure JSON',
    xml: 'structure XML',
  },
  truncated: 'Fichier très volumineux : seule une partie de sa structure est montrée.',
  noDocument: 'Aucun document ouvert',
  noDocumentHint:
    'La structure montre les symboles du document actif : classes et membres (C#, TypeScript, Angular), titres Markdown, clés JSON et éléments XML.',
  waiting: 'Pas encore de symboles pour {name}',
  waitingHint:
    'Les symboles viennent du serveur de langage (au démarrage, dès qu’il a lu le projet), des titres d’un document Markdown ou de la structure d’un fichier JSON ou XML.',
  empty: 'Aucun symbole dans {name}',
  noMatch: 'Aucun symbole ne correspond à « {filter} »',
};
