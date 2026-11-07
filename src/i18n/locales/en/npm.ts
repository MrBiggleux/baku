import type { Messages } from '../../index';

/** npm packages (npm, pnpm, Yarn, Bun) in the window of the NuGet package manager. */
export const npm: Messages['npm'] = {
  group: 'npm',
  command: 'npm: manage packages…',
  menu: 'Manage npm packages…',
  title: 'npm packages: {name}',
  allProjects: 'All package.json files',
  search: 'Search the npm registry',
  install: 'Install dependencies',
  installKind: 'Add as',
  engine: 'Node.js version this package asks for (engines field)',
  unreadable: 'This package.json could not be read (invalid JSON?).',
  dependencies: 'Dependencies ({count})',
  kinds: {
    dependencies: 'dependency',
    devDependencies: 'development',
    peerDependencies: 'peer',
    optionalDependencies: 'optional',
  },
  channel: {
    add: 'npm: {packages} ({project})',
    remove: 'npm: removing {packages} ({project})',
    install: 'npm: installing dependencies ({project})',
  },
};
