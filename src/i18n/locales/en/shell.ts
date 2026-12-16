import type { Messages } from '../../index';

export const shell: Messages['shell'] = {
  title: {
    openFolder: 'Open folder',
    openSolution: 'Open solution or project',
    settings: 'Settings',
    help: 'Help',
    closeWorkspace: 'Close workspace',
  },
  tabs: {
    label: 'Open workspaces',
    start: 'Start',
    newTab: 'New tab',
    close: 'Close tab',
    closeOthers: 'Close other tabs',
    next: 'Next tab',
    previous: 'Previous tab',
    rename: 'Rename workspace…',
    renameLabel: 'Name of the workspace in Baku',
    resetName: 'Restore the name “{name}”',
    aliasTip: '{path}\nNamed in Baku (original name: {name})',
  },
  start: {
    open: 'Open',
    openFolder: 'Open folder…',
    openSolution: 'Open solution or project…',
    openHint: 'Folder, .sln, .slnx or .csproj',
    recent: 'Recent',
    jumpList: 'Recent workspaces',
    noRecent: 'No recent workspace.',
    forget: 'Remove from the list',
    opening: 'Opening {name}…',
    demo: 'Demo mode: simulated workspaces.',
    keymapTitle: 'Your keyboard habits',
    keymapDesc:
      'Pick the shortcuts of the IDE you know; you can change them one by one in Settings.',
    keymapLater: 'Later',
    keymapSettings: 'See all shortcuts',
  },
  home: {
    commandPalette: 'All commands',
    quickOpen: 'Go to file',
    findInFiles: 'Find in files',
    newTab: 'New tab',
  },
  kinds: {
    folder: 'Folder',
    sln: 'Solution',
    slnx: 'Solution (slnx)',
    project: 'Project',
  },
  groups: { workspace: 'Workspace', view: 'View', go: 'Go' },
  navigation: {
    back: 'Go back to the previous position',
    forward: 'Go forward to the next position',
  },
  showPanel: 'Show panel: {panel}',
  status: {
    noWorkspace: 'No workspace',
    projects: { one: '{count} project', other: '{count} projects' },
    ready: 'Ready',
  },
};
