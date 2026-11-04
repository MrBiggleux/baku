// Benchmarks of specification §11 (issue #29, ADR 0008), in the demo mode of the production
// build served by `vite preview` (`npm run build` first), written to `bench-results.json`:
//
// - cold start: navigation start → first contentful paint, and → start page painted, in a
//   fresh browser profile each time;
// - editor: first file opened (Monaco and the C# grammar loaded on demand) → highlighted
//   viewport; the 50 000-line file the same way;
// - keystroke-to-paint p50 / p95 in the 50 000-line file (measure of scripts/bench-editor.mjs);
// - explorer of a generated 100-project solution (`/demo/generated/Generated100.sln`): click
//   on its recent entry → its project rows painted;
// - scrolling the 50 000-line file with the mouse wheel: frame intervals.
//
//   npm run build && node scripts/bench.mjs              # UI only
//   npm run build && node scripts/bench.mjs --engine     # + the engine (cargo example `bench`)
//   node scripts/bench-compare.mjs                       # against docs/bench-baseline.json
//
// Options: BAKU_URL (a running server of the build), CHROMIUM_PATH (an existing Chromium),
// BENCH_RUNS (fresh profiles per start-up measure, default 5), BENCH_KEYS (default 200),
// BENCH_CPU (CPU slowdown factor, default 1), BENCH_OUT (default bench-results.json).
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  freePort,
  launchBrowser,
  measureScrolling,
  measureTyping,
  median,
  newPage,
  openHugeFile,
  percentile,
  startServer,
} from './lib/bench.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const runs = Number(process.env.BENCH_RUNS ?? 5);
const keys = Number(process.env.BENCH_KEYS ?? 200);
const cpu = Number(process.env.BENCH_CPU ?? 1);
const out = process.env.BENCH_OUT ?? 'bench-results.json';
const round = (n) => Math.round(n * 10) / 10;
const log = (...args) => console.error(...args);

if (!process.env.BAKU_URL && !existsSync(`${root}dist/index.html`))
  throw new Error('No production build: run `npm run build` first.');

/** The start page painted: its hero in the document, then the next frame produced. */
function startupProbe() {
  const w = window;
  w.__startPage = null;
  const observer = new MutationObserver(() => {
    if (!document.querySelector('.start-hero')) return;
    observer.disconnect();
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => (w.__startPage = performance.now());
      channel.port2.postMessage(null);
    });
  });
  observer.observe(document, { childList: true, subtree: true });
}

/** Recent entry of the generated 100-project solution, in a fresh profile. */
function seedGenerated() {
  try {
    if (!localStorage.getItem('baku.workspaces'))
      localStorage.setItem(
        'baku.workspaces',
        JSON.stringify({
          state: {
            recent: [
              {
                path: '/demo/generated/Generated100.sln',
                name: 'Generated100',
                kind: 'sln',
                openedAt: new Date().toISOString(),
              },
            ],
            open: [],
            active: -1,
          },
          version: 1,
        }),
      );
  } catch {
    // No storage: the benchmark fails to find the entry.
  }
}

/**
 * Time from the next `eventType` event (its timestamp) to the frame produced after an element
 * matching `selector` appears, while `trigger` runs.
 */
async function timeToPaint(page, selector, trigger, eventType = 'click') {
  await page.evaluate(
    ({ selector, eventType }) => {
      const w = window;
      w.__paint = null;
      let start = null;
      const finish = () => {
        observer.disconnect();
        requestAnimationFrame(() => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => (w.__paint = performance.now() - start);
          channel.port2.postMessage(null);
        });
      };
      const observer = new MutationObserver(() => {
        if (document.querySelector(selector)) finish();
      });
      window.addEventListener(
        eventType,
        (e) => {
          start = e.timeStamp;
          observer.observe(document.body, { childList: true, subtree: true });
        },
        { capture: true, once: true },
      );
    },
    { selector, eventType },
  );
  await trigger();
  await page.waitForFunction(() => window.__paint !== null, null, { timeout: 60_000 });
  return page.evaluate(() => window.__paint);
}

const TOKENS = '.monaco-editor .view-line span[class*="mtk"]:not(.mtk1)';

const server = await startServer({
  url: process.env.BAKU_URL,
  preview: true,
  port: await freePort(),
});
const browser = await launchBrowser();
const results = { firstPaint: [], startPage: [], editorOpen: [], explorer: [], explorerRows: 0 };

try {
  // Cold start, then the first file of a workspace (Monaco is never on the start-up path).
  for (let i = 0; i < runs; i++) {
    const page = await newPage(browser, { cpu, init: { script: startupProbe } });
    await page.goto(server.url);
    await page.waitForFunction(() => window.__startPage !== null);
    results.startPage.push(await page.evaluate(() => window.__startPage));
    results.firstPaint.push(
      await page.evaluate(
        () =>
          performance.getEntriesByName('first-contentful-paint')[0]?.startTime ??
          performance.getEntriesByType('paint').at(-1)?.startTime ??
          0,
      ),
    );
    await page.getByText('Contoso.Shop').first().click();
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
    results.editorOpen.push(
      await timeToPaint(page, TOKENS, () => item('OrdersController.cs').dblclick(), 'dblclick'),
    );
    await page.context().close();
    log(
      `start-up ${i + 1}/${runs}: start page ${round(results.startPage.at(-1))} ms, editor ${round(results.editorOpen.at(-1))} ms`,
    );
  }

  // Explorer of a generated 100-project solution: its rows, from the click on its entry.
  for (let i = 0; i < runs; i++) {
    const page = await newPage(browser, { cpu, init: { script: seedGenerated } });
    await page.goto(server.url);
    const entry = page.getByText('Generated100').first();
    await entry.waitFor();
    results.explorer.push(
      await timeToPaint(page, '.tree-row[aria-label="Generated.Project0000"]', () => entry.click()),
    );
    results.explorerRows = await page.locator('.tree-row').count();
    await page.context().close();
    log(`explorer ${i + 1}/${runs}: ${round(results.explorer.at(-1))} ms`);
  }

  // Typing and scrolling in the 50 000-line file.
  const page = await newPage(browser, { cpu });
  await page.goto(server.url);
  const hugeOpen = await openHugeFile(page);
  const typing = await measureTyping(page, { keys });
  log(`typing: p50 ${round(percentile(typing.latencies, 50))} ms`);
  await page.keyboard.press('Control+Home');
  await page.waitForTimeout(500);
  const scrolling = await measureScrolling(page);
  await page.context().close();
  const slow = scrolling.frames.filter((f) => f > 25).length;

  const output = {
    date: new Date().toISOString(),
    machine: {
      os: `${process.platform} ${release()}`,
      cpu: cpus()[0]?.model?.trim() ?? 'unknown',
      cpus: cpus().length,
      memoryGb: Math.round(totalmem() / 2 ** 30),
      node: process.version,
    },
    browser: `Chromium ${browser.version()}${cpu > 1 ? `, CPU ×${cpu}` : ''}`,
    ui: {
      startup_first_paint_ms: round(median(results.firstPaint)),
      startup_start_page_ms: round(median(results.startPage)),
      editor_first_open_ms: round(median(results.editorOpen)),
      editor_huge_open_ms: hugeOpen,
      keystroke_p50_ms: round(percentile(typing.latencies, 50)),
      keystroke_p95_ms: round(percentile(typing.latencies, 95)),
      keystroke_frame_work_p95_ms: round(percentile(typing.frameWork, 95)),
      typing_long_tasks: typing.longTasks.length,
      explorer_100_projects_ms: round(median(results.explorer)),
      scroll_frame_p50_ms: round(percentile(scrolling.frames, 50)),
      scroll_frame_p95_ms: round(percentile(scrolling.frames, 95)),
      scroll_slow_frames_pct: round((100 * slow) / Math.max(1, scrolling.frames.length)),
    },
  };

  if (process.argv.includes('--engine')) {
    log('engine: cargo run --release -p baku-core --example bench -- --json');
    const cargo = spawnSync(
      'cargo',
      ['run', '--quiet', '--release', '-p', 'baku-core', '--example', 'bench', '--', '--json'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
    );
    if (cargo.status !== 0) throw new Error('The engine benchmark failed.');
    output.engine = JSON.parse(cargo.stdout).engine;
  }

  writeFileSync(out, `${JSON.stringify(output, null, 2)}\n`);
  console.log(JSON.stringify(output, null, 2));
  log(`Explorer rows painted: ${results.explorerRows}. Results in ${out}.`);
} finally {
  await browser.close();
  server.stop();
}
