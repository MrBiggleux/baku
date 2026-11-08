import type { Messages } from '../../index';

export const assist: Messages['assist'] = {
  config: {
    source: 'Configuration',
    missing:
      'Key “{key}” is not in {files}. It may come from environment variables, user secrets or another provider.',
    value: 'Configuration value',
    connectionString: 'Connection string',
    section: { one: 'Section · {count} key', other: 'Section · {count} keys' },
    subsection: 'section',
    key: 'Key',
    file: 'File',
    valueColumn: 'Value',
    empty: '(empty)',
    inherited: 'inherits the base file',
    definedIn: 'Defined in',
    more: '… {count} more keys',
  },
  packages: {
    source: 'Packages',
    severity: {
      low: 'low',
      moderate: 'moderate',
      high: 'high',
      critical: 'critical',
    },
    vulnerable: {
      one: '{name} {version} has a known vulnerability ({severity} severity).',
      other: '{name} {version} has {count} known vulnerabilities (up to {severity} severity).',
    },
    vulnerabilities: 'Known vulnerabilities:',
    advisory: 'advisory',
    deprecated: '{name}: deprecated version ({reason}).',
    deprecatedTitle: 'Deprecated:',
    deprecatedShort: 'deprecated',
    alternate: 'Use instead',
    unknown: 'Version {version} of {name} does not exist on the configured sources.',
    unknownShort: 'unknown version',
    notFound: 'Package {name} was not found on the configured sources.',
    resolved: 'Resolved version:',
    latestStable: 'Latest stable:',
    latestPrerelease: 'Prerelease:',
    upToDate: 'Up to date',
    updateTo: 'Update {name} to {version}',
    updateAll: {
      one: 'Update the package of the file',
      other: 'Update the {count} packages of the file',
    },
    page: 'Package page',
    latestShort: 'latest',
    prereleaseShort: 'prerelease',
  },
};
