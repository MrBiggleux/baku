/*
 * Demo engine: unit tests (issue #45). Contoso.Shop has an xUnit project (OrderTests,
 * ProductTests: a failure with its stack, a theory with two cases, a skipped test) and the
 * Karma specs of its Angular front-end; Fabrikam.Logging an F# xUnit test. The tests are found
 * in the demo files (their lines follow the text, as the engine's scan does), runs print what
 * `dotnet test` and `ng test` print and end with a simulated report. Nothing is ever run.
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
import { demoContent } from './demoFs';
import { addDemoSimulation, demoLine, type DemoSimulation, type DemoStep } from './demoProcess';

const RED = 1;
const GREEN = 2;
const YELLOW = 3;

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
      files: [
        'tests/Contoso.Shop.Tests/OrderTests.cs',
        'tests/Contoso.Shop.Tests/Products/ProductTests.cs',
      ],
    },
    {
      id: 'karma:src/shop-web/package.json',
      name: 'shop-web',
      framework: 'karma',
      platform: 'node',
      path: 'src/shop-web/package.json',
      dir: 'src/shop-web',
      manager: 'npm',
      files: ['src/shop-web/src/app/orders/orders.service.spec.ts'],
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
      files: ['tests/Fabrikam.Logging.Tests/SinkTests.fs'],
    },
  ],
};

/** Tests of a C# or F# demo file: test attributes, then the method (simplified scan). */
function dotnetTests(text: string, file: string): TestCase[] {
  const lines = text.split('\n');
  let namespace = /^namespace ([\w.]+);/m.exec(text)?.[1] ?? '';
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
    if (/^\s*\[<?(Fact|Theory)\b/.test(line)) attribute = { skip: line.includes('Skip') };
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

/** Tests of a Jasmine demo spec: `describe` and `it` / `xit` with a literal title. */
function specTests(text: string, file: string, dir: string): TestCase[] {
  const inside = file.slice(dir.length + 1);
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
    const test = /^\s*(x?)it\('(.+?)'/.exec(line);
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

function resultsOf(tests: readonly TestCase[], karma: boolean): TestResult[] {
  return tests.flatMap((test): TestResult[] => {
    const known = OUTCOMES[test.id];
    if (known) return known.map((r) => ({ ...r, id: test.id, suite: test.suite }));
    // Karma lists its failures only: the others are passed by the UI (`othersPassed`).
    if (karma) return [];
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
  const dll = `${root}/${project.dir}/bin/Debug/net9.0/${project.name}.dll`;
  const failed = report.results.filter((r) => r.outcome === 'failed');
  const passed = report.results.filter((r) => r.outcome === 'passed').length;
  const skipped = report.results.filter((r) => r.outcome === 'skipped');
  const steps: DemoStep[] = [
    {
      lines: [
        plain(`Test run for ${dll} (.NETCoreApp,Version=v9.0)`),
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
      `  - Failed:     ${failed.length}, Passed:     ${passed}, Skipped:     ${skipped.length}, Total:     ${report.results.length}, Duration: 61 ms - ${project.name}.dll (net9.0)`,
    ]),
  );
  steps.push({ lines: lines.slice(0, Math.ceil(lines.length / 2)), wait: 300 });
  steps.push({ lines: lines.slice(Math.ceil(lines.length / 2)), wait: 100 });
  return { steps, exit: failed.length ? 1 : 0 };
}

function karmaSimulation(run: PlannedRun): DemoSimulation {
  const total = run.tests.length;
  const skipped = run.tests.filter((t) => t.skip).length;
  return {
    steps: [
      { lines: [plain('- Generating browser application bundles (phase: setup)...')], wait: 700 },
      {
        lines: [
          demoLine([{ text: '✔', fg: GREEN }, ' Browser application bundle generation complete.']),
          plain('INFO [karma-server]: Karma v6.4.4 server started at http://localhost:9876/', {
            level: 'INFO',
          }),
          plain('INFO [launcher]: Starting browser ChromeHeadless', { level: 'INFO' }),
        ],
        wait: 700,
      },
      {
        lines: [
          demoLine([
            `Chrome Headless 141.0.0.0 (Linux x86_64): Executed ${total - skipped} of ${total} `,
            ...(skipped ? [`(skipped ${skipped}) `] : []),
            { text: 'SUCCESS', fg: GREEN, bold: true },
            ' (0.091 secs / 0.054 secs)',
          ]),
          demoLine([{ text: `TOTAL: ${total - skipped} SUCCESS`, fg: GREEN, bold: true }]),
        ],
      },
    ],
    exit: 0,
  };
}

addDemoSimulation((spec: ProcessSpec) => {
  const key = spec.env?.BAKU_DEMO_TESTS;
  const run = key ? planned.get(key) : undefined;
  if (!run) return null;
  const root = spec.cwd.slice(0, spec.cwd.length - run.request.project.dir.length - 1);
  return () =>
    run.request.project.framework === 'karma' ? karmaSimulation(run) : dotnetSimulation(run, root);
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
  const karma = project.framework === 'karma';
  const resultsDir = `/demo/.results/${nextRun++}`;
  planned.set(resultsDir, {
    request,
    tests,
    report: {
      results: resultsOf(tests, karma),
      found: true,
      othersPassed: karma,
      ...(karma
        ? {
            summary: {
              total: tests.length,
              executed: tests.filter((t) => !t.skip).length,
              failed: 0,
              skipped: tests.filter((t) => t.skip).length,
            },
          }
        : {}),
    },
  });
  const dotnet = project.platform !== 'node';
  const spec: ProcessSpec = {
    program: dotnet ? 'dotnet' : 'npx',
    args: dotnet
      ? ['test', `${root}/${project.path}`, '--logger', 'trx', '--results-directory', resultsDir]
      : ['--no-install', 'ng', 'test', '--watch=false', '--no-progress'],
    cwd: `${root}/${project.dir}`,
    env: { BAKU_DEMO_TESTS: resultsDir, ...(request.debug ? { VSTEST_HOST_DEBUG: '1' } : {}) },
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
  async results(resultsDir: string): Promise<TestRunReport> {
    await sleep(60);
    const run = planned.get(resultsDir);
    planned.delete(resultsDir);
    return structuredClone(run?.report ?? { results: [], found: false, othersPassed: false });
  },
};
