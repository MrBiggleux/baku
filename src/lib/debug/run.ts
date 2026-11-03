// "Run without debugging" (issue #73): what the debugger would launch, started as a plain
// process instead (an Output channel per program, the process tree stopped from the toolbar,
// `baku_core::process::lifetime`). Pure functions, tested in run.test.ts.
import type { DebugConfig, ProcessSpec } from '../types';
import { isBrowser } from './configurations';

/** Output channel of a program run without debugging. */
export const RUN_CHANNEL = 'run';

/**
 * The process of a launch configuration, or `null` for what is not run as a process: an
 * attach, a browser (its page is opened in the system's browser instead). `dotnet`: the .NET
 * host that starts an `.dll` (an apphost or a .NET Framework `.exe` is started itself).
 */
export function runSpec(config: DebugConfig, dotnet: string): ProcessSpec | null {
  if (config.request === 'attach' || isBrowser(config.type)) return null;
  const cwd = config.cwd ?? '';
  const env = { ...config.env };
  if ((config.type ?? 'dotnet') === 'dotnet') {
    const program = config.program ?? '';
    if (!program) return null;
    return /\.dll$/i.test(program)
      ? { program: dotnet, args: [program, ...(config.args ?? [])], cwd, env }
      : { program, args: [...(config.args ?? [])], cwd, env };
  }
  // Node.js: a script, or a runtime such as `npm run start`; colours kept on the pipe.
  const args = [
    ...(config.runtimeArgs ?? []),
    ...(config.program ? [config.program] : []),
    ...(config.args ?? []),
  ];
  if (!config.runtimeExecutable && !config.program) return null;
  return {
    program: config.runtimeExecutable || 'node',
    args,
    cwd,
    env: { FORCE_COLOR: '1', ...env },
    ...(config.runtimeExecutable ? { profile: 'npm' } : {}),
  };
}
