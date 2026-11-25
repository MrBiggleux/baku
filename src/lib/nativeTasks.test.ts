import { describe, expect, it } from 'vitest';
import { cargoGroups, cmakeGroups } from './nativeTasks';
import type { CargoWorkspace, CmakeProject } from './types';

const workspace: CargoWorkspace = {
  manifest: 'Cargo.toml',
  dir: '',
  packages: [
    {
      name: 'app',
      version: '0.1.0',
      manifest: 'Cargo.toml',
      edition: '2021',
      targets: [
        { name: 'app', kind: 'bin', src: 'src/main.rs' },
        { name: 'tool', kind: 'bin', src: 'src/bin/tool.rs' },
      ],
      dependencies: [],
    },
    {
      name: 'core',
      version: '0.1.0',
      manifest: 'core/Cargo.toml',
      edition: '2021',
      targets: [{ name: 'core', kind: 'lib', src: 'core/src/lib.rs' }],
      dependencies: [],
    },
  ],
};

describe('cargoGroups', () => {
  it('builds, checks, tests and runs each binary with JSON messages', () => {
    const [group] = cargoGroups('/w', [workspace]);
    expect(group.title).toBe('Cargo.toml');
    expect(group.tasks.map((t) => t.name)).toEqual([
      'build',
      'check',
      'test',
      'clippy',
      'run app',
      'run tool',
    ]);
    const build = group.tasks[0];
    expect(build.spec).toMatchObject({ program: 'cargo', cwd: '/w', profile: 'cargo' });
    expect(build.spec.args).toEqual([
      'build',
      '--message-format=json-diagnostic-rendered-ansi',
      '--workspace',
    ]);
    expect(build.command).toBe('cargo build --workspace');
    expect(group.tasks[5].spec.args.slice(-4)).toEqual(['-p', 'app', '--bin', 'tool']);
  });
  it('names a lone package after itself', () => {
    const lone = { ...workspace, dir: 'tools/gen', packages: [workspace.packages[0]] };
    const [group] = cargoGroups('/w', [lone]);
    expect(group.title).toBe('app');
    expect(group.tasks[0].spec.cwd).toBe('/w/tools/gen');
    expect(group.tasks[0].spec.args).not.toContain('--workspace');
  });
});

describe('cmakeGroups', () => {
  const project: CmakeProject = {
    dir: 'native',
    name: 'Engine',
    configure: [],
    build: [],
    test: [],
  };
  it('configures into build/ without presets, exporting the compile commands', () => {
    const [group] = cmakeGroups('/w', [project], false);
    expect(group.title).toBe('Engine');
    expect(group.tasks.map((t) => t.command)).toEqual([
      'cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug',
      'cmake --build build',
      'ctest --test-dir build --output-on-failure',
    ]);
    expect(group.tasks[0].spec.args).toContain('-DCMAKE_EXPORT_COMPILE_COMMANDS=ON');
    expect(group.tasks[1].spec.profile).toBe('gcc');
  });
  it('runs the presets, with MSVC messages on Windows', () => {
    const [group] = cmakeGroups(
      '/w',
      [
        {
          ...project,
          configure: [{ name: 'x64-debug', displayName: 'x64 Debug' }],
          build: [{ name: 'x64-debug', configurePreset: 'x64-debug' }],
          test: [{ name: 'unit' }],
        },
      ],
      true,
    );
    expect(group.tasks.map((t) => t.name)).toEqual([
      'configure · x64 Debug',
      'build · x64-debug',
      'test · unit',
    ]);
    expect(group.tasks[1].spec.args).toEqual(['--build', '--preset', 'x64-debug']);
    expect(group.tasks[0].spec.profile).toBe('dotnet-build');
  });
});
