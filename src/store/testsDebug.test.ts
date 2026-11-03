// Debugging a Vitest run (issue #47) through the stores and the demo engine: the runner's
// command goes to js-debug (store/debug.ts, `launchTests`), its worker stops at a breakpoint of
// the spec, the output reaches the run's channel, the report is read once it is continued, and
// a cancelled run stops the session.
import { beforeEach, describe, expect, it } from 'vitest';
import { demoContent } from '../lib/backend/demoFs';
import { canDebug, debugBlocker } from '../lib/tests/debug';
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

  it('is offered for Vitest and Jest, not for Karma nor Playwright', () => {
    expect(canDebug({ framework: 'vitest' })).toBe(true);
    expect(canDebug({ framework: 'jest' })).toBe(true);
    expect(debugBlocker({ framework: 'karma' })).toBe('karma');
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
