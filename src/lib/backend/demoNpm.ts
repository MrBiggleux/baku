// Demo engine: an npm registry simulated for the package manager window (search, versions,
// deprecations, a version's details, advisories as `npm audit` gives them).
import type {
  NpmAdvisory,
  NpmSearchHit,
  NpmSources,
  NpmVersionDetails,
  NpmVersions,
} from '../types';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const REGISTRY = 'https://registry.npmjs.org/';

/** Name, description, licence, versions (newest first). */
const PACKAGES: [string, string, string, string[]][] = [
  [
    'react',
    'React is a JavaScript library for building user interfaces.',
    'MIT',
    ['19.0.0', '18.3.1', '18.2.0', '17.0.2'],
  ],
  ['react-dom', 'React package for working with the DOM.', 'MIT', ['19.0.0', '18.3.1', '18.2.0']],
  ['zustand', 'Bear necessities for state management in React', 'MIT', ['5.0.2', '5.0.1', '4.5.5']],
  ['rxjs', 'Reactive Extensions for modern JavaScript', 'Apache-2.0', ['7.8.1', '7.8.0', '6.6.7']],
  ['tslib', 'Runtime library for TypeScript helper functions', '0BSD', ['2.8.1', '2.8.0', '2.6.3']],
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
    ['5.9.3', '5.7.2', '5.6.3', '5.5.4'],
  ],
  ['date-fns', 'Modern JavaScript date utility library', 'MIT', ['4.1.0', '3.6.0', '2.30.0']],
  [
    'axios',
    'Promise based HTTP client for the browser and node.js',
    'MIT',
    ['1.7.9', '1.7.2', '0.27.2'],
  ],
  ['lodash', 'Lodash modular utilities.', 'MIT', ['4.17.21', '4.17.20']],
  ['request', 'Simplified HTTP request client.', 'Apache-2.0', ['2.88.2', '2.88.0']],
  ['zone.js', 'Zones for JavaScript', 'MIT', ['0.15.0', '0.14.10']],
  ['angular', 'HTML enhanced for web apps (AngularJS)', 'MIT', ['1.8.3', '1.8.2', '1.7.9']],
];

/** The Angular family, published together. */
function find(name: string): (typeof PACKAGES)[number] | undefined {
  const known = PACKAGES.find(([n]) => n === name);
  if (known) return known;
  if (name.startsWith('@angular/'))
    return [
      name,
      `${name} of the Angular family`,
      'MIT',
      ['21.0.1', '20.3.4', '20.3.0', '19.2.15'],
    ];
  if (name.startsWith('@analogjs/')) return [name, `${name} (Analog)`, 'MIT', ['1.22.2', '1.22.0']];
  return undefined;
}

const DEPRECATED: Record<string, Record<string, string>> = {
  request: {
    '2.88.2': 'request has been deprecated, see https://github.com/request/request/issues/3142',
    '2.88.0': 'request has been deprecated',
  },
  angular: {
    '1.8.3':
      'For the actively supported Angular, see https://www.npmjs.com/package/@angular/core. AngularJS support has officially ended.',
    '1.8.2': 'AngularJS support has officially ended.',
    '1.7.9': 'AngularJS support has officially ended.',
  },
};

const ADVISORIES: Record<string, NpmAdvisory[]> = {
  axios: [
    {
      title: 'Axios Cross-Site Request Forgery Vulnerability',
      severity: 'moderate',
      vulnerableVersions: '>=0.8.1 <0.28.0',
      url: 'https://github.com/advisories/GHSA-wf5p-g6vw-rhxx',
    },
  ],
  lodash: [
    {
      title: 'Command Injection in lodash',
      severity: 'high',
      vulnerableVersions: '<4.17.21',
      url: 'https://github.com/advisories/GHSA-35jh-r3h4-6jhm',
    },
  ],
  rxjs: [],
  '@angular/common': [
    {
      title: 'Angular HTTP client leaks XSRF token to third-party origins',
      severity: 'high',
      vulnerableVersions: '>=20.0.0 <20.3.4',
      url: 'https://github.com/advisories/GHSA-58c5-g7wp-6w37',
    },
  ],
};

export const demoNpm = {
  async search(_folder: string, query: string, size = 30, from = 0): Promise<NpmSearchHit[]> {
    await sleep(300);
    const q = query.trim().toLowerCase();
    return PACKAGES.filter(
      ([name, description]) => !q || name.includes(q) || description.toLowerCase().includes(q),
    )
      .slice(from, from + size)
      .map(([name, description, , versions]) => ({
        name,
        version: versions[0],
        description,
        publisher: 'maintainer',
        date: '2026-10-20T10:00:00.000Z',
        keywords: [],
      }));
  },

  async sources(): Promise<NpmSources> {
    return { registry: REGISTRY, scopes: {}, authenticated: [], files: ['/home/dev/.npmrc'] };
  },

  async metadata(_folder: string, names: string[]): Promise<NpmVersions[]> {
    await sleep(350);
    return names.map((name): NpmVersions => {
      const found = find(name);
      if (!found)
        return {
          name,
          versions: [],
          distTags: {},
          deprecated: {},
          registry: REGISTRY,
          error: 'not-found',
        };
      return {
        name,
        versions: found[3],
        distTags: { latest: found[3][0] },
        deprecated: DEPRECATED[name] ?? {},
        registry: REGISTRY,
      };
    });
  },

  async version(_folder: string, name: string, version: string): Promise<NpmVersionDetails> {
    await sleep(200);
    const found = find(name);
    if (!found) throw { code: 'not-found', subject: name };
    return {
      name,
      version,
      description: found[1],
      license: found[2],
      homepage: `https://www.npmjs.com/package/${name}`,
      repository: `https://github.com/example/${name.replace(/^@/, '').replace('/', '-')}`,
      author: 'The maintainers',
      maintainers: ['maintainer'],
      keywords: [],
      deprecated: DEPRECATED[name]?.[version],
      dependencies:
        name === 'react-dom'
          ? { scheduler: '^0.25.0' }
          : name === 'axios'
            ? { 'follow-redirects': '^1.15.6', 'form-data': '^4.0.0' }
            : {},
      peerDependencies:
        name === 'react-dom'
          ? { react: `^${version}` }
          : name.startsWith('@angular/') && name !== '@angular/core'
            ? { '@angular/core': version, rxjs: '^6.5.3 || ^7.4.0' }
            : {},
      optionalDependencies: {},
      node: name.startsWith('@angular/') ? '^20.19.0 || ^22.12.0 || >=24.0.0' : undefined,
      registry: REGISTRY,
    };
  },

  async advisories(
    _folder: string,
    packages: Record<string, string[]>,
  ): Promise<Record<string, NpmAdvisory[]>> {
    await sleep(250);
    return Object.fromEntries(
      Object.keys(packages).flatMap((name) => (ADVISORIES[name] ? [[name, ADVISORIES[name]]] : [])),
    );
  },
};
