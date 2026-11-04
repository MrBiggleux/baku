// Structured log viewer benchmark (issue #57): the generated file of 1 000 000 events of the demo
// engine (`logs/generated/perf-1m.log`, events made on demand by src/lib/backend/demoLogs.ts) in
// the log viewer, in the demo mode of the UI. Measures what the UI does with a million rows: the
// first rows drawn, the frames while scrolling with the wheel, a jump to the end (End key) and to
// the middle (scroll bar), each time until the rows are drawn. The engine side (decoding,
// filters, rows of `baku_core::logs`) is measured by `cargo run --release -p baku-core --example
// logs`; the demo engine filters in the page, so its filter times are not the application's.
//
//   node scripts/bench-logs.mjs              # Vite dev server
//   node scripts/bench-logs.mjs --preview    # production build (`npm run build` first)
//
// Options: BAKU_URL (a running server), BAKU_PORT (default 1420), CHROMIUM_PATH (an existing
// Chromium), BENCH_CPU (CPU slowdown factor, default 1).
import { launchBrowser, measureScrolling, newPage, percentile, startServer } from './lib/bench.mjs';

const preview = process.argv.includes('--preview');
const port = process.env.BAKU_PORT ?? '1420';
const cpu = Number(process.env.BENCH_CPU ?? 1);

const server = await startServer({ url: process.env.BAKU_URL, preview, port });
const browser = await launchBrowser();
const ms = (n) => `${n.toFixed(1)} ms`;

/** Time until the row at `position` (aria-rowindex - 2) is drawn with its content. */
async function rowDrawn(page, position) {
  await page.waitForFunction(
    (p) => {
      const row = document.querySelector(`.log-row[aria-rowindex="${p + 2}"]`);
      return !!row && !row.classList.contains('loading');
    },
    position,
    { timeout: 30_000, polling: 'raf' },
  );
}

try {
  const page = await newPage(browser, { cpu });
  await page.goto(server.url);
  await page.getByText('Contoso.Shop').first().click();
  await page.getByRole('radio', { name: 'Files', exact: true }).click();
  await page.getByRole('button', { name: 'Show files ignored by Git' }).click();
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('logs').click();
  await item('generated').click();
  let start = Date.now();
  await item('perf-1m.log').dblclick();
  await rowDrawn(page, 999_999);
  const openMs = Date.now() - start;

  // The table follows the end: back to the top with Home, then the wheel.
  const table = page.locator('.log-table');
  await table.focus();
  await page.keyboard.press('Home');
  await rowDrawn(page, 0);
  await page.waitForTimeout(500);
  const { frames, longTasks } = await measureScrolling(page, {
    selector: '.log-table',
    steps: 120,
    delta: 600,
    interval: 16,
  });

  await table.focus();
  start = Date.now();
  await page.keyboard.press('End');
  await rowDrawn(page, 999_999);
  const endMs = Date.now() - start;

  start = Date.now();
  await table.evaluate((el) => {
    el.scrollTop = el.scrollHeight / 2;
  });
  await page.waitForFunction(
    () => {
      const rows = [...document.querySelectorAll('.log-row')];
      return rows.length > 10 && rows.every((r) => !r.classList.contains('loading'));
    },
    undefined,
    { timeout: 30_000, polling: 'raf' },
  );
  const middleMs = Date.now() - start;
  const height = await table.evaluate((el) => el.scrollHeight);

  console.log('Log viewer benchmark: 1 000 000 events (demo engine, generated on demand)');
  console.log(`  build: ${preview ? 'production (vite preview)' : 'development (vite)'}`);
  console.log(`  CPU slowdown: ×${cpu}`);
  console.log(`  open (double click → last rows drawn): ${openMs} ms`);
  console.log(`  scroll height: ${height} px`);
  console.log(
    `  wheel scrolling, frame interval: p50 ${ms(percentile(frames, 50))}, p95 ${ms(percentile(frames, 95))}, max ${ms(frames.at(-1))} (${frames.length} frames)`,
  );
  console.log(
    `  long tasks while scrolling: ${longTasks.length}${longTasks.length ? ` (max ${ms(Math.max(...longTasks))})` : ''}`,
  );
  console.log(`  End key → last rows drawn: ${endMs} ms`);
  console.log(`  jump to the middle → rows drawn: ${middleMs} ms`);
} finally {
  await browser.close();
  server.stop();
}
