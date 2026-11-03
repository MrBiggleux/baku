// Shared parts of the UI benchmarks (scripts/bench.mjs, scripts/bench-editor.mjs): the server
// of the UI in demo mode, the browser, and the measures in the page (issues #13 and #29).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

/** A free TCP port of the machine. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * The UI in demo mode: `url` when given (a running server), otherwise Vite (`preview`: the
 * production build of `dist/`) started in its own process group, stopped by `stop()`.
 */
export async function startServer({ url, preview, port }) {
  if (url) return { url, stop: () => {} };
  const address = `http://localhost:${port}/`;
  const server = spawn(
    'npx',
    ['vite', ...(preview ? ['preview'] : []), '--port', String(port), '--strictPort'],
    {
      stdio: 'ignore',
      shell: process.platform === 'win32',
      detached: process.platform !== 'win32',
    },
  );
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    try {
      ready = (await fetch(address)).ok;
    } catch {
      // Not ready yet.
    }
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const stop = () => {
    if (!server.pid) return;
    try {
      if (process.platform === 'win32') server.kill();
      else process.kill(-server.pid);
    } catch {
      // Already stopped.
    }
  };
  if (!ready) {
    stop();
    throw new Error(`The UI server did not start on ${address}`);
  }
  return { url: address, stop };
}

/** Chromium of Playwright, or the one of CHROMIUM_PATH. */
export const launchBrowser = () =>
  chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

export const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];

export const median = (values) =>
  percentile(
    [...values].sort((a, b) => a - b),
    50,
  );

/** A page of 1440 × 900 in English, its CPU optionally slowed down (DevTools protocol). */
export async function newPage(browser, { cpu = 1, init } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
  });
  if (init) await context.addInitScript(init.script, init.arg);
  const page = await context.newPage();
  if (cpu > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }
  return page;
}

/**
 * Opens the generated 50 000-line C# file of the demo (`src/Generated/Huge.cs`, about 2 MB,
 * ignored by Git): returns the time from the double click to its highlighted viewport, in ms.
 */
export async function openHugeFile(page) {
  await page.getByText('Contoso.Shop').first().click();
  await page.getByRole('radio', { name: 'Files', exact: true }).click();
  await page.getByRole('button', { name: 'Show files ignored by Git' }).click();
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Generated').click();
  const start = Date.now();
  await item('Huge.cs').dblclick();
  await page.locator('.monaco-editor .view-line span[class*="mtk"]:not(.mtk1)').first().waitFor();
  return Date.now() - start;
}

/**
 * Keystroke-to-paint in the open editor: goes to `line`, then types `keys` characters 40 ms
 * apart. A keystroke lasts from its `keydown` timestamp (queueing included) to the end of the
 * next animation frame (requestAnimationFrame, then a message: the frame has been produced);
 * the frame work is the part from the first animation frame callback to that end. Returns the
 * sorted latencies and frame works, and the long tasks seen while typing.
 */
export async function measureTyping(page, { keys = 200, line = 25000 } = {}) {
  // Monaco takes the keys in its edit context (`.native-edit-context`, the EditContext API) or,
  // without it, in its hidden textarea: a click in the text gives it the focus either way.
  await page
    .locator('.monaco-editor .view-lines')
    .first()
    .click({ position: { x: 200, y: 40 } });
  await page.keyboard.press('Control+g');
  await page.keyboard.type(String(line));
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
    (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').replace(/ /g, ' '),
  );
  if (!typed.includes(sample.trim().slice(0, 12)))
    throw new Error('The typed text is not in the editor: the measure is not valid.');
  return {
    latencies: [...result.latencies].sort((a, b) => a - b),
    frameWork: [...result.frameWork].sort((a, b) => a - b),
    longTasks: result.longTasks,
  };
}

/**
 * Scrolling of the open editor (or of the element `selector`): `steps` mouse wheel moves of
 * `delta` px, `interval` ms apart,
 * while every animation frame is timed. Returns the sorted frame intervals (ms) and the long
 * tasks.
 */
export async function measureScrolling(
  page,
  { steps = 80, delta = 240, interval = 25, selector = '.monaco-editor .view-lines' } = {},
) {
  const box = await page.locator(selector).first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(300, box.height / 2));
  await page.evaluate(() => {
    const w = window;
    w.__scroll = { frames: [], longTasks: [], running: true };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (w.__scroll.running) w.__scroll.longTasks.push(entry.duration);
    }).observe({ type: 'longtask' });
    let last = 0;
    const tick = (now) => {
      if (last) w.__scroll.frames.push(now - last);
      last = now;
      if (w.__scroll.running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(interval);
  }
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    window.__scroll.running = false;
    return window.__scroll;
  });
  return { frames: [...result.frames].sort((a, b) => a - b), longTasks: result.longTasks };
}
