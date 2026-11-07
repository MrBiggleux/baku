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
  planned: 'Planned support: Rust and C/C++',
  plannedHint:
    'Baku already detects them; their support (Cargo and CMake projects, rust-analyzer, clangd, CodeLLDB) is planned (ADR 0020).',
  purpose: {
    dotnet: 'Build, run and debug .NET projects; C# scratches, Entity Framework, templates',
    node: 'JavaScript and TypeScript projects (Angular, React, AngularJS), web language servers',
    npm: 'Scripts and dependencies of npm projects',
    pnpm: 'Projects whose dependencies pnpm manages (pnpm-lock.yaml)',
    yarn: 'Projects whose dependencies Yarn manages (yarn.lock)',
    git: 'History, file states and the hand-off to Gitsune',
    'dotnet-ef': 'Migrations and database updates (Entity Framework manager)',
    docker: 'Containers and databases of .NET Aspire applications',
    'arduino-cli': 'Verify and upload Arduino sketches (installed by Baku)',
    'iis-express': 'Run classic ASP.NET applications (MVC 5, Web Forms)',
    cargo: 'Rust projects: cargo, rust-analyzer (planned support)',
    cmake: 'C/C++ CMake projects (planned support)',
    cpp: 'C/C++ compiler: Clang, GCC or MSVC (planned support)',
    wsl: 'Run projects in a Linux distribution on Windows',
  },
};
