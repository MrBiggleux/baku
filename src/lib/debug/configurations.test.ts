import { describe, expect, it } from 'vitest';
import type { LaunchFile } from '../types';
import { mergeRuntimes } from './breakpoints';
import {
  arduinoConfig,
  argsText,
  cleaned,
  compoundKey,
  configKey,
  envText,
  handles,
  jsConfig,
  membersOf,
  newConfiguration,
  parseArgsText,
  parseEnv,
  problemsOf,
  renameConfiguration,
  retyped,
  waitsForServer,
} from './configurations';

const FILE: LaunchFile = {
  version: 1,
  configurations: [
    { name: 'API', type: 'dotnet', project: 'src/Api/Api.csproj', profile: 'https' },
    { name: 'ng serve', type: 'node', npmScript: 'start', cwd: 'web' },
    { name: 'Chrome', type: 'chrome', url: 'http://localhost:4200', webRoot: 'web' },
  ],
  compounds: [{ name: 'Full stack', configurations: ['API', 'ng serve', 'Chrome', 'Gone'] }],
};

describe('launch configurations', () => {
  it('finds the members of an entry, in order', () => {
    expect(membersOf(FILE, configKey('Chrome')).map((c) => c.name)).toEqual(['Chrome']);
    expect(membersOf(FILE, compoundKey('Full stack')).map((c) => c.name)).toEqual([
      'API',
      'ng serve',
      'Chrome',
    ]);
    expect(membersOf(FILE, configKey('Nope'))).toEqual([]);
    expect(membersOf(FILE, 'startup')).toEqual([]);
  });

  it('turns Node and browser configurations into what the engine starts', () => {
    const npm = jsConfig(FILE.configurations[1], '/w');
    expect(npm).toMatchObject({
      type: 'node',
      request: 'launch',
      cwd: '/w/web',
      runtimeExecutable: 'npm',
      runtimeArgs: ['run', 'start'],
      workspaceFolder: '/w',
    });
    const script = jsConfig(
      { name: 's', type: 'node', program: 'server/index.js', args: ['--port', '3000'] },
      '/w',
    );
    expect(script).toMatchObject({
      program: '/w/server/index.js',
      cwd: '/w',
      args: ['--port', '3000'],
    });
    const withArgs = jsConfig(
      { name: 'n', type: 'node', npmScript: 'dev', args: ['--open'] },
      '/w',
    );
    expect(withArgs.runtimeArgs).toEqual(['run', 'dev', '--', '--open']);
    const chrome = jsConfig(FILE.configurations[2], '/w', true);
    expect(chrome).toMatchObject({
      type: 'chrome',
      url: 'http://localhost:4200',
      webRoot: '/w/web',
      waitForServer: true,
    });
    const attach = jsConfig({ name: 'a', type: 'node', request: 'attach', port: 9230 }, '/w');
    expect(attach).toMatchObject({ request: 'attach', port: 9230 });
    expect(attach.program).toBeUndefined();
  });

  it('makes the browser of a compound wait for its dev server', () => {
    const members = membersOf(FILE, compoundKey('Full stack'));
    expect(waitsForServer(members[2], members)).toBe(true);
    expect(waitsForServer(members[2], [members[2]])).toBe(false);
    expect(waitsForServer(members[1], members)).toBe(false);
  });

  it('debugs a sketch through probe-rs', () => {
    const sketch = { dir: '/w/Blink', fqbn: 'arduino:mbed_rp2040:pico' };
    expect(
      arduinoConfig(
        { name: 'Pico', type: 'arduino', probe: ' 2e8a:000c ', connectUnderReset: false },
        '/w',
        sketch,
      ),
    ).toEqual({
      name: 'Pico',
      type: 'arduino',
      request: 'launch',
      program: '',
      cwd: '/w/Blink',
      env: {},
      sketch: '/w/Blink',
      fqbn: 'arduino:mbed_rp2040:pico',
      stopAtEntry: false,
      justMyCode: false,
      probe: '2e8a:000c',
    });
    const attach = arduinoConfig(
      {
        name: 'R4',
        type: 'arduino',
        request: 'attach',
        program: 'build/Blink.ino.elf',
        chip: 'R7FA4M1AB',
        speed: 4000,
        connectUnderReset: true,
      },
      '/w',
      sketch,
    );
    expect(attach).toMatchObject({
      request: 'attach',
      program: '/w/build/Blink.ino.elf',
      chip: 'R7FA4M1AB',
      speed: 4000,
      connectUnderReset: true,
    });
    expect(handles('arduino', 'Blink/Blink.ino')).toBe(true);
    expect(handles('arduino', 'Blink/src/motor.cpp')).toBe(true);
    expect(handles('arduino', 'Program.cs')).toBe(false);
    expect(newConfiguration('arduino', ['Blink'], { sketch: 'Blink' })).toEqual({
      name: 'Blink 2',
      type: 'arduino',
      sketch: 'Blink',
    });
    expect(
      retyped({ name: 'x', type: 'node', npmScript: 'start', fqbn: 'a:b:c' }, 'arduino', 'launch'),
    ).toEqual({ name: 'x', type: 'arduino', fqbn: 'a:b:c' });
  });

  it('gives each adapter its files and exception filters', () => {
    expect(handles('dotnet', 'src/Api/OrdersController.cs')).toBe(true);
    expect(handles('dotnet', 'web/src/app/orders.component.ts')).toBe(false);
    expect(handles('chrome', 'web/src/app/orders.component.ts')).toBe(true);
    expect(handles('node', 'server/index.mjs')).toBe(true);
    expect(handles('node', 'Program.cs')).toBe(false);
  });

  it('reports what prevents saving', () => {
    expect(problemsOf(FILE)).toEqual([
      { kind: 'unknownMember', name: 'Full stack', member: 'Gone' },
    ]);
    const broken: LaunchFile = {
      version: 1,
      configurations: [
        { name: 'A', type: 'dotnet' },
        { name: 'A', type: 'node' },
        { name: ' ', type: 'chrome' },
        { name: 'B', type: 'node', request: 'attach' },
      ],
      compounds: [{ name: 'C', configurations: [] }],
    };
    expect(problemsOf(broken)).toEqual([
      { kind: 'duplicate', name: 'A' },
      { kind: 'noName', index: 2 },
      { kind: 'missing', name: 'A', field: 'project' },
      { kind: 'missing', name: 'A', field: 'program' },
      { kind: 'missing', name: ' ', field: 'url' },
      { kind: 'missing', name: 'B', field: 'port' },
      { kind: 'emptyCompound', name: 'C' },
    ]);
  });

  it('creates, retypes and renames configurations', () => {
    const names = FILE.configurations.map((c) => c.name);
    expect(newConfiguration('chrome', names, { cwd: 'web' })).toEqual({
      name: 'Chrome 2',
      type: 'chrome',
      url: 'http://localhost:4200',
      webRoot: 'web',
    });
    expect(newConfiguration('node', names).name).toBe('npm start');
    const attach = retyped(FILE.configurations[1], 'node', 'attach');
    expect(attach).toEqual({
      name: 'ng serve',
      type: 'node',
      request: 'attach',
      cwd: 'web',
      port: 9229,
    });
    const browser = retyped(FILE.configurations[1], 'msedge', 'launch');
    expect(browser.url).toBe('http://localhost:4200');
    expect(browser.npmScript).toBeUndefined();
    const renamed = renameConfiguration(FILE, 'Chrome', 'Browser');
    expect(renamed.configurations[2].name).toBe('Browser');
    expect(renamed.compounds[0].configurations).toContain('Browser');
  });

  it('saves without empty values', () => {
    const file = cleaned({
      version: 1,
      configurations: [
        {
          name: 'n',
          type: 'node',
          request: 'launch',
          program: '',
          args: [],
          env: {},
          npmScript: 'start',
          stopAtEntry: false,
        },
      ],
      compounds: [{ name: 'c', configurations: ['n'], stopAll: true }],
    });
    expect(file).toEqual({
      version: 1,
      configurations: [{ name: 'n', type: 'node', npmScript: 'start' }],
      compounds: [{ name: 'c', configurations: ['n'] }],
    });
  });

  it('edits the environment and the arguments as text', () => {
    expect(parseEnv('A=1\n B = x=y\n\nC')).toEqual({ A: '1', B: ' x=y', C: '' });
    expect(envText({ A: '1', B: '2' })).toBe('A=1\nB=2');
    expect(parseArgsText(argsText(['--name', 'two words', 'a"b']))).toEqual([
      '--name',
      'two words',
      'a"b',
    ]);
  });

  it('merges what the sessions say about the breakpoints', () => {
    const merged = mergeRuntimes([
      { a: { verified: false, adapterId: 1 }, b: { verified: true, adapterId: 2, line: 4 } },
      { a: { verified: true, adapterId: 7, line: 12 }, b: { verified: false, adapterId: 3 } },
    ]);
    expect(merged.a).toEqual({ verified: true, adapterId: 7, line: 12 });
    expect(merged.b).toEqual({ verified: true, adapterId: 2, line: 4 });
  });
});
