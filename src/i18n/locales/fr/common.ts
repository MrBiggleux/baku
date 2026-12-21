import type { Messages } from '../../index';

export const common: Messages['common'] = {
  tagline: 'IDE libre, rapide et local pour .NET et le Web',
  version: 'Version {version}',
  loading: 'Chargement…',
  cancel: 'Annuler',
  close: 'Fermer',
  confirm: 'Confirmer',
  save: 'Enregistrer',
  reset: 'Réinitialiser',
  yes: 'Oui',
  no: 'Non',
  files: { one: '{count} fichier', other: '{count} fichiers' },
  language: 'Langue',
  themes: {
    'baku-dark': 'Baku sombre',
    'solarized-dark': 'Solarized sombre',
    'github-dark': 'GitHub sombre',
    'vs-dark': 'Visual Studio sombre',
    'high-contrast-dark': 'Contraste élevé sombre',
    'baku-light': 'Baku clair',
    'intellij-light': 'IntelliJ clair',
    'github-light': 'GitHub clair',
    'solarized-light': 'Solarized clair',
    'vs-light': 'Visual Studio clair',
    'high-contrast-light': 'Contraste élevé clair',
  },
};
