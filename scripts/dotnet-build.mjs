#!/usr/bin/env node
// Publishes the .NET workspace host (dotnet/Baku.WorkspaceHost) into the application
// resources (src-tauri/resources/dotnet, not tracked by git), framework-dependent: Tauri
// bundles it with Baku, and `tauri dev` finds it there. Without a .NET SDK, warns and goes on:
// Baku works without the host (no MSBuild evaluation in the explorer).
// From Loginu `scripts/dotnet-bundle.mjs`; differences: English, the workspace host.
//
//   npm run dotnet:build                          (always)
//   node scripts/dotnet-build.mjs --if-missing    (only when not published yet)

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const output = 'src-tauri/resources/dotnet';
if (process.argv.includes('--if-missing') && existsSync(`${output}/Baku.WorkspaceHost.dll`))
  process.exit(0);

const sdk = spawnSync('dotnet', ['--list-sdks'], { encoding: 'utf8' });
if (sdk.error || sdk.status !== 0 || !sdk.stdout.trim()) {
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
    'dotnet/Baku.WorkspaceHost',
    '-c',
    'Release',
    '--no-self-contained',
    '-p:UseAppHost=false',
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
