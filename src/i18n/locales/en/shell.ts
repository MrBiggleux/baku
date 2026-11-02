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
  },
  start: {
    open: 'Open',
    openFolder: 'Open folder…',
    openSolution: 'Open solution or project…',
    openHint: 'Folder, .sln, .slnx or .csproj',
    recent: 'Recent',
    noRecent: 'No recent workspace.',
    forget: 'Remove from the list',
    opening: 'Opening {name}…',
    demo: 'Demo mode: simulated workspaces.',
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
  groups: { workspace: 'Workspace', view: 'View' },
  showPanel: 'Show panel: {panel}',
  status: {
    noWorkspace: 'No workspace',
    projects: { one: '{count} project', other: '{count} projects' },
    configuration: 'Build configuration',
    ready: 'Ready',
  },
};
