// Tasks of a workspace (issue #22): keys, command lines of the npm scripts and custom tasks,
// and the text fields of the task editor. Pure functions, tested in tasks.test.ts.
import type { CustomTask, PackageTasks, ProcessSpec } from './types';

/** Output profiles of the kit offered for a custom task (`bestiaire-logparse` build profiles). */
export const TASK_PROFILES = ['raw', 'npm', 'tsc', 'dotnet-build'] as const;
export type TaskProfile = (typeof TASK_PROFILES)[number];

/** Key of a script in the output channels: one channel per task and tab. */
export const scriptKey = (pkg: PackageTasks, script: string) => `npm:${pkg.path}:${script}`;
export const customKey = (task: CustomTask) => `custom:${task.id}`;

/** Absolute folder of a path relative to the root (`''`: the root), `/` separators. */
export function joinPath(root: string, relative: string): string {
  const rest = relative.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!rest) return root;
  return `${root.replace(/[\\/]+$/, '')}/${rest}`;
}

/** Profile of a command: npm / Angular CLI, the TypeScript compiler, dotnet; raw otherwise. */
export function guessProfile(commandLine: string): TaskProfile {
  const words = commandLine.trim().split(/\s+/);
  const program = (words[0] ?? '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.(exe|cmd|bat)$/i, '')
    .toLowerCase();
  if (program === 'tsc' || (program === 'npx' && words[1] === 'tsc')) return 'tsc';
  if (['npm', 'pnpm', 'yarn', 'npx', 'ng', 'node', 'bun'].includes(program)) return 'npm';
  if (program === 'dotnet' || program === 'msbuild') return 'dotnet-build';
  return 'raw';
}

/**
 * Command of an npm script: `<manager> run <script>` in the folder of its package.json.
 * `FORCE_COLOR`: the tools (chalk, Angular CLI) keep their colours although the output is a
 * pipe, not a terminal.
 */
export function scriptSpec(root: string, pkg: PackageTasks, script: string): ProcessSpec {
  const command = pkg.scripts.find((s) => s.name === script)?.command ?? '';
  return {
    program: pkg.manager,
    args: ['run', script],
    cwd: joinPath(root, pkg.dir),
    env: { FORCE_COLOR: '1' },
    profile: guessProfile(command) === 'tsc' ? 'tsc' : 'npm',
  };
}

export function customSpec(root: string, task: CustomTask): ProcessSpec {
  return {
    program: task.command.trim(),
    args: task.args,
    cwd: joinPath(root, task.cwd),
    env: { FORCE_COLOR: '1', ...task.env },
    profile: task.profile ?? guessProfile(task.command),
  };
}

/**
 * Arguments typed on one line: separated by spaces, `"…"` or `'…'` keep the spaces (quotes
 * removed), `\"` inside double quotes is a quote.
 */
export function parseArgs(line: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (c === quote) quote = null;
      else current += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      started = true;
    } else if (/\s/.test(c)) {
      if (started) args.push(current);
      current = '';
      started = false;
    } else {
      current += c;
      started = true;
    }
  }
  if (started) args.push(current);
  return args;
}

/** Arguments back on one line, quoted when they contain spaces or quotes. */
export const formatArgs = (args: readonly string[]) =>
  args.map((a) => (a === '' || /[\s"']/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');

/** `NAME=value` lines; blank lines and lines without a name are ignored. */
export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const equal = line.indexOf('=');
    if (equal <= 0) continue;
    env[line.slice(0, equal).trim()] = line.slice(equal + 1);
  }
  return env;
}

export const formatEnv = (env: Readonly<Record<string, string>>) =>
  Object.entries(env)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');

/** New id of a custom task, unique in the list. */
export function newTaskId(name: string, tasks: readonly CustomTask[]): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'task';
  const taken = new Set(tasks.map((t) => t.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
