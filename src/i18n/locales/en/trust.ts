/** Workspace trust (ADR 0023): the question on opening a folder, restricted mode, the settings. */
export const trust = {
  title: 'Do you trust the code of this folder?',
  attached: 'Attached folders',
  intro:
    'Building, testing, debugging and code assistance run what the folder contains: build targets, scripts, plugins. Trust it only if you know where it comes from.',
  restrictedMeans:
    'In restricted mode you can read, search and edit everything; nothing of the folder runs.',
  parent: 'Also trust the other projects of {path}',
  trust: 'Trust this folder',
  restrict: 'Restricted mode',
  current: {
    trusted: 'This folder is trusted: its code may run.',
    restricted: 'This folder is in restricted mode.',
  },
  failed: 'The decision was not saved',
  status: 'Restricted mode',
  statusTip:
    'The code of this folder does not run: no build, test, task, terminal nor full code assistance.\nClick to trust it.',
  command: 'Trust of this folder…',
  review: 'Trust…',
  settings: {
    title: 'Trusted folders',
    desc: 'Baku runs the code of these folders and of what they contain. A folder removed from the list is asked about again.',
    none: 'No folder yet: Baku asks when you open one.',
    trusted: 'Trusted',
    restricted: 'Restricted',
    forget: 'Forget {path}',
  },
};
