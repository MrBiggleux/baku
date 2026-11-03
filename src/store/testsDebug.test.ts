// Debugging a Vitest run (issue #47) through the stores and the demo engine: the runner's
// command goes to js-debug (store/debug.ts, `launchTests`), its worker stops at a breakpoint of
// the spec, the output reaches the run's channel, the report is read once it is continued, and
// a cancelled run stops the session. A Karma run of Angular's builders (issue #48) is a process
// whose page is opened under the debugger once Karma serves it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backend } from '../lib/backend';
import { demoContent } from '../lib/backend/demoFs';
import { addDemoSimulation, demoLine } from '../lib/backend/demoProcess';
import {
  canDebug,
  debugBlocker,
  jsTestDebugger,
  registerJsTestDebugger,
  type JsTestDebugger,
} from '../lib/tests/debug';
import type { TestProject } from '../lib/types';
import { useBreakpoints } from './breakpoints';
import { focusedOf, useDebug } from './debug';
import { useOutput } from './output';
import { testChannel, useTests } from './tests';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const SPEC = 'src/shop-web/src/app/orders/orders.service.spec.ts';

/** Waits until `check` holds (the demo engine answers on timers). */
async function until(check: () => boolean, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('debugging JavaScript tests', () => {
  let tabId: string;

  beforeEach(async () => {
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
    await useTests.getState().load(tabId);
  });

  const web = () => useTests.getState().tabs[tabId]!.views.find((v) => v.key.includes('vitest'))!;
  const workspacePath = () =>
    useWorkspace.getState().tabs.find((t) => t.id === tabId)!.workspace!.path;

  it("is offered for Vitest, Jest and Angular's Karma, not for Karma alone nor Playwright", () => {
    expect(canDebug({ framework: 'vitest' })).toBe(true);
    expect(canDebug({ framework: 'jest' })).toBe(true);
    expect(debugBlocker({ framework: 'karma' })).toBe('karma');
    const angular = { project: 'store', builder: 'karma' as const, sourceRoot: 'src' };
    expect(canDebug({ framework: 'karma', angular })).toBe(true);
    expect(debugBlocker({ framework: 'playwright' })).toBe('playwright');
    expect(canDebug({ framework: 'xunit' })).toBe(true);
  });

  it('stops in the spec, then reads the report once continued', async () => {
    const text = (await demoContent(ROOT, SPEC))!;
    const line =
      text
        .split('\n')
        .findIndex((l) => l.includes("expect(request.request.params.get('pageSize'))")) + 1;
    useBreakpoints.getState().toggle(workspacePath(), SPEC, line);

    const run = useTests.getState().run(tabId, [{ view: web(), tests: null }], { debug: true });
    await until(() => focusedOf(useDebug.getState().tabs[tabId])?.status === 'stopped');
    const session = focusedOf(useDebug.getState().tabs[tabId])!;
    // The worker of the runner: a child of `vitest`, itself a child of the launcher.
    expect(session.name).toBe('process.js [5360]');
    await until(() => !!focusedOf(useDebug.getState().tabs[tabId])?.frames.length);
    const frame = focusedOf(useDebug.getState().tabs[tabId])!.frames[0];
    expect(frame.source?.path).toBe(`${ROOT}/${SPEC}`);
    expect(frame.line).toBe(line);
    const channel = () =>
      useOutput.getState().tabs[tabId]?.channels.find((c) => c.key === testChannel(web().key));
    expect(channel()?.lines.some((l) => l.text.includes('RUN'))).toBe(true);
    expect(useTests.getState().tabs[tabId]?.run?.debug).toBe(true);

    useDebug.getState().resume(tabId);
    await run;
    const states = useTests.getState().tabs[tabId]!.states[web().key];
    expect(Object.values(states).map((s) => s.status)).toEqual([
      'passed',
      'passed',
      'passed',
      'skipped',
    ]);
    expect(useTests.getState().tabs[tabId]?.last?.cancelled).toBe(false);
    // js-debug gives no exit code: the channel ends as the report says.
    expect(channel()?.status).toBe('succeeded');
    expect(channel()?.lines.some((l) => l.text.includes('Test Files'))).toBe(true);
    expect(useDebug.getState().tabs[tabId]?.sessions ?? []).toHaveLength(0);
    useBreakpoints.getState().removeAll(workspacePath());
  });

  it('cancelling stops the debug session', async () => {
    const text = (await demoContent(ROOT, SPEC))!;
    const line =
      text
        .split('\n')
        .findIndex((l) => l.includes("expect(request.request.params.get('pageSize'))")) + 1;
    useBreakpoints.getState().toggle(workspacePath(), SPEC, line);
    const run = useTests.getState().run(tabId, [{ view: web(), tests: null }], { debug: true });
    await until(() => focusedOf(useDebug.getState().tabs[tabId])?.status === 'stopped');
    useTests.getState().cancel(tabId);
    await run;
    expect(useTests.getState().tabs[tabId]?.last?.cancelled).toBe(true);
    expect(useDebug.getState().tabs[tabId]?.sessions ?? []).toHaveLength(0);
    useBreakpoints.getState().removeAll(workspacePath());
  });
});

describe("debugging Karma specs of Angular's builders", () => {
  let tabId: string;
  let real: JsTestDebugger;

  beforeEach(async () => {
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
    real = jsTestDebugger()!;
  });

  afterEach(() => {
    registerJsTestDebugger(real);
    vi.restoreAllMocks();
  });

  it("opens Karma's page once it serves it, and closes it when Karma ends", async () => {
    const opened: { url: string; base: string }[] = [];
    const stopped: string[] = [];
    registerJsTestDebugger({
      ...real,
      openPage: (_tab, page) => {
        opened.push({ url: page.url, base: page.pathMapping['/base/'] });
        return Promise.resolve('page');
      },
      stop: (tab) => stopped.push(tab),
    });
    // `ng test --no-browsers`: Karma waits for the page, then reports once it ran.
    addDemoSimulation((spec) =>
      spec.env?.BAKU_KARMA_TEST
        ? () => ({
            steps: [
              {
                lines: [
                  demoLine([
                    '03 11 2026 16:24:37.935:INFO [karma-server]: Karma v6.4.4 server started at http://localhost:9877/',
                  ]),
                ],
                wait: 50,
              },
              {
                lines: [demoLine(['Chrome 140.0.0.0 (Linux 0.0.0): Executed 2 of 2 SUCCESS'])],
                wait: 300,
              },
            ],
            exit: 0,
          })
        : null,
    );
    const web = `${ROOT}/src/store-web`;
    vi.spyOn(backend, 'testsCommand').mockResolvedValue({
      spec: {
        program: 'ng',
        args: ['test', 'store', '--watch=false', '--no-progress', '--no-browsers'],
        cwd: web,
        env: { BAKU_KARMA_TEST: '1' },
        profile: 'npm',
      },
      resultsDir: '/demo/.results/karma',
      page: { webRoot: web, pathMapping: { '/base/': `${web}/` } },
    });
    const results = vi.spyOn(backend, 'testsResults').mockResolvedValue({
      results: [],
      found: true,
      othersPassed: true,
      summary: { total: 2, executed: 2, failed: 0, skipped: 0 },
    });
    const project: TestProject = {
      id: 'karma:src/store-web/package.json',
      name: 'store-web',
      framework: 'karma',
      platform: 'node',
      path: 'src/store-web/package.json',
      dir: 'src/store-web',
      angular: { project: 'store', builder: 'karma', sourceRoot: 'src' },
      tests: [
        { id: 'a::math > adds', name: 'adds', suite: ['a', 'math'], file: 'a', line: 2 },
        { id: 'a::math > subtracts', name: 'subtracts', suite: ['a', 'math'], file: 'a', line: 5 },
      ],
    };
    const view = { key: project.id, root: ROOT, prefix: '', project };
    await useTests.getState().run(tabId, [{ view, tests: null }], { debug: true });
    expect(opened).toEqual([{ url: 'http://localhost:9877/', base: `${web}/` }]);
    // Karma's output read for its results; its page closed with it.
    expect(results.mock.calls[0][3]).toContain('Executed 2 of 2 SUCCESS');
    expect(stopped).toEqual([tabId]);
    const states = useTests.getState().tabs[tabId]!.states[project.id];
    expect(Object.values(states).map((s) => s.status)).toEqual(['passed', 'passed']);
  });
});
