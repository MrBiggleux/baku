import type { Messages } from '../../index';

/** Settings › Prerequisites: the tools Baku and the projects need. */
export const prerequisites: Messages['prerequisites'] = {
  intro:
    'The tools Baku and your projects need on this machine. Those the open workspace uses come first.',
  check: 'Check again',
  checking: 'Checking…',
  needed: 'needed by this project',
  states: { ok: 'installed', old: 'version too old', missing: 'missing' },
  minimum: 'version {version} or newer needed',
  bundled: 'installed with {name}',
  sdks: 'Installed SDKs: {versions}',
  install: 'Install',
  update: 'Update',
  copy: 'Copy the command',
  copied: 'Command copied: paste it in a terminal (administrator rights needed)',
  docs: 'Documentation of {name}',
  channel: 'Install: {name}',
  installed: '{name} is installed',
  downloaded: 'Tools downloaded by Baku',
  downloadedHint:
    'Language servers and debuggers: Baku downloads and checks them itself on first use.',
  toolInstalled: 'downloaded',
  toolLater: 'downloaded on first use ({size})',
  planned: 'Rust and C/C++',
  plannedHint:
    'Cargo and CMake projects in the Tasks panel, the machine’s rust-analyzer and clangd for the editor (ADR 0020). Debugging (CodeLLDB) comes next.',
  purpose: {
    dotnet: 'Build, run and debug .NET projects; C# scratches, Entity Framework, templates',
    node: 'JavaScript and TypeScript projects (Angular, React, AngularJS), web language servers',
    npm: 'Scripts and dependencies of npm projects',
    pnpm: 'Projects whose dependencies pnpm manages (pnpm-lock.yaml)',
    yarn: 'Projects whose dependencies Yarn manages (yarn.lock)',
    git: 'History, file states and the hand-off to Gitsune',
    'dotnet-t4': 'Generate the T4 templates (.tt) on save and before the build',
    'dotnet-ef': 'Migrations and database updates (Entity Framework manager)',
    docker: 'Containers and databases of .NET Aspire applications',
    'arduino-cli': 'Verify and upload Arduino sketches (installed by Baku)',
    'iis-express': 'Run classic ASP.NET applications (MVC 5, Web Forms)',
    cargo: 'Rust projects: build, test, run (cargo)',
    cmake: 'C/C++ CMake projects: configure, build, test',
    cpp: 'C/C++ compiler: Clang, GCC or MSVC',
    'rust-analyzer': 'Rust completion, navigation and diagnostics (rustup component)',
    clangd: 'C/C++ completion, navigation and diagnostics (LLVM)',
    wsl: 'Run projects in a Linux distribution on Windows',
  },
};
