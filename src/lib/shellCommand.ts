/*
 * A command typed in an integrated terminal (`arduino-cli debug`, E-M4b): its program and
 * arguments quoted for the shell that reads them, so that paths with spaces or quotes pass
 * whole. PowerShell needs `&` to run a quoted program; cmd only knows double quotes.
 */
import type { ShellKind } from './types';

const posix = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
const fish = (value: string) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
const powershell = (value: string) => `'${value.replaceAll("'", "''")}'`;
const cmd = (value: string) => `"${value.replaceAll('"', '""')}"`;

/** The command line of `program` and `args` for a shell of this kind. */
export function commandLine(kind: ShellKind, program: string, args: readonly string[]): string {
  switch (kind) {
    case 'cmd':
      return [program, ...args].map(cmd).join(' ');
    case 'pwsh':
    case 'windows-powershell':
      return `& ${[program, ...args].map(powershell).join(' ')}`;
    case 'fish':
      return [program, ...args].map(fish).join(' ');
    default:
      return [program, ...args].map(posix).join(' ');
  }
}
