import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  tabs: 'Terminals',
  new: 'New terminal',
  newWith: 'New terminal: {shell}',
  newIn: 'New terminal with…',
  chooseShell: 'Choose the shell',
  defaultShell: 'Default shell',
  auto: 'Automatic',
  autoShell: 'Automatic ({shell})',
  close: 'Close the terminal',
  clear: 'Clear',
  copy: 'Copy',
  paste: 'Paste',
  selectAll: 'Select all',
  empty: 'No terminal in this tab.',
  emptyHint: 'It opens in the folder of the workspace.',
  exited: 'Process exited (code {code})',
  exitedNoCode: 'Process exited',
  ended: 'exited',
  failed: 'The terminal could not start',
  settingDesc:
    'Shell of the new terminals. Automatic: PowerShell 7 if installed, otherwise Windows PowerShell (Windows); the login shell ($SHELL) on macOS and Linux.',
};
