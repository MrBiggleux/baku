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
// p50 / p95 / max, and the long tasks seen while typing.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const preview = process.argv.includes('--preview');
const port = process.env.BAKU_PORT ?? '1420';
const keys = Number(process.env.BENCH_KEYS ?? 200);
const cpu = Number(process.env.BENCH_CPU ?? 1);

let server;
let url = process.env.BAKU_URL;
if (!url) {
  url = `http://localhost:${port}/`;
  server = spawn('npx', ['vite', ...(preview ? ['preview'] : []), '--port', port, '--strictPort'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
    detached: process.platform !== 'win32',
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      // Not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);

const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
const ms = (n) => `${n.toFixed(1)} ms`;

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  if (cpu > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }
  await page.goto(url);
  await page.getByText('Contoso.Shop').first().click();
  await page.getByRole('radio', { name: 'Files', exact: true }).click();
  await page.getByRole('button', { name: 'Show files ignored by Git' }).click();
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Generated').click();

  // Opening: double click → the last line of the viewport is painted with its tokens.
  const openStart = Date.now();
  await item('Huge.cs').dblclick();
  await page.locator('.monaco-editor .view-line span[class*="mtk"]:not(.mtk1)').first().waitFor();
  const openMs = Date.now() - openStart;

  // Middle of the file (go to line), then a new line to type in.
  const textarea = page.locator('.monaco-editor textarea').first();
  await textarea.focus();
  await page.keyboard.press('Control+g');
  await page.keyboard.type('25000');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1000);

  await page.evaluate(() => {
    const w = window;
    w.__bench = { latencies: [], frameWork: [], longTasks: [] };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.__bench.longTasks.push(entry.duration);
    }).observe({ type: 'longtask' });
    const channel = new MessageChannel();
    const pending = [];
    channel.port1.onmessage = () => {
      const key = pending.shift();
      if (!key) return;
      const end = performance.now();
      w.__bench.latencies.push(end - key.start);
      w.__bench.frameWork.push(end - key.frame);
      performance.measure('keystroke-to-paint', { start: key.start, end });
    };
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key.length !== 1) return;
        const key = { start: e.timeStamp, frame: 0 };
        pending.push(key);
        // This callback runs first in the frame (registered before Monaco's render), the
        // message after the frame is produced.
        requestAnimationFrame(() => {
          key.frame = performance.now();
          channel.port2.postMessage(null);
        });
      },
      true,
    );
  });

  // C# code without brackets or quotes (no auto-closing pairs): `var total = count + 42;`…
  const sample = 'var total = count + 42; ';
  const text = sample.repeat(Math.ceil(keys / sample.length)).slice(0, keys);
  await page.keyboard.type(text, { delay: 40 });
  await page.waitForTimeout(500);

  const result = await page.evaluate(() => window.__bench);
  const typed = await page.evaluate(() =>
    (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').replace(
      /\u00a0/g,
      ' ',
    ),
  );
  const sorted = [...result.latencies].sort((a, b) => a - b);
  const frameWork = [...result.frameWork].sort((a, b) => a - b);
  const longTasks = result.longTasks;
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
  if (!typed.includes(sample.trim().slice(0, 12)))
    throw new Error('The typed text is not in the editor: the measure is not valid.');
} finally {
  await browser.close();
  if (server?.pid) {
    if (process.platform === 'win32') server.kill();
    else process.kill(-server.pid);
  }
}
