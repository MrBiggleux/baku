// Settings › Prerequisites: the tools Baku and the projects need, what each one is for, the
// minimum version, how it installs on each system (a package manager command run in the Output
// panel, or, when it needs administrator rights, copied for a terminal), and which ones the
// open workspace needs. Pure and tested (prerequisites.test.ts).
import type { PrerequisiteProbe } from './types';

export type Platform = 'windows' | 'macos' | 'linux';
export type PrerequisiteId = PrerequisiteProbe['id'] | 'arduino-cli';

/** How a tool installs: a command run by Baku, one to paste in a terminal, or a page. */
export type InstallStep =
  | { kind: 'run'; program: string; args: string[] }
  | { kind: 'terminal'; command: string }
  | { kind: 'link'; url: string }
  | { kind: 'baku' };

export interface PrerequisiteDef {
  id: PrerequisiteId;
  /** Shown as is (product names are not translated). */
  name: string;
  minimum?: string;
  /** Systems it exists on (all when absent). */
  platforms?: Platform[];
  /** Comes with another tool (npm with Node.js): no install of its own. */
  bundledWith?: PrerequisiteId;
  install: Partial<Record<Platform, InstallStep>>;
  update?: Partial<Record<Platform, InstallStep>>;
  docs: string;
  /** Rust and C/C++ (ADR 0020): listed apart, never "needed by this project". */
  planned?: boolean;
}

const winget = (id: string): InstallStep => ({
  kind: 'run',
  program: 'winget',
  args: ['install', '--id', id, '-e', '--accept-package-agreements', '--accept-source-agreements'],
});
const wingetUpgrade = (id: string): InstallStep => ({
  kind: 'run',
  program: 'winget',
  args: ['upgrade', '--id', id, '-e', '--accept-package-agreements', '--accept-source-agreements'],
});
const brew = (...args: string[]): InstallStep => ({
  kind: 'run',
  program: 'brew',
  args: ['install', ...args],
});
const sudo = (command: string): InstallStep => ({ kind: 'terminal', command });
const npmGlobal = (name: string): InstallStep => ({
  kind: 'run',
  program: 'npm',
  args: ['install', '--global', `${name}@latest`],
});
const everywhere = (step: InstallStep): Record<Platform, InstallStep> => ({
  windows: step,
  macos: step,
  linux: step,
});

export const PREREQUISITES: readonly PrerequisiteDef[] = [
  {
    id: 'dotnet',
    name: '.NET SDK',
    minimum: '8.0.100',
    install: {
      windows: winget('Microsoft.DotNet.SDK.10'),
      macos: brew('--cask', 'dotnet-sdk'),
      linux: sudo('sudo apt-get install -y dotnet-sdk-10.0'),
    },
    update: {
      windows: wingetUpgrade('Microsoft.DotNet.SDK.10'),
      macos: { kind: 'run', program: 'brew', args: ['upgrade', '--cask', 'dotnet-sdk'] },
    },
    docs: 'https://dotnet.microsoft.com/download',
  },
  {
    id: 'node',
    name: 'Node.js',
    minimum: '18.0.0',
    install: {
      windows: winget('OpenJS.NodeJS.LTS'),
      macos: brew('node'),
      linux: sudo('sudo apt-get install -y nodejs npm'),
    },
    update: {
      windows: wingetUpgrade('OpenJS.NodeJS.LTS'),
      macos: { kind: 'run', program: 'brew', args: ['upgrade', 'node'] },
    },
    docs: 'https://nodejs.org/en/download',
  },
  {
    id: 'npm',
    name: 'npm',
    bundledWith: 'node',
    install: {},
    update: everywhere(npmGlobal('npm')),
    docs: 'https://docs.npmjs.com/',
  },
  {
    id: 'pnpm',
    name: 'pnpm',
    install: everywhere(npmGlobal('pnpm')),
    update: everywhere(npmGlobal('pnpm')),
    docs: 'https://pnpm.io/installation',
  },
  {
    id: 'yarn',
    name: 'Yarn',
    install: everywhere(npmGlobal('yarn')),
    update: everywhere(npmGlobal('yarn')),
    docs: 'https://yarnpkg.com/getting-started/install',
  },
  {
    id: 'git',
    name: 'Git',
    install: {
      windows: winget('Git.Git'),
      macos: brew('git'),
      linux: sudo('sudo apt-get install -y git'),
    },
    update: {
      windows: wingetUpgrade('Git.Git'),
      macos: { kind: 'run', program: 'brew', args: ['upgrade', 'git'] },
    },
    docs: 'https://git-scm.com/downloads',
  },
  {
    id: 'dotnet-ef',
    name: 'dotnet-ef',
    install: everywhere({
      kind: 'run',
      program: 'dotnet',
      args: ['tool', 'install', '--global', 'dotnet-ef'],
    }),
    update: everywhere({
      kind: 'run',
      program: 'dotnet',
      args: ['tool', 'update', '--global', 'dotnet-ef'],
    }),
    docs: 'https://learn.microsoft.com/ef/core/cli/dotnet',
  },
  {
    id: 'dotnet-t4',
    name: 'dotnet-t4 (T4)',
    install: everywhere({
      kind: 'run',
      program: 'dotnet',
      args: ['tool', 'install', '--global', 'dotnet-t4'],
    }),
    update: everywhere({
      kind: 'run',
      program: 'dotnet',
      args: ['tool', 'update', '--global', 'dotnet-t4'],
    }),
    docs: 'https://github.com/mono/t4',
  },
  {
    id: 'docker',
    name: 'Docker',
    install: {
      windows: winget('Docker.DockerDesktop'),
      macos: brew('--cask', 'docker'),
      linux: sudo('sudo apt-get install -y docker.io && sudo usermod -aG docker $USER'),
    },
    docs: 'https://docs.docker.com/get-docker/',
  },
  {
    id: 'arduino-cli',
    name: 'Arduino CLI',
    install: everywhere({ kind: 'baku' }),
    docs: 'https://arduino.github.io/arduino-cli/',
  },
  {
    id: 'iis-express',
    name: 'IIS Express',
    platforms: ['windows'],
    install: {
      windows: { kind: 'link', url: 'https://www.microsoft.com/download/details.aspx?id=48264' },
    },
    docs: 'https://learn.microsoft.com/iis/extensions/introduction-to-iis-express/iis-express-overview',
  },
  {
    id: 'wsl',
    name: 'WSL',
    platforms: ['windows'],
    install: { windows: sudo('wsl --install') },
    docs: 'https://learn.microsoft.com/windows/wsl/install',
  },
  {
    id: 'cargo',
    name: 'Rust (rustup, cargo)',
    planned: true,
    install: {
      windows: winget('Rustlang.Rustup'),
      macos: brew('rustup'),
      linux: sudo("curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"),
    },
    update: everywhere({ kind: 'run', program: 'rustup', args: ['update'] }),
    docs: 'https://www.rust-lang.org/tools/install',
  },
  {
    id: 'cmake',
    name: 'CMake',
    planned: true,
    install: {
      windows: winget('Kitware.CMake'),
      macos: brew('cmake'),
      linux: sudo('sudo apt-get install -y cmake ninja-build'),
    },
    docs: 'https://cmake.org/download/',
  },
  {
    id: 'cpp',
    name: 'C/C++ (Clang, GCC, MSVC)',
    planned: true,
    install: {
      windows: winget('LLVM.LLVM'),
      macos: sudo('xcode-select --install'),
      linux: sudo('sudo apt-get install -y build-essential clang'),
    },
    docs: 'https://clang.llvm.org/get_started.html',
  },
  {
    // rustup's component, matched to the toolchain (ADR 0020: nothing downloaded by Baku).
    id: 'rust-analyzer',
    name: 'rust-analyzer',
    planned: true,
    install: everywhere({
      kind: 'run',
      program: 'rustup',
      args: ['component', 'add', 'rust-analyzer'],
    }),
    docs: 'https://rust-analyzer.github.io/book/rust_analyzer_binary.html',
  },
  {
    id: 'clangd',
    name: 'clangd',
    planned: true,
    install: {
      windows: winget('LLVM.LLVM'),
      macos: brew('llvm'),
      linux: sudo('sudo apt-get install -y clangd'),
    },
    docs: 'https://clangd.llvm.org/installation',
  },
];

/** `1.2.3` against `1.10.0`: -1, 0 or 1 (missing parts are 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((p) => parseInt(p, 10) || 0);
  const pb = b.split(/[.-]/).map((p) => parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export type PrerequisiteState = 'ok' | 'old' | 'missing';

/** Found and recent enough, too old, or missing (the newest of several SDKs counts). */
export function stateOf(
  def: PrerequisiteDef,
  probe: PrerequisiteProbe | undefined,
): PrerequisiteState {
  if (!probe?.found) return 'missing';
  const versions = [probe.version, ...(probe.versions ?? [])].filter(Boolean) as string[];
  if (!def.minimum || !versions.length) return 'ok';
  return versions.some((v) => compareVersions(v, def.minimum!) >= 0) ? 'ok' : 'old';
}

/** What the workspace has, for the tools it needs. */
export interface WorkspaceTraits {
  dotnet: boolean;
  packageJson: boolean;
  pnpmLock: boolean;
  yarnLock: boolean;
  efCore: boolean;
  aspire: boolean;
  legacyWeb: boolean;
  sketch: boolean;
}

/** The tools the open workspace needs. */
export function requiredBy(traits: WorkspaceTraits): Set<PrerequisiteId> {
  const needed = new Set<PrerequisiteId>(['git']);
  if (traits.dotnet) needed.add('dotnet');
  if (traits.packageJson)
    needed.add('node').add(traits.pnpmLock ? 'pnpm' : traits.yarnLock ? 'yarn' : 'npm');
  if (traits.efCore) needed.add('dotnet-ef');
  if (traits.aspire) needed.add('docker');
  if (traits.legacyWeb) needed.add('iis-express');
  if (traits.sketch) needed.add('arduino-cli');
  return needed;
}

/** The text of a step to show or copy (`winget install --id …`). */
export const commandText = (step: InstallStep) =>
  step.kind === 'run'
    ? [step.program, ...step.args].join(' ')
    : step.kind === 'terminal'
      ? step.command
      : '';

/** The system the UI runs on. */
export function currentPlatform(
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): Platform {
  return /Windows/i.test(userAgent) ? 'windows' : /Mac/i.test(userAgent) ? 'macos' : 'linux';
}
