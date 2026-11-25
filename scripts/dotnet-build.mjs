#!/usr/bin/env node
// Publishes the .NET workspace host (dotnet/Baku.WorkspaceHost), the Entity Framework probe
// (dotnet/Baku.EfProbe, ADR 0018, into `efprobe/`), the C# scratch host with its compiler
// (dotnet/Baku.Scratch and Baku.Scratch.Compiler, into `scratch/`), the diagnostics host
// (dotnet/Baku.DiagnosticsHost, ADR 0012, into `diagnostics/`) and the WF3 reader
// (dotnet/Baku.Wf3, ADR 0020, into `wf3/`) into the application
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
const probeSource = 'dotnet/Baku.EfProbe';
const probe = `${output}/efprobe/Baku.EfProbe.dll`;
const scratchSource = 'dotnet/Baku.Scratch';
const scratch = `${output}/scratch/Baku.Scratch.Compiler.dll`;
const diagnosticsSource = 'dotnet/Baku.DiagnosticsHost';
const diagnostics = `${output}/diagnostics/Baku.DiagnosticsHost.dll`;
const wf3Source = 'dotnet/Baku.Wf3';
const wf3 = `${output}/wf3/Baku.Wf3.dll`;
if (
  process.argv.includes('--if-missing') &&
  existsSync(dll) &&
  existsSync(plugin) &&
  existsSync(probe) &&
  existsSync(scratch) &&
  existsSync(diagnostics) &&
  statSync(diagnostics).mtimeMs >= newestSource(diagnosticsSource) &&
  statSync(scratch).mtimeMs >=
    Math.max(newestSource(scratchSource), newestSource(`${scratchSource}.Compiler`)) &&
  existsSync(wf3) &&
  statSync(dll).mtimeMs >= Math.max(newestSource(source), newestSource(`${source}.NuGet`)) &&
  statSync(probe).mtimeMs >= newestSource(probeSource) &&
  statSync(wf3).mtimeMs >= newestSource(wf3Source)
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
const publishTo = (project, folder) =>
  spawnSync(
    'dotnet',
    [
      'publish',
      project,
      '-c',
      'Release',
      '--no-self-contained',
      '-p:UseAppHost=false',
      // Analyzer warnings stay errors in CI and in `dotnet test`, never when building the app:
      // a newer SDK on the author's machine can report new ones (CA1859 with .NET 10).
      '-p:TreatWarningsAsErrors=false',
      '-p:DebugType=none',
      '-o',
      folder,
      '--nologo',
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
    },
  );
const host = publishTo(source, output);
if (host.status !== 0) process.exit(host.status ?? 1);
// The probe runs with the application's own runtime and EF assemblies (`dotnet exec`): in its
// own folder, so that nothing of the host's is mistaken for the application's.
const efProbe = publishTo(probeSource, `${output}/efprobe`);
if (efProbe.status !== 0) process.exit(efProbe.status ?? 1);
// The scratch host runs like the probe, in the application's context; its compiler (Roslyn) is
// published next to it and loaded in its own assembly load context.
const scratchHost = publishTo(scratchSource, `${output}/scratch`);
if (scratchHost.status !== 0) process.exit(scratchHost.status ?? 1);
const compiler = publishTo(`${scratchSource}.Compiler`, `${output}/scratch`);
if (compiler.status !== 0) process.exit(compiler.status ?? 1);
// The diagnostics host (ADR 0012): the kit's library with NETCore.Client and TraceEvent's
// managed assemblies (its native Windows binaries are excluded by the kit).
const diagnosticsHost = publishTo(diagnosticsSource, `${output}/diagnostics`);
if (diagnosticsHost.status !== 0) process.exit(diagnosticsHost.status ?? 1);
// docs/licenses.md: TraceEvent's native Windows DLLs (DIA SDK, ETW) are never bundled.
// (Dia2Lib.dll and TraceReloggerLib.dll are managed interop assemblies: they stay.)
const native = readdirSync(`${output}/diagnostics`, { recursive: true }).filter((file) =>
  /(msdia\d*|KernelTraceControl)\.dll$/i.test(String(file)),
);
if (native.length) {
  console.error(`✖ Native TraceEvent binaries in the diagnostics host: ${native.join(', ')}`);
  process.exit(1);
}
// The WF3 reader brings Roslyn: in its own folder, so that its assemblies never meet the host's.
const wf3Reader = publishTo(wf3Source, `${output}/wf3`);
if (wf3Reader.status !== 0) process.exit(wf3Reader.status ?? 1);
