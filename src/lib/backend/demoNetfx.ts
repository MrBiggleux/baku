/*
 * Demo engine: compile check of the legacy Tailspin.Intranet solution (issue #37), as the
 * engine runs it on macOS (`dotnet msbuild` with Baku's generated files): restore of the
 * reference assemblies, the note about the skipped SSDT project, outputs in Baku's cache and
 * one error in the MVC controller. Output entries are built as the engine sends them.
 */
import type { BuildAction, NetfxBuild, NetfxDiagnosis, OutputEntry, ProcessSpec } from '../types';
import { NETFX_ERROR, NETFX_PROJECTS, NETFX_ROOT, netfxCheckOf } from './demoNetfxData';
import { demoLine, demoProcess, type Simulation, type Step } from './demoProcess';

/** Palette indexes of the terminal colours (`--ansi-*`). */
const RED = 1;
const GREEN = 2;

const CACHE =
  '/Users/demo/Library/Caches/io.github.mrbiggleux.baku/netfx/Tailspin.Intranet-6b1f0c2a9d3e4f57';
const plain = (text: string, extra: Omit<OutputEntry, 'text' | 'ansi'> = {}) =>
  demoLine([text], extra);
const nameOf = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.\w+$/, '');

const WEB = `${NETFX_ROOT}/${NETFX_PROJECTS[3]}`;
const DATABASE = `${NETFX_ROOT}/${NETFX_PROJECTS[5]}`;
const MESSAGE =
  "The type or namespace name 'ReportServce' could not be found (are you missing a using directive or an assembly reference?)";

function error(): OutputEntry {
  const file = `${NETFX_ROOT}/${NETFX_ERROR.file}`;
  return demoLine(
    [
      `${file}(${NETFX_ERROR.line},${NETFX_ERROR.column}): `,
      { text: 'error CS0246', fg: RED },
      `: ${MESSAGE} [${WEB}]`,
    ],
    {
      level: 'ERROR',
      file,
      line: NETFX_ERROR.line,
      column: NETFX_ERROR.column,
      code: 'CS0246',
      message: MESSAGE,
      project: WEB,
      stderr: false,
    },
  );
}

function simulation(target: string, action: BuildAction, configuration: string): Simulation {
  const config = configuration.split('|')[0] || 'Debug';
  const check = netfxCheckOf(target);
  const projects = (check?.projects ?? []).filter((p) => !p.skipped).map((p) => p.path);
  const steps: Step[] = [];
  if (action !== 'clean')
    steps.push(
      {
        lines: [
          plain('  Determining projects to restore...'),
          plain(`  Restored ${CACHE}/refs/BakuReferenceAssemblies.csproj (in 1.92 sec).`),
        ],
        wait: 900,
      },
      {
        lines: [
          plain('  Determining projects to restore...'),
          ...projects
            .filter((p) => p.endsWith('Web.csproj') || p.endsWith('Contracts.csproj'))
            .map((p) => plain(`  Restored ${p} (in 412 ms).`)),
        ],
        wait: 700,
      },
    );
  const notes = [
    plain(
      `  Baku compile check (.NET Framework): ${projects.length} project(s) compiled with the .NET SDK alone into ${CACHE}/bin, not into their bin folders. Running, tests and debugging need a build with Visual Studio's MSBuild (Windows).`,
    ),
  ];
  if (check?.projects.some((p) => p.path === DATABASE))
    notes.push(
      plain(
        `  ${DATABASE} : info BAKU001: Skipped: SQL Server database project (SSDT), it needs the build targets of Visual Studio.`,
        {
          level: 'INFO',
          file: DATABASE,
          code: 'BAKU001',
          message:
            'Skipped: SQL Server database project (SSDT), it needs the build targets of Visual Studio.',
          stderr: false,
        },
      ),
    );
  steps.push({ lines: notes, wait: 500 });
  if (action === 'clean')
    return {
      steps: [
        ...steps,
        { lines: [plain(''), demoLine([{ text: 'Build succeeded.', fg: GREEN }])] },
      ],
      exit: 0,
    };
  const failed = projects.includes(WEB);
  for (const project of projects) {
    const name = nameOf(project);
    if (project === WEB) {
      steps.push({ lines: [error()], wait: 1200 });
      continue;
    }
    const tfm = project.endsWith('Contracts.csproj') ? 'net48/' : '';
    const extension = project.endsWith('Admin.csproj') ? 'exe' : 'dll';
    steps.push({
      lines: [
        demoLine([
          `  ${name} -> `,
          { text: `${CACHE}/bin/${name}/${config}/${tfm}${name}.${extension}`, dim: true },
        ]),
      ],
      wait: 650,
    });
  }
  steps.push({
    lines: [
      plain(''),
      failed
        ? demoLine([{ text: 'Build FAILED.', fg: RED }], { level: 'ERROR' })
        : demoLine([{ text: 'Build succeeded.', fg: GREEN }]),
      plain(''),
      ...(failed ? [error()] : []),
      plain('    0 Warning(s)'),
      failed ? plain('    1 Error(s)', { level: 'ERROR' }) : plain('    0 Error(s)'),
      plain(''),
      plain(`Time Elapsed 00:00:0${action === 'rebuild' ? 9 : 7}.84`),
    ],
  });
  return { steps, exit: failed ? 1 : 0 };
}

/** Packages of the demo's packages.config files not yet in its `packages` folder. */
let missingPackages = ['NUnit.3.13.3', 'NUnit3TestAdapter.3.17.0'];

/** What `netfx_restore` prints: the downloads, then the copies into `packages`. */
function restoreSimulation(): Simulation {
  const missing = missingPackages;
  missingPackages = [];
  return {
    steps: [
      {
        lines: [
          plain('  Determining projects to restore...'),
          plain(`  Restored ${CACHE}/refs/BakuReferenceAssemblies.csproj (in 2.31 sec).`),
        ],
        wait: 900,
      },
      {
        lines: missing.map((p) => plain(`  Copied ${p} to ${NETFX_ROOT}/packages/${p}`)),
        wait: 400,
      },
      {
        lines: [
          plain(''),
          demoLine([{ text: 'Build succeeded.', fg: GREEN }]),
          plain('    0 Warning(s)'),
          plain('    0 Error(s)'),
        ],
        wait: 200,
      },
    ],
    exit: 0,
  };
}

export const demoNetfx = {
  /** `netfx_diagnose`, as on macOS: no Visual Studio, net48 downloaded, net46 not yet. */
  async diagnose(target: string): Promise<NetfxDiagnosis | null> {
    const check = netfxCheckOf(target);
    if (!check) return null;
    const built = check.projects.filter((p) => p.netfx && !p.skipped);
    return {
      projects: built.length,
      legacy: built.filter((p) => p.legacy).length,
      frameworks: [
        { moniker: 'net35', downloaded: true },
        { moniker: 'net46', downloaded: !missingPackages.length },
        { moniker: 'net48', downloaded: true },
      ],
      skipped: check.projects
        .filter((p) => p.skipped)
        .map((p) => ({ name: p.name, reason: p.skipped! })),
      packages: 4,
      missingPackages,
      packagesFolder: `${NETFX_ROOT}/packages`,
      t4Includes: 0,
      dotnetSdk: '/usr/local/share/dotnet (10.0.100)',
    };
  },
  /** `netfx_restore`: the downloads of the compile check. */
  async restore(tabId: string, target: string): Promise<string | null> {
    if (!netfxCheckOf(target)) return null;
    const spec: ProcessSpec = {
      program: 'dotnet',
      args: ['msbuild', `${CACHE}/check.proj`, '-t:BakuPackagesConfig', '-nologo', '-v:m'],
      cwd: NETFX_ROOT,
      profile: 'dotnet-build',
    };
    return demoProcess.simulate(tabId, spec, restoreSimulation);
  },
  /** `dotnet_compile_check`: the Tailspin.Intranet solution and its projects. */
  async check(target: string, netfx?: NetfxBuild) {
    return netfxCheckOf(target, netfx);
  },
  /** Builds of the demo go through the compile check when it applies (per the setting). */
  async build(
    tabId: string,
    target: string,
    action: BuildAction,
    configuration?: string,
    netfx?: NetfxBuild,
  ): Promise<string> {
    const check = netfxCheckOf(target, netfx);
    if (!check) return demoProcess.build(tabId, target, action, configuration);
    // As on macOS: no Visual Studio, its MSBuild cannot be used.
    if (check.builder === 'visual-studio')
      throw { code: 'tool-unavailable', subject: 'MSBuild (Visual Studio)' };
    const spec: ProcessSpec = {
      program: 'dotnet',
      args: ['msbuild', `${CACHE}/check.proj`, '-restore', `-t:${action}`],
      cwd: NETFX_ROOT,
      profile: 'dotnet-build',
    };
    return demoProcess.simulate(tabId, spec, () =>
      simulation(target, action, configuration ?? 'Debug|Any CPU'),
    );
  },
};
