/*
 * Demo engine: unit tests (issues #45, #47, #48). Contoso.Shop has an xUnit project (OrderTests,
 * ProductTests: a failure with its stack, a theory with two cases, a skipped test) and the
 * Vitest specs of its Angular front-end; its attached back-office (`contoso-ui`) is an Angular
 * 21 app whose specs run through `ng test` (`@angular/build:unit-test`, Vitest under the
 * builder); Fabrikam.Logging an F# xUnit test. The tests are found in the demo files (their
 * lines follow the text, as the engine's scan does), runs print what `dotnet test`, `vitest
 * run` and `ng test` print and end with a simulated report. A debugged Vitest run
 * goes to the simulated js-debug (demoJsDebug.ts), which prints the same lines through
 * `demoVitestOutput`. Nothing is ever run.
 */
import type {
  OutputEntry,
  ProcessSpec,
  TestCase,
  TestCommand,
  TestDiscoverRequest,
  TestProject,
  TestResult,
  TestRunReport,
  TestRunRequest,
} from '../types';
import { demoBranchChanges, demoCoverage } from './demoCoverage';
import { demoContent } from './demoFs';
import { addDemoSimulation, demoLine, type DemoSimulation, type DemoStep } from './demoProcess';

const RED = 1;
const GREEN = 2;
const YELLOW = 3;
const MAGENTA = 5;
const CYAN = 6;
const GREY = 8;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Test projects of the demo workspaces: their files and how they run. */
const PROJECTS: Record<string, (Omit<TestProject, 'tests'> & { files: string[] })[]> = {
  '/demo/contoso-shop': [
    {
      id: 'dotnet:tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj',
      name: 'Contoso.Shop.Tests',
      framework: 'xunit',
      platform: 'vstest',
      path: 'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj',
      dir: 'tests/Contoso.Shop.Tests',
      coverage: 'coverlet-collector',
      files: [
        'tests/Contoso.Shop.Tests/OrderTests.cs',
        'tests/Contoso.Shop.Tests/Products/ProductTests.cs',
      ],
    },
    {
      id: 'vitest:src/shop-web/package.json',
      name: 'shop-web',
      framework: 'vitest',
      platform: 'node',
      path: 'src/shop-web/package.json',
      dir: 'src/shop-web',
      manager: 'npm',
      coverage: 'vitest-v8',
      files: ['src/shop-web/src/app/orders/orders.service.spec.ts'],
    },
  ],
  '/demo/contoso-ui': [
    {
      id: 'vitest:package.json',
      name: 'contoso-ui',
      framework: 'vitest',
      platform: 'node',
      path: 'package.json',
      dir: '',
      manager: 'npm',
      angular: {
        project: 'contoso-ui',
        builder: 'unit-test',
        sourceRoot: 'src',
        version: '21.0.3',
      },
      files: [
        'src/app/products/product-list.component.spec.ts',
        'src/app/products/products.service.spec.ts',
      ],
    },
  ],
  // A legacy .NET Framework project (packages.config): `dotnet test` runs its built assembly.
  '/demo/tailspin-intranet': [
    {
      id: 'dotnet:tests/Tailspin.Intranet.Tests/Tailspin.Intranet.Tests.csproj',
      name: 'Tailspin.Intranet.Tests',
      framework: 'nunit',
      platform: 'vstest',
      path: 'tests/Tailspin.Intranet.Tests/Tailspin.Intranet.Tests.csproj',
      dir: 'tests/Tailspin.Intranet.Tests',
      legacy: true,
      files: ['tests/Tailspin.Intranet.Tests/ReportServiceTests.cs'],
    },
  ],
  '/demo/fabrikam-logging': [
    {
      id: 'dotnet:tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj',
      name: 'Fabrikam.Logging.Tests',
      framework: 'xunit',
      platform: 'vstest',
      path: 'tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj',
      dir: 'tests/Fabrikam.Logging.Tests',
      coverage: 'microsoft-code-coverage',
      files: ['tests/Fabrikam.Logging.Tests/SinkTests.fs'],
    },
  ],
};

/** Tests of a C# or F# demo file: test attributes, then the method (simplified scan). */
function dotnetTests(text: string, file: string): TestCase[] {
  const lines = text.split('\n');
  let namespace = /^namespace ([\w.]+)/m.exec(text)?.[1] ?? '';
  let module = '';
  const fsModule = /^module ([\w.]+)/m.exec(text)?.[1];
  if (fsModule) {
    const parts = fsModule.split('.');
    module = parts.pop() ?? '';
    namespace = parts.join('.');
  }
  const tests: TestCase[] = [];
  let className = module;
  let attribute: { skip: boolean } | null = null;
  lines.forEach((line, index) => {
    const declared = /\bclass (\w+)/.exec(line);
    if (declared && !fsModule) className = declared[1];
    if (/^\s*\[<?(Fact|Theory|Test|TestCase|TestMethod)\b/.test(line))
      attribute = { skip: line.includes('Skip') || (attribute?.skip ?? false) };
    if (!attribute) return;
    const method = /\bvoid (\w+)\s*\(/.exec(line) ?? /let ``(.+?)``/.exec(line);
    if (!method) return;
    tests.push({
      id: `${namespace}.${className}.${method[1]}`,
      name: method[1],
      suite: [namespace, className],
      file,
      line: index + 1,
      ...(attribute.skip ? { skip: true } : {}),
    });
    attribute = null;
  });
  return tests;
}

/** `file` relative to a project's folder (`''`: the root). */
const inFolder = (file: string, dir: string) => (dir ? file.slice(dir.length + 1) : file);

/** Tests of a Vitest demo spec: `describe` and `it` / `it.skip` with a literal title. */
function specTests(text: string, file: string, dir: string): TestCase[] {
  const inside = inFolder(file, dir);
  const tests: TestCase[] = [];
  const suites: { title: string; indent: number }[] = [];
  text.split('\n').forEach((line, index) => {
    const indent = line.length - line.trimStart().length;
    while (suites.length && /^\s*\}\);/.test(line) && suites[suites.length - 1].indent === indent)
      suites.pop();
    const suite = /^\s*describe\('(.+?)'/.exec(line);
    if (suite) {
      suites.push({ title: suite[1], indent });
      return;
    }
    const test = /^\s*it(\.skip)?\('(.+?)'/.exec(line);
    if (!test) return;
    const titles = suites.map((s) => s.title);
    tests.push({
      id: `${file}::${[...titles, test[2]].join(' > ')}`,
      name: test[2],
      suite: [inside, ...titles],
      file,
      line: index + 1,
      ...(test[1] ? { skip: true } : {}),
    });
  });
  return tests;
}

async function discover(root: string, request: TestDiscoverRequest): Promise<TestProject[]> {
  await sleep(250);
  const projects: TestProject[] = [];
  for (const { files, ...project } of PROJECTS[root] ?? []) {
    const isDotnet = project.platform !== 'node';
    if (isDotnet && !request.dotnet.some((p) => p.path === project.path)) continue;
    if (!isDotnet && !request.js) continue;
    const tests: TestCase[] = [];
    for (const file of files) {
      const text = await demoContent(root, file);
      if (text === undefined) continue;
      tests.push(...(isDotnet ? dotnetTests(text, file) : specTests(text, file, project.dir)));
    }
    projects.push({ ...project, tests });
  }
  return projects;
}

/* ── Runs ───────────────────────────────────────────────────────────────── */

/** Results of the demo tests that do not simply pass. */
const OUTCOMES: Record<string, Omit<TestResult, 'id' | 'suite'>[]> = {
  'Contoso.Shop.Tests.OrderTests.Total_sums_the_lines': [
    {
      name: 'Total_sums_the_lines',
      outcome: 'failed',
      durationMs: 14.2,
      message: 'Assert.Equal() Failure: Values differ\nExpected: 21.80\nActual:   16.90',
      stack:
        '   at Contoso.Shop.Tests.OrderTests.Total_sums_the_lines() in /demo/contoso-shop/tests/Contoso.Shop.Tests/OrderTests.cs:line 15\n' +
        '   at System.RuntimeMethodHandle.InvokeMethod(Object target, Void** arguments, Signature sig, Boolean isConstructor)',
      output: 'Order 7f3c2a1e: 2 line(s)',
    },
  ],
  'Contoso.Shop.Tests.OrderTests.AddLine_refuses_a_quantity_below_one': [
    {
      name: 'AddLine_refuses_a_quantity_below_one(quantity: 0)',
      outcome: 'passed',
      durationMs: 1.3,
    },
    {
      name: 'AddLine_refuses_a_quantity_below_one(quantity: -3)',
      outcome: 'passed',
      durationMs: 0.4,
    },
  ],
};

/** Milliseconds of a passing test, the same at each run. */
const durationOf = (id: string) =>
  ([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 40) / 4 + 0.6;

function resultsOf(tests: readonly TestCase[]): TestResult[] {
  return tests.flatMap((test): TestResult[] => {
    const known = OUTCOMES[test.id];
    if (known) return known.map((r) => ({ ...r, id: test.id, suite: test.suite }));
    return [
      {
        id: test.id,
        name: test.name,
        suite: test.suite,
        outcome: test.skip ? 'skipped' : 'passed',
        durationMs: test.skip ? 0 : durationOf(test.id),
        ...(test.skip ? { message: 'Waiting for the catalogue API' } : {}),
      },
    ];
  });
}

interface PlannedRun {
  request: TestRunRequest;
  tests: TestCase[];
  report: TestRunReport;
}

/** Runs prepared by `command`, by report folder. */
const planned = new Map<string, PlannedRun>();
let nextRun = 1;

const plain = (text: string, extra: Omit<OutputEntry, 'text' | 'ansi'> = {}) =>
  demoLine([text], extra);

function dotnetSimulation(run: PlannedRun, root: string): DemoSimulation {
  const { request, report } = run;
  const project = request.project;
  const dll = project.legacy
    ? `${root}/${project.dir}/bin/Debug/${project.name}.dll`
    : `${root}/${project.dir}/bin/Debug/net9.0/${project.name}.dll`;
  const runtime = project.legacy ? '.NETFramework,Version=v4.6' : '.NETCoreApp,Version=v9.0';
  const tfm = project.legacy ? 'net46' : 'net9.0';
  const failed = report.results.filter((r) => r.outcome === 'failed');
  const passed = report.results.filter((r) => r.outcome === 'passed').length;
  const skipped = report.results.filter((r) => r.outcome === 'skipped');
  const steps: DemoStep[] = [
    {
      lines: [
        plain(`Test run for ${dll} (${runtime})`),
        plain('VSTest version 17.12.0 (x64)'),
        plain(''),
        plain('Starting test execution, please wait...'),
        plain('A total of 1 test files matched the specified pattern.'),
      ],
      wait: 500,
    },
  ];
  if (request.debug)
    steps.push({
      lines: [
        plain('Host debugging is enabled. Please attach debugger to testhost process to continue.'),
        plain('Process Id: 48213, Name: testhost'),
        plain('Waiting for debugger attach...'),
      ],
      wait: 1500,
    });
  const lines: OutputEntry[] = [];
  for (const result of failed) {
    lines.push(
      demoLine(
        [{ text: '  Failed ', fg: RED }, `${result.id} [${Math.round(result.durationMs)} ms]`],
        {
          level: 'ERROR',
        },
      ),
      plain('  Error Message:'),
      ...(result.message ?? '').split('\n').map((l) => plain(`   ${l}`)),
      plain('  Stack Trace:'),
      ...(result.stack ?? '').split('\n').map((l) => plain(`  ${l}`)),
    );
  }
  for (const result of skipped)
    lines.push(demoLine([{ text: '  Skipped ', fg: YELLOW }, `${result.id} [< 1 ms]`]));
  lines.push(
    plain(''),
    demoLine([
      failed.length
        ? { text: 'Failed!', fg: RED, bold: true }
        : { text: 'Passed!', fg: GREEN, bold: true },
      `  - Failed:     ${failed.length}, Passed:     ${passed}, Skipped:     ${skipped.length}, Total:     ${report.results.length}, Duration: 61 ms - ${project.name}.dll (${tfm})`,
    ]),
  );
  steps.push({ lines: lines.slice(0, Math.ceil(lines.length / 2)), wait: 300 });
  steps.push({ lines: lines.slice(Math.ceil(lines.length / 2)), wait: 100 });
  return { steps, exit: failed.length ? 1 : 0 };
}

/**
 * What `vitest run` prints (`ng test`: the builder's bundle first, the project's name before
 * each file): its header, then the results once the files ran.
 */
function vitestOutput(run: PlannedRun, root: string) {
  const { request, tests } = run;
  const angular = request.project.angular;
  const skipped = tests.filter((t) => t.skip).length;
  const passed = tests.length - skipped;
  const files = [...new Set(tests.map((t) => t.suite[0]))];
  const folder = request.project.dir ? `${root}/${request.project.dir}` : root;
  const bundle = angular
    ? [
        plain('Initial chunk files                            | Names    |  Raw size'),
        plain('spec-app-products-product-list.component.spec.js | -      |  21.37 kB'),
        plain('spec-app-products-products.service.spec.js     | -        |  18.42 kB'),
        plain(''),
        demoLine([
          'Application bundle generation complete. ',
          { text: '[1.874 seconds]', fg: GREY },
        ]),
        plain(''),
      ]
    : [];
  const header = [
    ...bundle,
    demoLine([
      { text: ' RUN ', fg: CYAN, bold: true },
      ' ',
      { text: angular ? 'v4.0.8' : 'v3.2.4', fg: CYAN },
      ' ',
      { text: folder, fg: GREY },
    ]),
    plain(''),
  ];
  const results = [
    ...files.map((file) => {
      const inFile = tests.filter((t) => t.suite[0] === file);
      const skippedInFile = inFile.filter((t) => t.skip).length;
      return demoLine([
        { text: ' ✓', fg: GREEN },
        ...(angular ? [' ', { text: ` ${angular.project} `, fg: MAGENTA, bold: true }] : []),
        ` ${file} `,
        {
          text: `(${inFile.length} test${inFile.length === 1 ? '' : 's'}${skippedInFile ? ` | ${skippedInFile} skipped` : ''})`,
          fg: GREY,
        },
        ' 41ms',
      ]);
    }),
    plain(''),
    demoLine([
      { text: ' Test Files ', dim: true },
      ' ',
      { text: `${files.length} passed`, fg: GREEN, bold: true },
      { text: ` (${files.length})`, fg: GREY },
    ]),
    demoLine([
      { text: '      Tests ', dim: true },
      ' ',
      { text: `${passed} passed`, fg: GREEN, bold: true },
      ...(skipped ? [' | ', { text: `${skipped} skipped`, fg: YELLOW }] : []),
      { text: ` (${tests.length})`, fg: GREY },
    ]),
    demoLine([{ text: '   Duration ', dim: true }, ' 1.86s']),
  ];
  return { header, results };
}

function vitestSimulation(run: PlannedRun, root: string): DemoSimulation {
  const { header, results } = vitestOutput(run, root);
  return {
    steps: [
      { lines: header, wait: 1400 },
      { lines: results, wait: 100 },
    ],
    exit: 0,
  };
}

/** Lines of a planned Vitest run (by its report folder), for the simulated js-debug. */
export function demoVitestOutput(spec: { cwd: string; env?: Record<string, string> }) {
  const key = spec.env?.BAKU_DEMO_TESTS;
  const run = key ? planned.get(key) : undefined;
  if (!run || run.request.project.framework !== 'vitest') return null;
  return vitestOutput(run, rootOf(run, spec.cwd));
}

const rootOf = (run: PlannedRun, cwd: string) =>
  run.request.project.dir ? cwd.slice(0, cwd.length - run.request.project.dir.length - 1) : cwd;

addDemoSimulation((spec: ProcessSpec) => {
  const key = spec.env?.BAKU_DEMO_TESTS;
  const run = key ? planned.get(key) : undefined;
  if (!run) return null;
  const root = rootOf(run, spec.cwd);
  return () =>
    run.request.project.framework === 'vitest'
      ? vitestSimulation(run, root)
      : dotnetSimulation(run, root);
});

async function command(root: string, request: TestRunRequest): Promise<TestCommand> {
  await sleep(40);
  const project = (PROJECTS[root] ?? []).find((p) => p.id === request.project.id);
  if (!project) throw { code: 'not-found', subject: request.project.path };
  const all = await discover(root, {
    dotnet: [{ path: project.path, packages: [] }],
    js: true,
  });
  const tests = request.tests.length
    ? request.tests
    : (all.find((p) => p.id === project.id)?.tests ?? []);
  if (request.coverage && request.debug)
    throw { code: 'coverage-unavailable', subject: project.name, detail: 'debug' };
  // As testing/command.rs: the .NET Framework test host is not debugged by netcoredbg.
  if (project.legacy && request.debug)
    throw { code: 'tests-netfx', subject: project.name, detail: 'debug' };
  const coverage = request.coverage ? await demoCoverage(project.id) : null;
  if (request.coverage && !coverage) throw { code: 'coverage-unavailable', subject: project.name };
  const resultsDir = `/demo/.results/${nextRun++}`;
  planned.set(resultsDir, {
    request,
    tests,
    report: {
      results: resultsOf(tests),
      found: true,
      othersPassed: false,
      ...(coverage ? { coverage } : {}),
    },
  });
  const dotnet = project.platform !== 'node';
  const files = [...new Set(request.tests.map((t) => inFolder(t.file, project.dir)))];
  const cwd = project.dir ? `${root}/${project.dir}` : root;
  const angular = project.angular;
  // As the engine builds them (testing/command.rs), a debug run in one worker without timeouts
  // (`ng test`: a runner config of Baku's).
  const ng = angular && [
    'test',
    angular.project,
    '--watch=false',
    '--no-progress',
    '--reporters=default',
    '--reporters=json',
    `--output-file=${resultsDir}/vitest.json`,
    ...files.flatMap((file) => ['--include', file.replace(`${angular.sourceRoot}/`, '')]),
    ...(request.debug ? [`--runner-config=${resultsDir}/baku-vitest.config.mjs`] : []),
  ];
  const vitest = ng || [
    'run',
    ...files,
    '--reporter=default',
    '--reporter=json',
    `--outputFile.json=${resultsDir}/vitest.json`,
    ...(request.debug ? ['--no-file-parallelism', '--testTimeout=0', '--hookTimeout=0'] : []),
    // As testing/coverage.rs adds them.
    ...(request.coverage
      ? [
          '--coverage.enabled',
          '--coverage.reporter=json',
          '--coverage.reportOnFailure',
          `--coverage.reportsDirectory=${resultsDir}/coverage`,
        ]
      : []),
  ];
  const spec: ProcessSpec = {
    program: dotnet ? 'dotnet' : `${cwd}/node_modules/.bin/${angular ? 'ng' : 'vitest'}`,
    args: dotnet
      ? [
          'test',
          project.legacy
            ? `${root}/${project.dir}/bin/Debug/${project.name}.dll`
            : `${root}/${project.path}`,
          '--logger',
          'trx',
          '--results-directory',
          resultsDir,
          ...(request.coverage
            ? project.coverage === 'coverlet-collector'
              ? ['--collect', 'XPlat Code Coverage']
              : ['--collect', 'Code Coverage;Format=cobertura']
            : []),
        ]
      : vitest,
    cwd,
    env: {
      BAKU_DEMO_TESTS: resultsDir,
      ...(dotnet ? {} : { FORCE_COLOR: '1', CI: '1' }),
      ...(request.debug && dotnet ? { VSTEST_HOST_DEBUG: '1' } : {}),
    },
    profile: dotnet ? 'dotnet-build' : 'npm',
  };
  return { spec, resultsDir };
}

export const demoTests = {
  discover,
  /** The demo projects are fully seen by the scan: `--list-tests` adds nothing. */
  async list(): Promise<TestCase[]> {
    await sleep(300);
    return [];
  },
  command,
  async branchChanges(root: string) {
    await sleep(80);
    return demoBranchChanges(root);
  },
  async results(resultsDir: string): Promise<TestRunReport> {
    await sleep(60);
    const run = planned.get(resultsDir);
    planned.delete(resultsDir);
    return structuredClone(run?.report ?? { results: [], found: false, othersPassed: false });
  },
};
