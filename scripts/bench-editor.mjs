// Editor benchmark (issue #13, ADR 0001 spike): keystroke-to-paint latency in Monaco with
// TextMate highlighting, on the generated 50 000-line C# file of the demo engine
// (`src/Generated/Huge.cs`, src/lib/backend/demoFiles.ts), in the demo mode of the UI.
//
//   node scripts/bench-editor.mjs              # Vite dev server
//   node scripts/bench-editor.mjs --preview    # production build (`npm run build` first)
//
// Options: BAKU_URL (a running server), BAKU_PORT (default 1420), CHROMIUM_PATH (an existing
// Chromium), BENCH_CPU (CPU slowdown factor through the DevTools protocol, default 1),
// BENCH_KEYS (characters typed, default 200).
//
// Latency of a keystroke: from the `keydown` event (its timestamp, so the queueing delay
// counts) to the end of the next animation frame (requestAnimationFrame, then a message: the
// frame has been produced). It includes the wait for the next display refresh (0 to 16.7 ms at
// 60 Hz), so the work of the frame is also given apart (from the first animation frame
// callback to the frame produced: Monaco's rendering, style, layout and paint). Prints
// p50 / p95 / max, and the long tasks seen while typing. The measures are shared with
// scripts/bench.mjs (scripts/lib/bench.mjs).
import {
  launchBrowser,
  measureTyping,
  newPage,
  openHugeFile,
  percentile,
  startServer,
} from './lib/bench.mjs';

const preview = process.argv.includes('--preview');
const port = process.env.BAKU_PORT ?? '1420';
const keys = Number(process.env.BENCH_KEYS ?? 200);
const cpu = Number(process.env.BENCH_CPU ?? 1);

const server = await startServer({ url: process.env.BAKU_URL, preview, port });
const browser = await launchBrowser();
const ms = (n) => `${n.toFixed(1)} ms`;

try {
  const page = await newPage(browser, { cpu });
  await page.goto(server.url);
  const openMs = await openHugeFile(page);
  const { latencies: sorted, frameWork, longTasks } = await measureTyping(page, { keys });
  console.log(`Editor benchmark: ${keys} keys in a 50 000-line C# file (TextMate, Monaco)`);
  console.log(`  build: ${preview ? 'production (vite preview)' : 'development (vite)'}`);
  console.log(`  CPU slowdown: ×${cpu}`);
  console.log(`  open (double click → highlighted viewport): ${openMs} ms`);
  console.log(`  keystrokes measured: ${sorted.length}`);
  console.log(
    `  keystroke-to-paint: p50 ${ms(percentile(sorted, 50))}, p95 ${ms(percentile(sorted, 95))}, max ${ms(sorted.at(-1))}`,
  );
  console.log(
    `  frame work per key: p50 ${ms(percentile(frameWork, 50))}, p95 ${ms(percentile(frameWork, 95))}, max ${ms(frameWork.at(-1))}`,
  );
  console.log(
    `  long tasks while typing: ${longTasks.length}${longTasks.length ? ` (max ${ms(Math.max(...longTasks))})` : ''}`,
  );
} finally {
  await browser.close();
  server.stop();
}
