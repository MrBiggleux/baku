#!/usr/bin/env node
// Publishes the .NET workspace host (dotnet/Baku.WorkspaceHost) into the application
// resources (src-tauri/resources/dotnet, not tracked by git), framework-dependent: Tauri
// bundles it with Baku, and `tauri dev` finds it there. Without a .NET SDK, warns and goes on:
// Baku works without the host (no MSBuild evaluation in the explorer). Tauri runs it before
// every build and dev session (`beforeBuildCommand` / `beforeDevCommand` of tauri.conf.json), so
// an installer can never miss the host; `--require` (installers) makes a missing SDK an error.
// From Loginu `scripts/dotnet-bundle.mjs`; differences: English, the workspace host.
//
//   npm run dotnet:build                          (always)
//   node scripts/dotnet-build.mjs --if-missing    (only when missing or older than its sources)
//   node scripts/dotnet-build.mjs --require       (fails without a .NET SDK: installers)

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const output = 'src-tauri/resources/dotnet';
const source = 'dotnet/Baku.WorkspaceHost';

/** Newest modification time of the host sources (C# files and project), `bin`/`obj` excluded. */
function newestSource(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'bin' && entry.name !== 'obj')
        newest = Math.max(newest, newestSource(full));
    } else if (/\.(cs|csproj|props|targets|json)$/.test(entry.name)) {
      newest = Math.max(newest, statSync(full).mtimeMs);
    }
  }
  return newest;
}

// A host published before its sources changed would answer "method not found" to a newer Baku.
// The NuGet plugin (issue #35) is published with it, into `nuget/`.
const dll = `${output}/Baku.WorkspaceHost.dll`;
const plugin = `${output}/nuget/Baku.WorkspaceHost.NuGet.dll`;
if (
  process.argv.includes('--if-missing') &&
  existsSync(dll) &&
  existsSync(plugin) &&
  statSync(dll).mtimeMs >= Math.max(newestSource(source), newestSource(`${source}.NuGet`))
)
  process.exit(0);

const sdk = spawnSync('dotnet', ['--list-sdks'], { encoding: 'utf8' });
if (sdk.error || sdk.status !== 0 || !sdk.stdout.trim()) {
  if (process.argv.includes('--require')) {
    console.error(
      '✖ .NET SDK not found: an installer without the workspace host has no MSBuild evaluation,\n' +
        '  project properties or debugging. Install the .NET 8 SDK or newer (https://dot.net).',
    );
    process.exit(1);
  }
  console.warn(
    '⚠ .NET SDK not found: the workspace host will not be bundled (no MSBuild evaluation).\n' +
      '  Install the .NET 8 SDK or newer (https://dot.net), then: npm run dotnet:build',
  );
  process.exit(0);
}
const publish = spawnSync(
  'dotnet',
  [
    'publish',
    source,
    '-c',
    'Release',
    '--no-self-contained',
    '-p:UseAppHost=false',
    // Analyzer warnings stay errors in CI and in `dotnet test`, never when building the app: a
    // newer SDK on the author's machine can report new ones (CA1859 with .NET 10).
    '-p:TreatWarningsAsErrors=false',
    '-p:DebugType=none',
    '-o',
    output,
    '--nologo',
  ],
  {
    stdio: 'inherit',
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
  },
);
process.exit(publish.status ?? 1);
