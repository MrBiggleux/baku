import { describe, expect, it } from 'vitest';
import {
  commandText,
  compareVersions,
  currentPlatform,
  PREREQUISITES,
  requiredBy,
  stateOf,
} from './prerequisites';

const def = (id: string) => PREREQUISITES.find((p) => p.id === id)!;

describe('prerequisites', () => {
  it('compares versions', () => {
    expect(compareVersions('9.0.100', '8.0.100')).toBe(1);
    expect(compareVersions('18.0', '18.0.0')).toBe(0);
    expect(compareVersions('1.2.3', '1.10.0')).toBe(-1);
  });

  it('tells found, too old and missing apart', () => {
    expect(stateOf(def('dotnet'), { id: 'dotnet', found: false })).toBe('missing');
    expect(
      stateOf(def('dotnet'), {
        id: 'dotnet',
        found: true,
        version: '6.0.400',
        versions: ['6.0.400'],
      }),
    ).toBe('old');
    expect(
      stateOf(def('dotnet'), {
        id: 'dotnet',
        found: true,
        version: '6.0.400',
        versions: ['6.0.400', '9.0.306'],
      }),
    ).toBe('ok');
    expect(stateOf(def('git'), { id: 'git', found: true })).toBe('ok');
  });

  it('lists what a workspace needs', () => {
    const none = {
      dotnet: false,
      packageJson: false,
      pnpmLock: false,
      yarnLock: false,
      efCore: false,
      aspire: false,
      legacyWeb: false,
      sketch: false,
    };
    expect([...requiredBy({ ...none, dotnet: true, efCore: true, aspire: true })]).toEqual([
      'git',
      'dotnet',
      'dotnet-ef',
      'docker',
    ]);
    expect([...requiredBy({ ...none, packageJson: true, pnpmLock: true })]).toEqual([
      'git',
      'node',
      'pnpm',
    ]);
  });

  it('installs with the right tool on each system', () => {
    expect(commandText(def('dotnet').install.windows!)).toBe(
      'winget install --id Microsoft.DotNet.SDK.10 -e --accept-package-agreements --accept-source-agreements',
    );
    expect(def('dotnet').install.linux).toEqual({
      kind: 'terminal',
      command: 'sudo apt-get install -y dotnet-sdk-10.0',
    });
    expect(commandText(def('pnpm').install.macos!)).toBe('npm install --global pnpm@latest');
    expect(currentPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(currentPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos');
  });
});
