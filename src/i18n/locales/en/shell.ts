import type { Messages } from '../../index';

export const shell: Messages['shell'] = {
  title: {
    openFolder: 'Open folder',
    openSolution: 'Open solution or project',
    settings: 'Settings',
    help: 'Help',
    closeWorkspace: 'Close workspace',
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
