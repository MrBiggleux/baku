// What a workspace already configures for VS Code, offered to Baku: the debug configurations of
// `.vscode/launch.json` become entries of `.baku/launch.json`, the tasks of `.vscode/tasks.json`
// become custom tasks (`.baku/tasks.json`). The team's colleagues on VS Code keep their files;
// Baku writes its own next to them.
//
// - .NET: `coreclr` (the C# extension) points to the built assembly: the project is the one of
//   the solution with the same name (or the one whose folder holds it); `dotnet` (C# Dev Kit)
//   names the project itself. Baku builds the project before it starts, as with F5.
// - Node.js, Chrome and Edge (`pwa-*` included) keep their fields; `npm run x` becomes an npm
//   script.
// - `${workspaceFolder}` is the root; any other variable (`${file}`, `${input:…}`) cannot be
//   resolved before the start, so the entry is left out and said so.
//
// Pure functions, tested in vscodeWorkspace.test.ts.
import { uniqueName } from '../debug/configurations';
import { formatArgs, newTaskId, parseArgs, type TaskProfile } from '../tasks';
import type {
  CompoundConfiguration,
  CustomTask,
  DebugType,
  LaunchConfiguration,
  LaunchFile,
} from '../types';
import { isObject, parseJsonc } from './jsonc';

export const VSCODE_LAUNCH = '.vscode/launch.json';
export const VSCODE_TASKS = '.vscode/tasks.json';

export type Platform = 'windows' | 'mac' | 'linux';

/** Why an entry was not imported. */
export type SkipReason =
  /** A debugger Baku has no adapter for (Python, Go…). */
  | 'type'
  /** Attach to a .NET process: Baku's Attach to Process dialog does it. */
  | 'attach'
  /** A variable resolved by VS Code at start (`${file}`, `${input:…}`, `${command:…}`). */
  | 'variables'
  /** A .NET assembly that belongs to no project of the solution. */
  | 'project'
  /** A compound whose configurations were all left out. */
  | 'members'
  /** An npm task: the scripts of the package.json files are listed already. */
  | 'npm'
  /** A task with no command (only `dependsOn`). */
  | 'command'
  /** An entry of the same name exists in Baku's file. */
  | 'exists';

export interface Skipped {
  name: string;
  reason: SkipReason;
  /** The debugger or task type, for `type`. */
  detail?: string;
}

/** An imported entry and the VS Code fields Baku does not use (`preLaunchTask`…). */
export interface Note {
  name: string;
  fields: string[];
}

export interface LaunchImport {
  configurations: LaunchConfiguration[];
  compounds: CompoundConfiguration[];
  skipped: Skipped[];
  notes: Note[];
}

export interface TasksImport {
  tasks: CustomTask[];
  skipped: Skipped[];
  notes: Note[];
}

/** A project of the solution (`StartupProject` of lib/debug/launch.ts). */
export interface ProjectRef {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  name: string;
}

const WORKSPACE = /\$\{(workspaceFolder|workspaceRoot)(:[^}]*)?\}/g;

/** `${workspaceFolder}` replaced by the root; `null` when another variable remains. */
function substitute(value: string, root: string): string | null {
  const out = value.replace(WORKSPACE, root.replace(/[\\/]+$/, ''));
  return out.includes('${') ? null : out;
}

/**
 * A path made relative to the root (`${workspaceFolder}/src/app` → `src/app`, `/` separators);
 * an absolute path stays absolute. `null` when another variable remains.
 */
export function relativePath(value: string): string | null {
  const replaced = value.replace(WORKSPACE, '\uE000');
  if (replaced.includes('${')) return null;
  let out = replaced.replace(/\\/g, '/');
  if (out.startsWith('\uE000')) out = out.slice(1).replace(/^\/+/, '');
  out = out.replace(/\uE000/g, '');
  out = out.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  return out === '.' ? '' : out;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

const envOf = (value: unknown): Record<string, string> => {
  if (!isObject(value)) return {};
  const out: Record<string, string> = {};
  for (const [name, v] of Object.entries(value))
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
      out[name] = String(v);
  return out;
};

const DEBUG_TYPES: Record<string, DebugType> = {
  coreclr: 'dotnet',
  dotnet: 'dotnet',
  node: 'node',
  'pwa-node': 'node',
  node2: 'node',
  chrome: 'chrome',
  'pwa-chrome': 'chrome',
  msedge: 'msedge',
  'pwa-msedge': 'msedge',
};

/** Fields of a VS Code configuration that Baku reads (the others are noted). */
const READ = new Set([
  'name',
  'type',
  'request',
  'program',
  'projectPath',
  'launchConfigurationId',
  'launchSettingsProfile',
  'args',
  'cwd',
  'env',
  'runtimeExecutable',
  'runtimeArgs',
  'url',
  'webRoot',
  'port',
  'address',
  'stopAtEntry',
  // Behaviour Baku has anyway: its own console, source maps, skipped `node_modules`, a build.
  'console',
  'internalConsoleOptions',
  'sourceMaps',
  'skipFiles',
  'outFiles',
  'presentation',
  'justMyCode',
]);

const fileName = (path: string) => path.replace(/\\/g, '/').split('/').pop() ?? '';
const stem = (path: string) => fileName(path).replace(/\.[^.]+$/, '');
const folderOf = (path: string) => path.replace(/\\/g, '/').split('/').slice(0, -1).join('/');

/** The project of a built assembly: same name, otherwise the one whose folder holds it. */
function projectOfAssembly(program: string, projects: readonly ProjectRef[]): ProjectRef | null {
  const name = stem(program).toLowerCase();
  const byName = projects.find(
    (p) => stem(p.path).toLowerCase() === name || p.name.toLowerCase() === name,
  );
  if (byName) return byName;
  const lower = program.toLowerCase();
  // The deepest folder wins (`src/Api` before `src`).
  const holding = projects
    .filter((p) => {
      const dir = folderOf(p.path).toLowerCase();
      return dir && lower.startsWith(`${dir}/`);
    })
    .sort((a, b) => folderOf(b.path).length - folderOf(a.path).length);
  return holding[0] ?? null;
}

/** The project a C# Dev Kit configuration names (its path, as in the solution if it is there). */
function projectOfPath(path: string, projects: readonly ProjectRef[]): string {
  const found = projects.find((p) => p.path.toLowerCase() === path.toLowerCase());
  return found?.path ?? path;
}

/** `npm run dev`, `yarn start`, `pnpm run-script build` → the script; otherwise `null`. */
function npmScriptOf(executable: string, args: readonly string[]): string | null {
  if (!/^(npm|yarn|pnpm|bun)(\.cmd)?$/i.test(fileName(executable))) return null;
  const [first, second] = args;
  if ((first === 'run' || first === 'run-script') && second) return second;
  if (first && !first.startsWith('-') && first !== 'run' && first !== 'exec') return first;
  return null;
}

type Converted = { configuration: LaunchConfiguration } | { skip: SkipReason; detail?: string };

function convertConfiguration(
  raw: Record<string, unknown>,
  name: string,
  root: string,
  projects: readonly ProjectRef[],
): Converted {
  const rawType = typeof raw.type === 'string' ? raw.type : '';
  const type = DEBUG_TYPES[rawType];
  if (!type) return { skip: 'type', detail: rawType || '?' };
  const request = raw.request === 'attach' ? 'attach' : 'launch';
  if (type === 'dotnet' && request === 'attach') return { skip: 'attach' };

  let unresolved = false;
  const path = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value) return undefined;
    const out = relativePath(value);
    if (out === null) unresolved = true;
    return out ?? undefined;
  };
  const text = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value) return undefined;
    const out = substitute(value, root);
    if (out === null) unresolved = true;
    return out ?? undefined;
  };
  const list = (value: unknown) => strings(value).map((v) => text(v) ?? '');
  const env = Object.fromEntries(
    Object.entries(envOf(raw.env)).map(([k, v]) => [k, text(v) ?? '']),
  );

  const configuration: LaunchConfiguration = { name, type };
  const cwd = path(raw.cwd);
  if (cwd) configuration.cwd = cwd;
  if (Object.keys(env).length) configuration.env = env;
  if (raw.stopAtEntry === true) configuration.stopAtEntry = true;

  if (type === 'dotnet') {
    let project: string | undefined;
    if (typeof raw.projectPath === 'string') {
      const relative = path(raw.projectPath);
      if (relative) project = projectOfPath(relative, projects);
    } else {
      const program = path(raw.program);
      if (program) project = projectOfAssembly(program, projects)?.path;
    }
    const args = list(raw.args);
    if (unresolved) return { skip: 'variables' };
    if (!project) return { skip: 'project' };
    configuration.project = project;
    // A launch profile: `launchSettingsProfile` (C#), or the end of `launchConfigurationId`
    // (C# Dev Kit: `TargetFramework=;https`).
    const id = typeof raw.launchConfigurationId === 'string' ? raw.launchConfigurationId : '';
    const profile =
      typeof raw.launchSettingsProfile === 'string'
        ? raw.launchSettingsProfile
        : (id.split(';').pop() ?? '');
    if (profile && !profile.includes('=')) configuration.profile = profile;
    if (args.length) configuration.args = args;
  } else {
    if (request === 'attach') {
      configuration.request = 'attach';
      if (typeof raw.port === 'number') configuration.port = raw.port;
      else if (typeof raw.port === 'string' && /^\d+$/.test(raw.port))
        configuration.port = Number(raw.port);
      else configuration.port = type === 'node' ? 9229 : 9222;
      const address = text(raw.address);
      if (address) configuration.address = address;
    }
    if (type === 'node') {
      if (request === 'launch') {
        const executable = text(raw.runtimeExecutable);
        const runtimeArgs = list(raw.runtimeArgs);
        const script = executable ? npmScriptOf(executable, runtimeArgs) : null;
        if (script) configuration.npmScript = script;
        else {
          const program = path(raw.program);
          if (program) configuration.program = program;
          if (executable) configuration.runtimeExecutable = executable;
          if (runtimeArgs.length) configuration.runtimeArgs = runtimeArgs;
        }
        const args = list(raw.args);
        if (args.length) configuration.args = args;
      }
    } else {
      const url = text(raw.url);
      if (url) configuration.url = url;
      const webRoot = path(raw.webRoot);
      if (webRoot !== undefined) configuration.webRoot = webRoot;
      const executable = text(raw.runtimeExecutable);
      if (executable && !/^(stable|canary|beta|dev|custom)$/.test(executable))
        configuration.runtimeExecutable = executable;
    }
    if (unresolved) return { skip: 'variables' };
  }
  return { configuration };
}

const unread = (raw: Record<string, unknown>, read: Set<string>) =>
  Object.keys(raw).filter((key) => !read.has(key) && !['windows', 'osx', 'linux'].includes(key));

/** The platform's own fields over the common ones (`windows`, `osx`, `linux`). */
function forPlatform(raw: Record<string, unknown>, platform: Platform): Record<string, unknown> {
  const key = platform === 'mac' ? 'osx' : platform;
  const own = raw[key];
  if (!isObject(own)) return raw;
  const merged: Record<string, unknown> = { ...raw, ...own };
  if (isObject(raw.options) && isObject(own.options))
    merged.options = { ...raw.options, ...own.options };
  return merged;
}

/**
 * Configurations and compounds of a `.vscode/launch.json` for a workspace whose Baku file holds
 * `existing` (an entry of the same name is left as it is). Throws on JSON that cannot be read.
 */
export function importLaunch(
  text: string,
  {
    root,
    projects,
    existing,
    platform,
  }: {
    root: string;
    projects: readonly ProjectRef[];
    existing: LaunchFile;
    platform: Platform;
  },
): LaunchImport {
  const json = parseJsonc(text);
  const result: LaunchImport = { configurations: [], compounds: [], skipped: [], notes: [] };
  if (!isObject(json)) return result;
  const taken = new Set([
    ...existing.configurations.map((c) => c.name),
    ...existing.compounds.map((c) => c.name),
  ]);
  const imported = new Set<string>();
  const configurations = Array.isArray(json.configurations) ? json.configurations : [];
  configurations.forEach((entry, index) => {
    if (!isObject(entry)) return;
    const raw = forPlatform(entry, platform);
    const name =
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : `Configuration ${index + 1}`;
    if (taken.has(name)) {
      result.skipped.push({ name, reason: 'exists' });
      return;
    }
    const converted = convertConfiguration(raw, name, root, projects);
    if ('skip' in converted) {
      result.skipped.push({ name, reason: converted.skip, detail: converted.detail });
      return;
    }
    // Two VS Code entries of the same name: the second one gets a number.
    const unique = uniqueName(name, [...taken, ...imported]);
    converted.configuration.name = unique;
    imported.add(unique);
    result.configurations.push(converted.configuration);
    const fields = unread(raw, READ);
    if (fields.length) result.notes.push({ name: unique, fields });
  });
  const compounds = Array.isArray(json.compounds) ? json.compounds : [];
  for (const entry of compounds) {
    if (!isObject(entry) || typeof entry.name !== 'string' || !entry.name.trim()) continue;
    const name = entry.name.trim();
    if (taken.has(name) || imported.has(name)) {
      result.skipped.push({ name, reason: 'exists' });
      continue;
    }
    const members = (Array.isArray(entry.configurations) ? entry.configurations : [])
      .map((m) =>
        typeof m === 'string' ? m : isObject(m) && typeof m.name === 'string' ? m.name : '',
      )
      .filter((m) => imported.has(m) || existing.configurations.some((c) => c.name === m));
    if (!members.length) {
      result.skipped.push({ name, reason: 'members' });
      continue;
    }
    imported.add(name);
    result.compounds.push({
      name,
      configurations: members,
      ...(entry.stopAll === false ? { stopAll: false } : {}),
    });
    const fields = unread(entry, new Set(['name', 'configurations', 'stopAll', 'presentation']));
    if (fields.length) result.notes.push({ name, fields });
  }
  return result;
}

/** The file with the imported entries added after its own. */
export const withImported = (file: LaunchFile, imported: LaunchImport): LaunchFile => ({
  ...file,
  configurations: [...file.configurations, ...imported.configurations],
  compounds: [...file.compounds, ...imported.compounds],
});

/** A value of `command` or of `args`: a string, or `{ value, quoting }`. */
const valueOf = (value: unknown): string | null =>
  typeof value === 'string'
    ? value
    : isObject(value) && typeof value.value === 'string'
      ? value.value
      : Array.isArray(value)
        ? value.filter((v) => typeof v === 'string').join(' ')
        : null;

/** Output profile from a problem matcher (`$msCompile`, `$tsc`). */
function profileOf(matcher: unknown): TaskProfile | undefined {
  const names = (Array.isArray(matcher) ? matcher : [matcher]).map((m) =>
    typeof m === 'string' ? m : isObject(m) && typeof m.base === 'string' ? m.base : '',
  );
  if (names.some((m) => m === '$msCompile')) return 'dotnet-build';
  if (names.some((m) => m.startsWith('$tsc'))) return 'tsc';
  return undefined;
}

/** Characters a shell interprets: such a command line runs through `cmd /c` or `sh -c`. */
const SHELL_SYNTAX = /&&|\|\||[|<>;&]|\$\(|`|%[A-Za-z_]+%|\$[A-Za-z_{]/;

const TASK_READ = new Set([
  'label',
  'taskName',
  'type',
  'command',
  'args',
  'options',
  'problemMatcher',
  // Display, grouping and dependencies: Baku's Tasks panel has its own.
  'group',
  'presentation',
  'detail',
  'icon',
  'isBackground',
  'hide',
  'runOptions',
]);

/**
 * Tasks of a `.vscode/tasks.json` as custom tasks of Baku, for a workspace that already has
 * `existing` ones (a task of the same name is left as it is). Throws on JSON that cannot be read.
 */
export function importTasks(
  text: string,
  {
    root,
    existing,
    platform,
  }: { root: string; existing: readonly CustomTask[]; platform: Platform },
): TasksImport {
  const json = parseJsonc(text);
  const result: TasksImport = { tasks: [], skipped: [], notes: [] };
  if (!isObject(json)) return result;
  const top = forPlatform(json, platform);
  const taken = new Set(existing.map((t) => t.name));
  const all: CustomTask[] = [...existing];
  const list = Array.isArray(top.tasks) ? top.tasks : [];
  list.forEach((entry, index) => {
    if (!isObject(entry)) return;
    const raw = forPlatform(entry, platform);
    const label =
      typeof raw.label === 'string' && raw.label.trim()
        ? raw.label.trim()
        : typeof raw.taskName === 'string' && raw.taskName.trim()
          ? raw.taskName.trim()
          : `Task ${index + 1}`;
    if (taken.has(label)) {
      result.skipped.push({ name: label, reason: 'exists' });
      return;
    }
    // Version 0.1.0: `command` and `isShellCommand` at the top, inherited by the tasks.
    const type =
      typeof raw.type === 'string'
        ? raw.type
        : top.isShellCommand === true || top.type === 'shell'
          ? 'shell'
          : 'process';
    if (type === 'npm') {
      result.skipped.push({ name: label, reason: 'npm' });
      return;
    }
    if (type !== 'shell' && type !== 'process') {
      result.skipped.push({ name: label, reason: 'type', detail: type });
      return;
    }
    const command = valueOf(raw.command ?? top.command)?.trim();
    if (!command) {
      result.skipped.push({ name: label, reason: 'command' });
      return;
    }
    const rawArgs = (Array.isArray(raw.args) ? raw.args : Array.isArray(top.args) ? top.args : [])
      .map(valueOf)
      .filter((a): a is string => a !== null);
    const options = isObject(raw.options) ? raw.options : isObject(top.options) ? top.options : {};

    const program = substitute(command, root);
    const args = rawArgs.map((a) => substitute(a, root));
    const cwdValue = typeof options.cwd === 'string' ? relativePath(options.cwd) : '';
    const env = envOf(options.env);
    const envValues = Object.values(env).map((v) => substitute(v, root));
    if (
      program === null ||
      args.some((a) => a === null) ||
      cwdValue === null ||
      envValues.some((v) => v === null)
    ) {
      result.skipped.push({ name: label, reason: 'variables' });
      return;
    }
    const resolvedEnv = Object.fromEntries(
      Object.keys(env).map((name, i) => [name, envValues[i] as string]),
    );

    let finalProgram = program;
    let finalArgs = args as string[];
    if (type === 'shell') {
      const line = finalArgs.length ? `${program} ${formatArgs(finalArgs)}` : program;
      if (SHELL_SYNTAX.test(line)) {
        finalProgram = platform === 'windows' ? 'cmd' : 'sh';
        finalArgs = platform === 'windows' ? ['/d', '/s', '/c', line] : ['-c', line];
      } else if (!finalArgs.length) {
        const words = parseArgs(program);
        finalProgram = words[0] ?? program;
        finalArgs = words.slice(1);
      }
    }
    const task: CustomTask = {
      id: newTaskId(label, all),
      name: label,
      command: finalProgram,
      args: finalArgs,
      cwd: cwdValue,
      env: resolvedEnv,
    };
    const profile = profileOf(raw.problemMatcher);
    if (profile) task.profile = profile;
    all.push(task);
    taken.add(label);
    result.tasks.push(task);
    const fields = unread(raw, TASK_READ);
    if (fields.length) result.notes.push({ name: label, fields });
  });
  return result;
}

/** Platform of the machine, for the `windows` / `osx` / `linux` sections. */
export function currentPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'linux';
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    navigator.userAgent;
  if (/win/i.test(platform)) return 'windows';
  if (/mac|iphone|ipad/i.test(platform)) return 'mac';
  return 'linux';
}
