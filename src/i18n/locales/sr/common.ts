import type { Messages } from '../../index';

export const common: Messages['common'] = {
  tagline: 'Slobodan, brz i lokalni IDE za .NET i veb',
  version: 'Verzija {version}',
  loading: 'Učitavanje…',
  cancel: 'Otkaži',
  close: 'Zatvori',
  confirm: 'Potvrdi',
  save: 'Sačuvaj',
  reset: 'Vrati podrazumevano',
  yes: 'Da',
  no: 'Ne',
  files: { one: '{count} fajl', few: '{count} fajla', other: '{count} fajlova' },
  language: 'Jezik',
  themes: {
    'baku-dark': 'Baku tamna',
    'solarized-dark': 'Solarized tamna',
    'github-dark': 'GitHub tamna',
    'vs-dark': 'Visual Studio tamna',
    'high-contrast-dark': 'Visok kontrast, tamna',
    'baku-light': 'Baku svetla',
    'intellij-light': 'IntelliJ svetla',
    'github-light': 'GitHub svetla',
    'solarized-light': 'Solarized svetla',
    'vs-light': 'Visual Studio svetla',
    'high-contrast-light': 'Visok kontrast, svetla',
  },
};
