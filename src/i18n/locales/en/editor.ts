import type { Messages } from '../../index';

export const editor: Messages['editor'] = {
  tabs: 'Open files',
  preview: 'Preview: replaced by the next file opened (double-click to keep it)',
  modified: 'Modified',
  close: 'Close',
  closeOthers: 'Close others',
  closeAll: 'Close all',
  keepOpen: 'Keep open',
  copyPath: 'Copy path',
  copyRelativePath: 'Copy relative path',
  copied: 'Path copied.',
  opening: 'Opening {name}…',
  openFailed: 'Cannot open {name}',
  largeFile: 'Large file ({size} MB): opened read-only, without syntax highlighting.',
  save: 'Save',
  saveFailed: 'Cannot save {name}',
  disk: {
    changed: '{name} changed on disk.',
    reload: 'Reload',
    keepMine: 'Keep mine',
    reloadFailed: 'Cannot reload {name}',
  },
  closeEditor: 'Close editor',
  closeAllEditors: 'Close all editors',
  group: 'Editor',
  confirmClose: {
    title: 'Close without saving?',
    single: '{name} has unsaved changes: they will be lost.',
    many: {
      one: '{count} file has unsaved changes: they will be lost.',
      other: '{count} files have unsaved changes: they will be lost.',
    },
    confirm: 'Close without saving',
  },
  status: {
    position: 'Ln {line}, Col {column}',
    selection: {
      one: '({count} selected)',
      other: '({count} selected)',
    },
    language: 'Language of the file',
    plainText: 'Plain text',
    readOnly: 'Read-only',
  },
};
