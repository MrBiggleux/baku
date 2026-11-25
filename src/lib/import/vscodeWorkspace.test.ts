import { describe, expect, it } from 'vitest';
import { EMPTY_LAUNCH_FILE } from '../debug/configurations';
import { parseJsonc } from './jsonc';
import { importLaunch, importTasks, relativePath, withImported } from './vscodeWorkspace';

const ROOT = '/work/shop';
const PROJECTS = [
  { path: 'src/Shop.Api/Shop.Api.csproj', name: 'Shop.Api' },
  { path: 'src/Shop.Worker/Shop.Worker.csproj', name: 'Shop.Worker' },
];

describe('parseJsonc', () => {
  it('reads comments and trailing commas, leaves strings alone', () => {
    const value = parseJsonc(`\uFEFF{
      // a comment
      "url": "http://localhost:4200/*not a comment*/", /* block */
      "list": [1, 2, ],
    }`);
    expect(value).toEqual({ url: 'http://localhost:4200/*not a comment*/', list: [1, 2] });
  });

  it('keeps escaped quotes in strings', () => {
    expect(parseJsonc('{"a": "say \\"hi\\" // here"}')).toEqual({ a: 'say "hi" // here' });
  });

  it('throws on broken JSON and answers undefined for an empty file', () => {
    expect(() => parseJsonc('{ "a": }')).toThrow();
    expect(parseJsonc('  // nothing\n')).toBeUndefined();
  });
});

describe('relativePath', () => {
  it('makes workspace paths relative', () => {
    expect(relativePath('${workspaceFolder}/src/app')).toBe('src/app');
    expect(relativePath('${workspaceFolder}')).toBe('');
    expect(relativePath('${workspaceRoot}\\client\\')).toBe('client');
    expect(relativePath('./web')).toBe('web');
    expect(relativePath('/opt/tools')).toBe('/opt/tools');
  });

  it('refuses the variables resolved at start', () => {
    expect(relativePath('${file}')).toBeNull();
    expect(relativePath('${workspaceFolder}/${input:folder}')).toBeNull();
  });
});

describe('importLaunch', () => {
  const run = (json: string, existing = EMPTY_LAUNCH_FILE) =>
    importLaunch(json, { root: ROOT, projects: PROJECTS, existing, platform: 'linux' });

  it('maps a coreclr configuration to the project of its assembly', () => {
    const result = run(`{
      "version": "0.2.0",
      "configurations": [{
        "name": ".NET Core Launch (web)",
        "type": "coreclr",
        "request": "launch",
        "preLaunchTask": "build",
        "program": "\${workspaceFolder}/src/Shop.Api/bin/Debug/net8.0/Shop.Api.dll",
        "args": ["--urls", "http://localhost:5000"],
        "cwd": "\${workspaceFolder}/src/Shop.Api",
        "env": { "ASPNETCORE_ENVIRONMENT": "Development" },
        "launchSettingsProfile": "https",
        "serverReadyAction": { "action": "openExternally" }
      }]
    }`);
    expect(result.configurations).toEqual([
      {
        name: '.NET Core Launch (web)',
        type: 'dotnet',
        project: 'src/Shop.Api/Shop.Api.csproj',
        profile: 'https',
        args: ['--urls', 'http://localhost:5000'],
        cwd: 'src/Shop.Api',
        env: { ASPNETCORE_ENVIRONMENT: 'Development' },
      },
    ]);
    expect(result.notes).toEqual([
      { name: '.NET Core Launch (web)', fields: ['preLaunchTask', 'serverReadyAction'] },
    ]);
  });

  it('finds the project by folder when the assembly is renamed', () => {
    const result = run(`{"configurations": [{
      "name": "Worker", "type": "coreclr", "request": "launch",
      "program": "\${workspaceFolder}/src/Shop.Worker/bin/Debug/net8.0/worker.dll"
    }]}`);
    expect(result.configurations[0].project).toBe('src/Shop.Worker/Shop.Worker.csproj');
  });

  it('reads a C# Dev Kit configuration', () => {
    const result = run(`{"configurations": [{
      "name": "C#: Shop.Api", "type": "dotnet", "request": "launch",
      "projectPath": "\${workspaceFolder}/src/Shop.Api/Shop.Api.csproj",
      "launchConfigurationId": "TargetFramework=;http"
    }]}`);
    expect(result.configurations[0]).toEqual({
      name: 'C#: Shop.Api',
      type: 'dotnet',
      project: 'src/Shop.Api/Shop.Api.csproj',
      profile: 'http',
    });
  });

  it('maps Node.js, npm scripts, browsers and attaches', () => {
    const result = run(`{"configurations": [
      { "name": "Server", "type": "node", "request": "launch", "program": "\${workspaceFolder}/server/index.js", "skipFiles": ["<node_internals>/**"] },
      { "name": "ng serve", "type": "pwa-node", "request": "launch", "runtimeExecutable": "npm", "runtimeArgs": ["run-script", "start"], "cwd": "\${workspaceFolder}/client" },
      { "name": "Chrome", "type": "pwa-chrome", "request": "launch", "url": "http://localhost:4200", "webRoot": "\${workspaceFolder}/client" },
      { "name": "Attach", "type": "node", "request": "attach", "port": 9230 }
    ]}`);
    expect(result.configurations).toEqual([
      { name: 'Server', type: 'node', program: 'server/index.js' },
      { name: 'ng serve', type: 'node', npmScript: 'start', cwd: 'client' },
      { name: 'Chrome', type: 'chrome', url: 'http://localhost:4200', webRoot: 'client' },
      { name: 'Attach', type: 'node', request: 'attach', port: 9230 },
    ]);
    expect(result.notes).toEqual([]);
  });

  it('says why entries are left out', () => {
    const existing = {
      ...EMPTY_LAUNCH_FILE,
      configurations: [{ name: 'Mine', type: 'node' as const, program: 'a.js' }],
    };
    const result = run(
      `{"configurations": [
        { "name": "Python", "type": "debugpy", "request": "launch" },
        { "name": "Attach .NET", "type": "coreclr", "request": "attach", "processId": "\${command:pickProcess}" },
        { "name": "Current file", "type": "node", "request": "launch", "program": "\${file}" },
        { "name": "Other", "type": "coreclr", "request": "launch", "program": "/elsewhere/Tool.dll" },
        { "name": "Mine", "type": "node", "request": "launch", "program": "b.js" }
      ],
      "compounds": [{ "name": "Both", "configurations": ["Python", "Current file"] }]}`,
      existing,
    );
    expect(result.configurations).toEqual([]);
    expect(result.skipped).toEqual([
      { name: 'Python', reason: 'type', detail: 'debugpy' },
      { name: 'Attach .NET', reason: 'attach' },
      { name: 'Current file', reason: 'variables' },
      { name: 'Other', reason: 'project' },
      { name: 'Mine', reason: 'exists' },
      { name: 'Both', reason: 'members' },
    ]);
  });

  it('keeps the members of a compound that were imported', () => {
    const result = run(`{
      "configurations": [
        { "name": "API", "type": "coreclr", "request": "launch", "program": "src/Shop.Api/bin/Shop.Api.dll" },
        { "name": "Python", "type": "python", "request": "launch" },
        { "name": "Edge", "type": "msedge", "request": "launch", "url": "http://localhost:4200" }
      ],
      "compounds": [{ "name": "Full stack", "configurations": ["API", "Python", { "name": "Edge" }], "stopAll": false }]
    }`);
    expect(result.compounds).toEqual([
      { name: 'Full stack', configurations: ['API', 'Edge'], stopAll: false },
    ]);
    const merged = withImported(EMPTY_LAUNCH_FILE, result);
    expect(merged.configurations.map((c) => c.name)).toEqual(['API', 'Edge']);
  });

  it('numbers two VS Code entries of the same name', () => {
    const result = run(`{"configurations": [
      { "name": "Chrome", "type": "chrome", "request": "launch", "url": "http://localhost:4200" },
      { "name": "Chrome", "type": "chrome", "request": "launch", "url": "http://localhost:4300" }
    ]}`);
    expect(result.configurations.map((c) => c.name)).toEqual(['Chrome', 'Chrome 2']);
  });
});

describe('importTasks', () => {
  const run = (json: string, platform: 'windows' | 'linux' = 'linux') =>
    importTasks(json, { root: ROOT, existing: [], platform });

  it('maps process and shell tasks with their options and profiles', () => {
    const result = run(`{
      "version": "2.0.0",
      "tasks": [
        { "label": "build", "type": "process", "command": "dotnet",
          "args": ["build", "\${workspaceFolder}/Shop.sln", "/property:GenerateFullPaths=true"],
          "problemMatcher": "$msCompile", "group": { "kind": "build", "isDefault": true } },
        { "label": "watch client", "type": "shell", "command": "npx tsc --watch",
          "options": { "cwd": "\${workspaceFolder}/client", "env": { "NODE_ENV": "development" } },
          "problemMatcher": ["$tsc-watch"], "isBackground": true },
        { "label": "clean", "type": "shell", "command": "rm -rf dist && mkdir dist" }
      ]
    }`);
    expect(result.tasks).toEqual([
      {
        id: 'build',
        name: 'build',
        command: 'dotnet',
        args: ['build', '/work/shop/Shop.sln', '/property:GenerateFullPaths=true'],
        cwd: '',
        env: {},
        profile: 'dotnet-build',
      },
      {
        id: 'watch-client',
        name: 'watch client',
        command: 'npx',
        args: ['tsc', '--watch'],
        cwd: 'client',
        env: { NODE_ENV: 'development' },
        profile: 'tsc',
      },
      {
        id: 'clean',
        name: 'clean',
        command: 'sh',
        args: ['-c', 'rm -rf dist && mkdir dist'],
        cwd: '',
        env: {},
      },
    ]);
  });

  it('uses the platform section and cmd on Windows', () => {
    const result = run(
      `{"tasks": [{ "label": "open", "type": "shell", "command": "xdg-open .",
        "windows": { "command": "start . & echo done" } }]}`,
      'windows',
    );
    expect(result.tasks[0]).toMatchObject({
      command: 'cmd',
      args: ['/d', '/s', '/c', 'start . & echo done'],
    });
  });

  it('leaves out npm tasks, other types, tasks without command and unresolved variables', () => {
    const result = importTasks(
      `{"tasks": [
        { "type": "npm", "script": "start", "label": "npm: start" },
        { "label": "tsc", "type": "typescript", "tsconfig": "tsconfig.json" },
        { "label": "all", "dependsOn": ["build", "test"] },
        { "label": "lint file", "type": "shell", "command": "eslint \${file}" },
        { "label": "mine", "type": "shell", "command": "echo" }
      ]}`,
      {
        root: ROOT,
        existing: [{ id: 'mine', name: 'mine', command: 'x', args: [], cwd: '', env: {} }],
        platform: 'linux',
      },
    );
    expect(result.tasks).toEqual([]);
    expect(result.skipped).toEqual([
      { name: 'npm: start', reason: 'npm' },
      { name: 'tsc', reason: 'type', detail: 'typescript' },
      { name: 'all', reason: 'command' },
      { name: 'lint file', reason: 'variables' },
      { name: 'mine', reason: 'exists' },
    ]);
  });

  it('reads the version 0.1.0 format and notes the fields not used', () => {
    const result = run(`{
      "version": "0.1.0", "command": "dotnet", "isShellCommand": true,
      "tasks": [{ "taskName": "test", "args": ["test"], "dependsOn": "build" }]
    }`);
    expect(result.tasks[0]).toMatchObject({ name: 'test', command: 'dotnet', args: ['test'] });
    expect(result.notes).toEqual([{ name: 'test', fields: ['dependsOn'] }]);
  });
});
