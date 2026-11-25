import { describe, expect, it } from 'vitest';
import {
  addCommand,
  compareVersions,
  dependenciesOf,
  detectManager,
  isRegistryRange,
  rangeFor,
  rangeVersion,
  removeCommand,
  updateKind,
} from './packages';

describe('npm package manager', () => {
  it('detects the package manager', () => {
    expect(detectManager({ packageManager: 'pnpm@9.12.0' }, ['package-lock.json'])).toBe('pnpm');
    expect(detectManager({}, ['web/yarn.lock'])).toBe('yarn');
    expect(detectManager(null, ['bun.lockb'])).toBe('bun');
    expect(detectManager({}, [])).toBe('npm');
  });

  it('reads the dependencies', () => {
    const deps = dependenciesOf({
      dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
      devDependencies: { vite: '~5.4.0', '@acme/ui': 'workspace:*' },
    });
    expect(deps.map((d) => `${d.kind}:${d.name}@${d.range}`)).toEqual([
      'dependencies:react@^18.3.1',
      'dependencies:react-dom@^18.3.1',
      'devDependencies:@acme/ui@workspace:*',
      'devDependencies:vite@~5.4.0',
    ]);
    expect(isRegistryRange('workspace:*')).toBe(false);
    expect(isRegistryRange('^18.3.1')).toBe(true);
    expect(rangeVersion('~1.2')).toBe('1.2.0');
    expect(rangeVersion('>=2.0.0-beta.1')).toBe('2.0.0-beta.1');
  });

  it('compares versions and tells the update kind', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
    expect(compareVersions('2.0.0-rc.1', '2.0.0')).toBe(-1);
    expect(updateKind('18.2.0', '19.0.0')).toBe('major');
    expect(updateKind('0.3.1', '0.4.0')).toBe('major');
    expect(updateKind('5.4.0', '5.5.2')).toBe('minor');
    expect(updateKind('5.4.0', '5.4.9')).toBe('patch');
    expect(updateKind('5.4.0', '5.4.0')).toBe(null);
    expect(rangeFor('19.0.0', '^18.2.0')).toBe('^19.0.0');
    expect(rangeFor('19.0.0', '18.2.0')).toBe('19.0.0');
  });

  it('writes the commands of each manager', () => {
    expect(addCommand('npm', ['vite@^6.0.0'], 'devDependencies')).toEqual([
      'install',
      'vite@^6.0.0',
      '--save-dev',
    ]);
    expect(addCommand('pnpm', ['zustand@^5.0.2'])).toEqual(['add', 'zustand@^5.0.2']);
    expect(addCommand('yarn', ['vitest'], 'devDependencies')).toEqual(['add', 'vitest', '--dev']);
    expect(removeCommand('npm', ['lodash'])).toEqual(['uninstall', 'lodash']);
    expect(removeCommand('pnpm', ['lodash'])).toEqual(['remove', 'lodash']);
  });
});
