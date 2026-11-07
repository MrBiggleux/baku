// Demo engine: an npm registry simulated for the package manager (search, versions, latest).
import type { NpmPackage, NpmSearchHit } from '../types';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Name, description, licence, versions (newest first). */
const REGISTRY: [string, string, string, string[]][] = [
  [
    'react',
    'React is a JavaScript library for building user interfaces.',
    'MIT',
    ['19.0.0', '18.3.1', '18.2.0', '17.0.2'],
  ],
  ['react-dom', 'React package for working with the DOM.', 'MIT', ['19.0.0', '18.3.1', '18.2.0']],
  ['zustand', 'Bear necessities for state management in React', 'MIT', ['5.0.2', '5.0.1', '4.5.5']],
  ['@angular/core', 'Angular - the core framework', 'MIT', ['19.0.5', '18.2.13', '17.3.12']],
  ['rxjs', 'Reactive Extensions for modern JavaScript', 'Apache-2.0', ['7.8.1', '7.8.0', '6.6.7']],
  ['vite', 'Native-ESM powered web dev build tool', 'MIT', ['6.0.5', '5.4.11', '5.4.0']],
  [
    'vitest',
    'Next generation testing framework powered by Vite',
    'MIT',
    ['2.1.8', '2.1.0', '1.6.0'],
  ],
  [
    'typescript',
    'TypeScript is a language for application scale JavaScript development',
    'Apache-2.0',
    ['5.7.2', '5.6.3', '5.5.4'],
  ],
  ['date-fns', 'Modern JavaScript date utility library', 'MIT', ['4.1.0', '3.6.0', '2.30.0']],
  [
    'axios',
    'Promise based HTTP client for the browser and node.js',
    'MIT',
    ['1.7.9', '1.7.2', '0.27.2'],
  ],
  ['lodash', 'Lodash modular utilities.', 'MIT', ['4.17.21', '4.17.20']],
  ['zone.js', 'Zones for JavaScript', 'MIT', ['0.15.0', '0.14.10']],
  ['angular', 'HTML enhanced for web apps (AngularJS)', 'MIT', ['1.8.3', '1.8.2', '1.7.9']],
];

const find = (name: string): (typeof REGISTRY)[number] | undefined =>
  REGISTRY.find(([n]) => n === name) ??
  // The rest of the Angular family, as published together.
  (name.startsWith('@angular/') || name.startsWith('@analogjs/')
    ? [
        name,
        `${name} of the Angular family`,
        'MIT',
        name.startsWith('@analogjs/') ? ['1.22.2', '1.22.0'] : ['20.3.4', '20.3.0', '19.2.15'],
      ]
    : undefined);

export const demoNpm = {
  async search(_folder: string, query: string): Promise<NpmSearchHit[]> {
    await sleep(300);
    const q = query.trim().toLowerCase();
    return REGISTRY.filter(
      ([name, description]) => !q || name.includes(q) || description.toLowerCase().includes(q),
    ).map(([name, description, , versions]) => ({
      name,
      version: versions[0],
      description,
      publisher: name.startsWith('@angular') ? 'angular' : 'maintainer',
      date: '2026-10-20T10:00:00.000Z',
      keywords: [],
    }));
  },

  async package(_folder: string, name: string): Promise<NpmPackage> {
    await sleep(250);
    const found = find(name);
    if (!found) throw { code: 'not-found', subject: name };
    const [, description, license, versions] = found;
    return {
      name,
      versions,
      distTags: { latest: versions[0] },
      deprecated: name === 'axios' ? { '0.27.2': 'Please upgrade to 1.x: security fixes.' } : {},
      description,
      license,
      homepage: `https://www.npmjs.com/package/${name}`,
      repository: `https://github.com/example/${name.replace(/^@/, '').replace('/', '-')}`,
      dependencies: name === 'react-dom' ? { scheduler: '^0.25.0' } : {},
      peerDependencies: name === 'react-dom' ? { react: `^${versions[0]}` } : {},
      registry: 'https://registry.npmjs.org/',
    };
  },

  async latest(_folder: string, names: string[]): Promise<Record<string, string>> {
    await sleep(350);
    return Object.fromEntries(names.flatMap((n) => (find(n) ? [[n, find(n)![3][0]]] : [])));
  },
};
