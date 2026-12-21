// Launch configurations of a workspace (issue #43): `.baku/launch.json`, read and written by
// the engine (`baku_core::dap::configurations`), turned here into what the engine starts.
//
// - A configuration is a .NET project (built first, launched with its launch profile, as the
//   startup project is), a Node.js program (a script, an npm script, or an attach to an
//   inspector port), or a browser (Chrome, Edge) opened on a dev server's URL, with source maps
//   resolved by js-debug against `webRoot`, or a sketch on a board (E-M4): compiled for its
//   board, then written to it and debugged through a probe by probe-rs.
// - A compound configuration starts several of them together (an ASP.NET API, `ng serve`,
//   the browser): stopped together, and the browser waits for its dev server to answer.
// - Which files' breakpoints a session gets, and its exception filters, depend on its adapter.
//
// Pure functions, tested in configurations.test.ts.
import { parseArgs } from '../tasks';
import type {
  CompoundConfiguration,
  DebugConfig,
  DebugType,
  LaunchConfiguration,
  LaunchFile,
} from '../types';
import { resolveIn } from './launch';

export const DEBUG_TYPES: readonly DebugType[] = ['dotnet', 'node', 'chrome', 'msedge', 'arduino'];

export const EMPTY_LAUNCH_FILE: LaunchFile = { version: 1, configurations: [], compounds: [] };

/** Debugged by vscode-js-debug. */
export const isJs = (type: DebugType | undefined) =>
  type === 'node' || type === 'chrome' || type === 'msedge';
export const isBrowser = (type: DebugType | undefined) => type === 'chrome' || type === 'msedge';

/** What F5 starts: the startup project, the title bar's sketch, or an entry of `launch.json`. */
export type LaunchKey = 'startup' | 'sketch' | `config:${string}` | `compound:${string}`;

export const configKey = (name: string): LaunchKey => `config:${name}`;
export const compoundKey = (name: string): LaunchKey => `compound:${name}`;

/** The configurations an entry starts, in order (none: it no longer exists). */
export function membersOf(file: LaunchFile, key: LaunchKey): LaunchConfiguration[] {
  if (key.startsWith('config:')) {
    const found = file.configurations.find((c) => c.name === key.slice('config:'.length));
    return found ? [found] : [];
  }
  if (key.startsWith('compound:')) {
    const compound = file.compounds.find((c) => c.name === key.slice('compound:'.length));
    return (compound?.configurations ?? []).flatMap((name) => {
      const found = file.configurations.find((c) => c.name === name);
      return found ? [found] : [];
    });
  }
  return [];
}

/** The compound of an entry, if it is one. */
export function compoundOf(file: LaunchFile, key: LaunchKey): CompoundConfiguration | null {
  if (!key.startsWith('compound:')) return null;
  return file.compounds.find((c) => c.name === key.slice('compound:'.length)) ?? null;
}

/** Files whose breakpoints a session receives: its adapter's languages. */
export function handles(type: DebugType, path: string): boolean {
  if (isJs(type)) return /\.([mc]?[jt]sx?|vue|svelte|html?)$/i.test(path);
  if (type === 'arduino') return /\.(ino|pde|c|cc|cpp|cxx|h|hh|hpp|hxx|s)$/i.test(path);
  return /\.(cs|csx|fs|fsx|vb|cshtml|razor)$/i.test(path);
}

/**
 * What the engine starts for a Node.js or browser configuration (paths made absolute against
 * the workspace root). Breakpoints and exception filters are added by the caller.
 * `waitForServer`: a browser of a compound that also launches its dev server.
 */
export function jsConfig(
  configuration: LaunchConfiguration,
  root: string,
  waitForServer = false,
): Omit<DebugConfig, 'breakpoints' | 'functionBreakpoints' | 'exceptionFilters'> {
  const cwd = configuration.cwd ? resolveIn(root, configuration.cwd) : root;
  const request = configuration.request ?? 'launch';
  const base = {
    name: configuration.name,
    type: configuration.type,
    request,
    cwd,
    env: { ...configuration.env },
    workspaceFolder: root,
    justMyCode: true,
    stopAtEntry: !!configuration.stopAtEntry,
    ...(configuration.runtimeExecutable
      ? { runtimeExecutable: configuration.runtimeExecutable }
      : {}),
    ...(configuration.runtimeArgs?.length ? { runtimeArgs: [...configuration.runtimeArgs] } : {}),
  };
  if (request === 'attach')
    return {
      ...base,
      ...(configuration.port ? { port: configuration.port } : {}),
      ...(configuration.address ? { address: configuration.address } : {}),
      ...(configuration.url ? { url: configuration.url } : {}),
      ...(isBrowser(configuration.type)
        ? { webRoot: configuration.webRoot ? resolveIn(root, configuration.webRoot) : cwd }
        : {}),
    };
  if (isBrowser(configuration.type))
    return {
      ...base,
      url: configuration.url ?? 'http://localhost:4200',
      webRoot: configuration.webRoot ? resolveIn(root, configuration.webRoot) : cwd,
      waitForServer,
    };
  if (configuration.npmScript)
    return {
      ...base,
      program: '',
      runtimeExecutable: configuration.runtimeExecutable || 'npm',
      runtimeArgs: [
        'run',
        configuration.npmScript,
        ...(configuration.args?.length ? ['--', ...configuration.args] : []),
      ],
    };
  return {
    ...base,
    program: configuration.program ? resolveIn(root, configuration.program) : '',
    args: [...(configuration.args ?? [])],
  };
}

/** A sketch of the workspace and its board, as the title bar resolves them (E-M4). */
export interface SketchTarget {
  /** The sketch folder (absolute). */
  dir: string;
  fqbn: string;
}

/**
 * What the engine starts for a sketch (E-M4): probe-rs, with the ELF and the chip read by the
 * engine from `arduino-cli debug --info` unless the configuration names them. Breakpoints are
 * added by the caller.
 */
export function arduinoConfig(
  configuration: LaunchConfiguration,
  root: string,
  sketch: SketchTarget,
): Omit<DebugConfig, 'breakpoints' | 'functionBreakpoints' | 'exceptionFilters'> {
  return {
    name: configuration.name,
    type: 'arduino',
    request: configuration.request ?? 'launch',
    program: configuration.program ? resolveIn(root, configuration.program) : '',
    cwd: sketch.dir,
    env: { ...configuration.env },
    sketch: sketch.dir,
    fqbn: sketch.fqbn,
    stopAtEntry: !!configuration.stopAtEntry,
    justMyCode: false,
    ...(configuration.chip?.trim() ? { chip: configuration.chip.trim() } : {}),
    ...(configuration.probe?.trim() ? { probe: configuration.probe.trim() } : {}),
    ...(configuration.speed ? { speed: configuration.speed } : {}),
    ...(configuration.connectUnderReset ? { connectUnderReset: true } : {}),
  };
}

/** The browser of a compound waits for its server when the compound also launches one. */
export function waitsForServer(
  configuration: LaunchConfiguration,
  members: readonly LaunchConfiguration[],
) {
  return (
    isBrowser(configuration.type) &&
    (configuration.request ?? 'launch') === 'launch' &&
    members.some((m) => m !== configuration && !isBrowser(m.type))
  );
}

/** What is wrong with a file before it is saved (none: it can be). */
export type LaunchProblem =
  | { kind: 'noName'; index: number }
  | { kind: 'duplicate'; name: string }
  | { kind: 'missing'; name: string; field: 'project' | 'program' | 'url' | 'port' }
  | { kind: 'emptyCompound'; name: string }
  | { kind: 'unknownMember'; name: string; member: string };

export function problemsOf(file: LaunchFile): LaunchProblem[] {
  const out: LaunchProblem[] = [];
  const seen = new Set<string>();
  const names = [...file.configurations.map((c) => c.name), ...file.compounds.map((c) => c.name)];
  names.forEach((name, index) => {
    const trimmed = name.trim();
    if (!trimmed) out.push({ kind: 'noName', index });
    else if (seen.has(trimmed)) out.push({ kind: 'duplicate', name: trimmed });
    seen.add(trimmed);
  });
  for (const c of file.configurations) {
    const attach = (c.request ?? 'launch') === 'attach';
    if (c.type === 'dotnet' && !c.project?.trim())
      out.push({ kind: 'missing', name: c.name, field: 'project' });
    else if (c.type === 'node' && !attach && !c.program?.trim() && !c.npmScript?.trim())
      out.push({ kind: 'missing', name: c.name, field: 'program' });
    else if (isBrowser(c.type) && !attach && !c.url?.trim())
      out.push({ kind: 'missing', name: c.name, field: 'url' });
    else if (isJs(c.type) && attach && !c.port)
      out.push({ kind: 'missing', name: c.name, field: 'port' });
  }
  const configurations = new Set(file.configurations.map((c) => c.name));
  for (const compound of file.compounds) {
    if (!compound.configurations.length) out.push({ kind: 'emptyCompound', name: compound.name });
    for (const member of compound.configurations)
      if (!configurations.has(member))
        out.push({ kind: 'unknownMember', name: compound.name, member });
  }
  return out;
}

/** `base`, else `base 2`, `base 3`… so that it is not in `names`. */
export function uniqueName(base: string, names: Iterable<string>): string {
  const taken = new Set(names);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** A new configuration of a type, with the usual values (`ng serve`, its port 4200). */
export function newConfiguration(
  type: DebugType,
  names: Iterable<string>,
  defaults: { project?: string; cwd?: string; sketch?: string; sketchName?: string } = {},
): LaunchConfiguration {
  const base: Record<DebugType, Omit<LaunchConfiguration, 'name'> & { name: string }> = {
    dotnet: { name: '.NET', type, ...(defaults.project ? { project: defaults.project } : {}) },
    node: {
      name: 'npm start',
      type,
      npmScript: 'start',
      ...(defaults.cwd ? { cwd: defaults.cwd } : {}),
    },
    chrome: {
      name: 'Chrome',
      type,
      url: 'http://localhost:4200',
      ...(defaults.cwd ? { webRoot: defaults.cwd } : {}),
    },
    msedge: {
      name: 'Edge',
      type,
      url: 'http://localhost:4200',
      ...(defaults.cwd ? { webRoot: defaults.cwd } : {}),
    },
    arduino: {
      name: defaults.sketchName ?? defaults.sketch ?? 'Sketch',
      type,
      ...(defaults.sketch ? { sketch: defaults.sketch } : {}),
    },
  };
  const configuration = base[type];
  return { ...configuration, name: uniqueName(configuration.name, names) };
}

/** A configuration changed to another type or request: the fields that no longer apply go. */
export function retyped(
  configuration: LaunchConfiguration,
  type: DebugType,
  request: 'launch' | 'attach',
): LaunchConfiguration {
  const keep: LaunchConfiguration = {
    name: configuration.name,
    type,
    ...(request === 'attach' ? { request } : {}),
    ...(configuration.cwd ? { cwd: configuration.cwd } : {}),
    ...(configuration.env && Object.keys(configuration.env).length
      ? { env: configuration.env }
      : {}),
  };
  if (type === 'dotnet')
    return {
      ...keep,
      request: undefined,
      project: configuration.project,
      profile: configuration.profile,
    };
  if (type === 'arduino')
    return {
      ...keep,
      ...(configuration.sketch ? { sketch: configuration.sketch } : {}),
      ...(configuration.fqbn ? { fqbn: configuration.fqbn } : {}),
      ...(configuration.chip ? { chip: configuration.chip } : {}),
      ...(configuration.probe ? { probe: configuration.probe } : {}),
      ...(configuration.speed ? { speed: configuration.speed } : {}),
      ...(configuration.connectUnderReset ? { connectUnderReset: true } : {}),
    };
  if (request === 'attach')
    return {
      ...keep,
      port: configuration.port ?? (type === 'node' ? 9229 : 9222),
      ...(configuration.address ? { address: configuration.address } : {}),
    };
  if (isBrowser(type))
    return {
      ...keep,
      url: configuration.url ?? 'http://localhost:4200',
      ...(configuration.webRoot ? { webRoot: configuration.webRoot } : {}),
    };
  return {
    ...keep,
    ...(configuration.program ? { program: configuration.program } : {}),
    ...(configuration.npmScript || !configuration.program
      ? { npmScript: configuration.npmScript ?? 'start' }
      : {}),
    ...(configuration.args?.length ? { args: configuration.args } : {}),
  };
}

/** A file renamed a configuration: the compounds follow. */
export function renameConfiguration(file: LaunchFile, from: string, to: string): LaunchFile {
  return {
    ...file,
    configurations: file.configurations.map((c) => (c.name === from ? { ...c, name: to } : c)),
    compounds: file.compounds.map((compound) => ({
      ...compound,
      configurations: compound.configurations.map((name) => (name === from ? to : name)),
    })),
  };
}

/** The file without its empty values (`undefined`, empty texts and lists), as it is saved. */
export function cleaned(file: LaunchFile): LaunchFile {
  const clean = (c: LaunchConfiguration): LaunchConfiguration => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(c)) {
      if (value === undefined || value === '' || value === null) continue;
      if (Array.isArray(value) && !value.length) continue;
      if (typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length)
        continue;
      if (key === 'request' && value === 'launch') continue;
      if ((key === 'stopAtEntry' || key === 'connectUnderReset') && value === false) continue;
      out[key] = value;
    }
    return out as unknown as LaunchConfiguration;
  };
  return {
    version: 1,
    configurations: file.configurations.map(clean),
    compounds: file.compounds.map((c) => ({
      name: c.name,
      configurations: c.configurations,
      ...(c.stopAll === false ? { stopAll: false } : {}),
    })),
  };
}

/** `NAME=value` lines of the editor ↔ environment variables. */
export function envText(env: Record<string, string> | undefined): string {
  return Object.entries(env ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const index = line.indexOf('=');
    const name = (index < 0 ? line : line.slice(0, index)).trim();
    if (name) out[name] = index < 0 ? '' : line.slice(index + 1);
  }
  return out;
}

/** Arguments of the editor (one command line) ↔ list. */
export const argsText = (args: readonly string[] | undefined) =>
  (args ?? []).map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
export const parseArgsText = (text: string) => parseArgs(text);
