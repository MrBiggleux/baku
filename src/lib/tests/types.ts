// Unit tests (issue #45): types of the contract with the engine (`baku_core::testing`,
// `src-tauri/src/testing.rs`), re-exported by `lib/types.ts`.
import type { ChangedLines, CoverageReport } from '@bestiaire/coverage';
import type { InstallProgress, PackageManager, ProcessSpec } from '../types';

/** Test framework of a project (`TestFramework`). */
export type TestFramework =
  | 'xunit'
  | 'xunit-v3'
  | 'nunit'
  | 'mstest'
  /** A .NET test project without a known framework (`IsTestProject` only). */
  | 'dotnet'
  | 'vitest'
  | 'jest'
  | 'karma'
  | 'playwright';

/** VSTest (`dotnet test`), Microsoft.Testing.Platform, or a JavaScript runner. */
export type TestPlatform = 'vstest' | 'mtp' | 'node';

/** One test (a method, an `it` / `test`); parameterised cases are its results. */
export interface TestCase {
  /** .NET: `Ns.Class.Method` (`Ns.Outer+Inner.Method`); JS: `<file>::<suite> > … > <title>`. */
  id: string;
  name: string;
  /** `[namespace, class]` (.NET), or the file then the `describe` titles (JS). */
  suite: string[];
  /** Relative to the root of the project's folder; `''` when unknown. */
  file: string;
  /** 1-based, 0 when unknown. */
  line: number;
  /** Skipped in the source (`xit`, `[Fact(Skip = …)]`, `[Ignore]`). */
  skip?: boolean;
}

/** Builder of an Angular project's `test` target (`AngularBuilder`, issue #48). */
export type AngularBuilder = 'unit-test' | 'karma' | 'devkit-karma';

/** The Angular project whose `test` target runs a project's tests (`ng test <project>`). */
export interface AngularTarget {
  /** Name of the Angular project. */
  project: string;
  /** `unit-test`: `@angular/build:unit-test` (Vitest, or Karma with `runner: "karma"`); `karma`: `@angular/build:karma`; `devkit-karma`: `@angular-devkit/build-angular:karma`. */
  builder: AngularBuilder;
  /** Relative to the package folder; the tests are looked for under it. */
  sourceRoot: string;
  /** Version of the builder's package (installed, else the range of package.json). */
  version?: string;
  /** The runner's own config file (Vitest's `runnerConfig`, Karma's `karmaConfig`). */
  config?: string;
  /** Run by Nx (`nx test`). */
  nx?: boolean;
}

/** A .NET test project, or a package with a test runner. */
export interface TestProject {
  /** `<framework>:<path>`, unique in its root. */
  id: string;
  name: string;
  framework: TestFramework;
  platform: TestPlatform;
  /** Project file or package.json, relative to its root. */
  path: string;
  /** Folder the runner starts in, relative to its root. */
  dir: string;
  manager?: PackageManager;
  /** Angular's test builders (issue #48): run through `ng test <project>`. */
  angular?: AngularTarget;
  /** The coverage collector Baku drives (issue #77); absent: no coverage for this runner. */
  coverage?: CoverageCollector;
  /**
   * A legacy .NET Framework project (not SDK-style): `dotnet test` runs its built assembly
   * (Windows), without debugger nor coverage.
   */
  legacy?: boolean;
  tests: TestCase[];
}

/**
 * Coverage collector of a test project (`testing::coverage::CoverageCollector`, ADR 0014): the
 * project's own (`coverlet.collector`, Microsoft.CodeCoverage, `coverlet.MTP`,
 * Microsoft.Testing.Extensions.CodeCoverage, a Vitest provider, Jest's), else coverlet.console
 * downloaded by Baku; `vitest-missing`: Vitest without `@vitest/coverage-v8` / `-istanbul`.
 */
export type CoverageCollector =
  | 'coverlet-collector'
  | 'microsoft-code-coverage'
  | 'coverlet-mtp'
  | 'mtp-code-coverage'
  | 'coverlet-console'
  | 'vitest-v8'
  | 'vitest-istanbul'
  | 'vitest-missing'
  | 'jest';

/** What `tests_discover` looks at in a root. */
export interface TestDiscoverRequest {
  /** .NET projects of the workspace, with the packages the workspace host evaluated. */
  dotnet: { path: string; packages: string[] }[];
  /** Look for JavaScript runners in the package.json files. */
  js: boolean;
}

/** A run of one project (`command::RunRequest`). */
export interface TestRunRequest {
  /** The project (its `tests` may be left empty). */
  project: TestProject;
  /** Tests to run; empty: all of the project. */
  tests: TestCase[];
  configuration?: string;
  targetFramework?: string;
  /** Built by Baku just before (`--no-build`). */
  noBuild: boolean;
  /** Wait for a debugger (the test host prints its process id). */
  debug: boolean;
  /** Collect coverage (issue #77); never with `debug`. */
  coverage?: boolean;
}

/**
 * The page of a debugged Karma run (`command::DebugPage`): js-debug opens it in Chrome once
 * Karma prints its address, Karma's served folders mapped to the workspace for the source maps.
 */
export interface TestDebugPage {
  webRoot: string;
  pathMapping: Record<string, string>;
}

/** Command of a run (`tests_command`) and the folder its report goes to. */
export interface TestCommand {
  spec: ProcessSpec;
  resultsDir: string;
  /** A debugged Karma run: the page js-debug opens. */
  page?: TestDebugPage;
}

export type TestOutcome = 'passed' | 'failed' | 'skipped';

/** Result of a test, or of one case of a parameterised one. */
export interface TestResult {
  /** Id of its `TestCase`; `''` for Karma (full name in `name`). */
  id: string;
  name: string;
  suite: string[];
  /** As the runner printed it (absolute for .NET). */
  file?: string;
  line?: number;
  outcome: TestOutcome;
  durationMs: number;
  message?: string;
  stack?: string;
  output?: string;
}

export interface TestSummary {
  total: number;
  executed: number;
  failed: number;
  skipped: number;
}

/** Report of an ended run (`report::TestRunReport`). */
export interface TestRunReport {
  results: TestResult[];
  /** A report was written (none: build error, runner missing…). */
  found: boolean;
  summary?: TestSummary;
  /** The tests not listed passed (Karma lists its failures only). */
  othersPassed: boolean;
  /** Coverage of the run, when it was asked for (`bestiaire-coverage`, paths absolute). */
  coverage?: CoverageReport;
  /** A coverage report that could not be read (engine error). */
  coverageError?: unknown;
}

/** Lines changed on the branch (`git::branch::BranchChanges`): diff coverage. */
export interface BranchChanges {
  /** What the branch is compared with (`origin/main`, `HEAD`). */
  base: string;
  /** Added or modified lines by file, relative to the root. */
  files: ChangedLines[];
}

/** Events of the test runs (`baku://tests`): coverlet.console being downloaded. */
export type TestsEvent = {
  kind: 'download';
  tabId: string;
  tool: string;
  progress?: InstallProgress | null;
};
