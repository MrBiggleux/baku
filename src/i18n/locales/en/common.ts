import type { Messages } from '../../index';

export const common: Messages['common'] = {
  tagline: 'Free, fast, local-first IDE for .NET and the web',
  version: 'Version {version}',
  loading: 'Loading…',
  cancel: 'Cancel',
  close: 'Close',
  confirm: 'Confirm',
  save: 'Save',
  reset: 'Reset',
  yes: 'Yes',
  no: 'No',
  files: { one: '{count} file', other: '{count} files' },
  language: 'Language',
  themes: {
    'baku-dark': 'Baku Dark',
    'solarized-dark': 'Solarized Dark',
    'github-dark': 'GitHub Dark',
    'vs-dark': 'Visual Studio Dark',
    'high-contrast-dark': 'High contrast dark',
    'baku-light': 'Baku Light',
    'intellij-light': 'IntelliJ Light',
    'github-light': 'GitHub Light',
    'solarized-light': 'Solarized Light',
    'vs-light': 'Visual Studio Light',
    'high-contrast-light': 'High contrast light',
  },
};
