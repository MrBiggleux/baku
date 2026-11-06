// .NET Aspire at run time, from what Baku can see without the dashboard's gRPC service: the
// AppHost's console output (its version, the dashboard's address with its login token, started
// or not, a container runtime missing) and the machine's processes (which project resource
// runs, under which pid, for "Attach the debugger"). Pure and tested (runtime.test.ts).
import type { OutputEntry, ProcessInfo } from '../types';

export type AppHostPhase = 'starting' | 'started' | 'stopped' | 'failed';

export interface AppHostRun {
  phase: AppHostPhase;
  /** `9.5.1+…` printed at start. */
  version?: string;
  /** Address of the dashboard with its login token (`…/login?t=…`), or its plain address. */
  dashboard?: string;
  /** No container runtime (Docker, Podman) answers: containers and databases cannot start. */
  noContainerRuntime: boolean;
}

/** Lines read for the markers: they come in the first lines of the AppHost. */
const HEAD = 400;

/** Is this output an AppHost's? (its first lines.) */
export const isAppHostOutput = (lines: readonly OutputEntry[]) =>
  lines
    .slice(0, HEAD)
    .some((l) =>
      /Aspire\.Hosting\.DistributedApplication|Distributed application start/.test(l.text),
    );

/** What the AppHost's output says; `running`: its process is still alive. */
export function appHostRun(lines: readonly OutputEntry[], running: boolean): AppHostRun {
  const run: AppHostRun = { phase: running ? 'starting' : 'stopped', noContainerRuntime: false };
  let listening: string | undefined;
  for (const line of lines.slice(0, HEAD)) {
    const text = line.text;
    run.version ??= /Aspire version:\s*(\S+)/.exec(text)?.[1];
    const login = /Login to the dashboard at\s+(https?:\/\/\S+)/i.exec(text)?.[1];
    if (login) run.dashboard = login;
    listening ??= /Now listening on:\s*(https?:\/\/\S+)/.exec(text)?.[1];
    if (/Distributed application started/.test(text) && running) run.phase = 'started';
    if (
      /container runtime\b.*\b(could not be found|was not found|is not running|appears to be unhealthy|isn't running)/i.test(
        text,
      )
    )
      run.noContainerRuntime = true;
  }
  run.dashboard ??= listening;
  if (
    !running &&
    lines.slice(-HEAD).some((l) => l.level === 'FATAL' || /Unhandled exception/.test(l.text))
  )
    run.phase = 'failed';
  return run;
}

/** The dashboard's login address printed by an AppHost (`…/login?t=…`), if any yet. */
export function dashboardLogin(lines: readonly OutputEntry[]): string | null {
  for (const line of lines.slice(0, HEAD)) {
    const login = /Login to the dashboard at\s+(https?:\/\/\S+)/i.exec(line.text)?.[1];
    if (login) return login;
  }
  return null;
}

/** The names a project's process can show: `Contoso.Shop.Api`, `Contoso.Shop.Api.dll`. */
const processNames = (assembly: string) => [
  assembly.toLowerCase(),
  `${assembly}.exe`.toLowerCase(),
  `${assembly}.dll`.toLowerCase(),
];

/**
 * The processes of a project resource (its assembly run by the apphost or by `dotnet`), the
 * user's own only, the most recent pid first (replicas give several).
 */
export function processesOf(assembly: string, processes: readonly ProcessInfo[]): ProcessInfo[] {
  const names = processNames(assembly);
  const file = (path: string) => path.replace(/\\/g, '/').split('/').pop()!.toLowerCase();
  return processes
    .filter((p) => {
      if (!p.mine) return false;
      if (names.includes(p.name.toLowerCase())) return true;
      // `dotnet …/Contoso.Shop.Api.dll`, `"C:\…\Contoso.Shop.Api.exe" --urls …`
      const words = p.commandLine.match(/"[^"]+"|\S+/g) ?? [];
      return words.slice(0, 3).some((w) => names.includes(file(w.replace(/"/g, ''))));
    })
    .sort((a, b) => b.pid - a.pid);
}
