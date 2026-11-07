// Tasks of the Rust and C/C++ projects (ADR 0021): cargo's commands for each Cargo workspace,
// CMake's configure / build / test for each source folder (its presets, else a `build/`
// folder). Pure, tested in nativeTasks.test.ts; run by store/tasks.ts like a build (their
// diagnostics go to the Error List).
import { joinPath } from './tasks';
import type { CargoWorkspace, CmakeProject, ProcessSpec } from './types';

export interface NativeTask {
  /** Key of its output channel. */
  key: string;
  name: string;
  /** The command line, shown as a hint. */
  command: string;
  spec: ProcessSpec;
}

export interface NativeGroup {
  key: string;
  kind: 'cargo' | 'cmake';
  title: string;
  /** Its manifest or folder, relative to the workspace. */
  path: string;
  tasks: NativeTask[];
}

/** cargo's JSON messages: rustc's rendered text and the diagnostics' exact locations. */
const MESSAGE_FORMAT = '--message-format=json-diagnostic-rendered-ansi';

const commandLine = (program: string, args: string[]) =>
  [program, ...args.filter((a) => a !== MESSAGE_FORMAT && !a.startsWith('-DCMAKE_EXPORT'))].join(
    ' ',
  );

/** build, check, test, clippy for the workspace, then `run` for each binary. */
export function cargoGroups(root: string, workspaces: readonly CargoWorkspace[]): NativeGroup[] {
  return workspaces.map((workspace) => {
    const cwd = joinPath(root, workspace.dir);
    const all = workspace.packages.length > 1 ? ['--workspace'] : [];
    const task = (id: string, name: string, args: string[]): NativeTask => ({
      key: `cargo:${workspace.manifest}:${id}`,
      name,
      command: commandLine('cargo', args),
      spec: {
        program: 'cargo',
        args,
        cwd,
        env: { CARGO_TERM_COLOR: 'always' },
        profile: 'cargo',
      },
    });
    const bins = workspace.packages.flatMap((p) =>
      p.targets
        .filter((target) => target.kind === 'bin')
        .map((target) =>
          task(`run:${p.name}:${target.name}`, `run ${target.name}`, [
            'run',
            MESSAGE_FORMAT,
            ...(workspace.packages.length > 1 ? ['-p', p.name] : []),
            '--bin',
            target.name,
          ]),
        ),
    );
    const main = workspace.packages[0];
    return {
      key: `cargo:${workspace.manifest}`,
      kind: 'cargo' as const,
      title:
        main && workspace.packages.length === 1 ? main.name : workspace.dir || workspace.manifest,
      path: workspace.manifest,
      tasks: [
        task('build', 'build', ['build', MESSAGE_FORMAT, ...all]),
        task('check', 'check', ['check', MESSAGE_FORMAT, ...all, '--all-targets']),
        task('test', 'test', ['test', MESSAGE_FORMAT, ...all]),
        task('clippy', 'clippy', ['clippy', MESSAGE_FORMAT, ...all, '--all-targets']),
        ...bins,
      ],
    };
  });
}

/**
 * configure, build and test of each CMake project: one task per preset, or `build/` with the
 * compile commands exported for clangd. MSVC's messages (Windows) read like MSBuild's.
 */
export function cmakeGroups(
  root: string,
  projects: readonly CmakeProject[],
  windows: boolean,
): NativeGroup[] {
  const profile = windows ? 'dotnet-build' : 'gcc';
  return projects.map((project) => {
    const cwd = joinPath(root, project.dir);
    const task = (id: string, name: string, program: string, args: string[]): NativeTask => ({
      key: `cmake:${project.dir}:${id}`,
      name,
      command: commandLine(program, args),
      spec: { program, args, cwd, env: { CLICOLOR_FORCE: '1' }, profile },
    });
    const label = (p: { name: string; displayName?: string }) => p.displayName ?? p.name;
    const tasks = project.configure.length
      ? [
          ...project.configure.map((p) =>
            task(`configure:${p.name}`, `configure · ${label(p)}`, 'cmake', [
              '--preset',
              p.name,
              '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
            ]),
          ),
          ...project.build.map((p) =>
            task(`build:${p.name}`, `build · ${label(p)}`, 'cmake', [
              '--build',
              '--preset',
              p.name,
            ]),
          ),
          ...project.test.map((p) =>
            task(`test:${p.name}`, `test · ${label(p)}`, 'ctest', [
              '--preset',
              p.name,
              '--output-on-failure',
            ]),
          ),
        ]
      : [
          task('configure', 'configure', 'cmake', [
            '-S',
            '.',
            '-B',
            'build',
            '-DCMAKE_BUILD_TYPE=Debug',
            '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
          ]),
          task('build', 'build', 'cmake', ['--build', 'build']),
          task('test', 'test', 'ctest', ['--test-dir', 'build', '--output-on-failure']),
        ];
    return {
      key: `cmake:${project.dir}`,
      kind: 'cmake' as const,
      title: project.name ?? (project.dir || 'CMake'),
      path: project.dir ? `${project.dir}/CMakeLists.txt` : 'CMakeLists.txt',
      tasks,
    };
  });
}
