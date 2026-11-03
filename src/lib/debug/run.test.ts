import { describe, expect, it } from 'vitest';
import type { DebugConfig } from '../types';
import { runSpec } from './run';

const base: DebugConfig = {
  name: 'Api',
  request: 'launch',
  breakpoints: [],
  functionBreakpoints: [],
  exceptionFilters: [],
};

describe('run without debugging', () => {
  it('starts a .NET program as dotnet run would', () => {
    const config: DebugConfig = {
      ...base,
      program: '/w/src/Api/bin/Debug/net8.0/Api.dll',
      args: ['--seed'],
      cwd: '/w/src/Api',
      env: { ASPNETCORE_URLS: 'http://localhost:5080' },
    };
    expect(runSpec(config, '/usr/share/dotnet/dotnet')).toEqual({
      program: '/usr/share/dotnet/dotnet',
      args: ['/w/src/Api/bin/Debug/net8.0/Api.dll', '--seed'],
      cwd: '/w/src/Api',
      env: { ASPNETCORE_URLS: 'http://localhost:5080' },
    });
    // An executable (a profile's `executablePath`, a .NET Framework program) runs itself.
    expect(runSpec({ ...config, program: 'C:\\w\\Tool.exe' }, 'dotnet')?.program).toBe(
      'C:\\w\\Tool.exe',
    );
  });

  it('starts Node.js scripts and npm scripts, not browsers nor attaches', () => {
    expect(
      runSpec(
        {
          ...base,
          type: 'node',
          program: '',
          runtimeExecutable: 'npm',
          runtimeArgs: ['run', 'start'],
          cwd: '/w/web',
        },
        'dotnet',
      ),
    ).toEqual({
      program: 'npm',
      args: ['run', 'start'],
      cwd: '/w/web',
      env: { FORCE_COLOR: '1' },
      profile: 'npm',
    });
    expect(
      runSpec({ ...base, type: 'node', program: '/w/server.js', args: ['-v'] }, 'dotnet'),
    ).toMatchObject({ program: 'node', args: ['/w/server.js', '-v'] });
    expect(runSpec({ ...base, type: 'chrome', url: 'http://localhost:4200' }, 'dotnet')).toBe(null);
    expect(runSpec({ ...base, request: 'attach', processId: 42 }, 'dotnet')).toBe(null);
  });
});
