import type { Messages } from '../../index';

export const trust: Messages['trust'] = {
  title: 'Faites-vous confiance au code de ce dossier ?',
  attached: 'Dossiers attachés',
  intro:
    'La compilation, les tests, le débogage et l’assistance au code exécutent ce que contient le dossier : cibles de compilation, scripts, plugins. N’accordez votre confiance que si vous en connaissez la provenance.',
  restrictedMeans:
    'En mode restreint, vous pouvez tout lire, rechercher et modifier ; rien du dossier ne s’exécute.',
  parent: 'Faire aussi confiance aux autres projets de {path}',
  trust: 'Faire confiance',
  restrict: 'Mode restreint',
  current: {
    trusted: 'Ce dossier est approuvé : son code peut s’exécuter.',
    restricted: 'Ce dossier est en mode restreint.',
  },
  failed: 'La décision n’a pas été enregistrée',
  status: 'Mode restreint',
  statusTip:
    'Le code de ce dossier ne s’exécute pas : ni compilation, ni test, ni tâche, ni terminal, ni assistance complète au code.\nCliquez pour lui faire confiance.',
  command: 'Confiance accordée à ce dossier…',
  review: 'Confiance…',
  settings: {
    title: 'Dossiers approuvés',
    desc: 'Baku exécute le code de ces dossiers et de ce qu’ils contiennent. Un dossier retiré de la liste redonne lieu à une question.',
    none: 'Aucun dossier pour le moment : Baku pose la question à l’ouverture.',
    trusted: 'Approuvé',
    restricted: 'Restreint',
    forget: 'Oublier {path}',
  },
};
