// Markdown preview measurement (issue #18): the generated 5 000-line document of the demo
// engine (`docs/generated/Large.md`, src/lib/backend/demoFiles.ts) opened side by side, then
// typed into in its middle. Prints the first rendering, the renderings while typing (each one
// 150 ms after the last key) and the long tasks (performance entries `markdown:render`).
//
//   node scripts/bench-markdown.mjs              # Vite dev server
//   node scripts/bench-markdown.mjs --preview    # production build (`npm run build` first)
//
// Options: BAKU_URL (a running server), BAKU_PORT (default 1420), CHROMIUM_PATH.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const preview = process.argv.includes('--preview');
const port = process.env.BAKU_PORT ?? '1420';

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
const ms = (list) => list.map((n) => `${n.toFixed(1)} ms`).join(', ') || 'none';

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  await page.goto(url);
  await page.getByText('Contoso.Shop').first().click();
  await page.getByRole('radio', { name: 'Files', exact: true }).click();
  await page.getByRole('button', { name: 'Show files ignored by Git' }).click();
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('docs').click();
  await item('generated').click();
  await item('Large.md').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__long.push(entry.duration);
    }).observe({ type: 'longtask' });
  });

  const start = Date.now();
  await page.getByRole('radio', { name: 'Side by side' }).click();
  await page.locator('.md-body .md-block').first().waitFor();
  const shown = Date.now() - start;
  await page.waitForTimeout(3000);
  const first = await page.evaluate(() =>
    performance.getEntriesByName('markdown:render').map((e) => e.duration),
  );
  const blocks = await page.evaluate(
    () => document.querySelectorAll('.md-body > .md-block').length,
  );
  const longOpening = await page.evaluate(() => window.__long.splice(0));

  // Middle of the document: a burst of keys (one rendering), then slow keys (one each).
  await page.locator('.monaco-editor textarea').first().focus();
  await page.keyboard.press('Control+g');
  await page.keyboard.type('2500');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.waitForTimeout(500);
  await page.evaluate(() => performance.clearMeasures('markdown:render'));
  await page.keyboard.type(' typed text', { delay: 40 });
  await page.waitForTimeout(400);
  await page.keyboard.type(' more', { delay: 250 });
  await page.waitForTimeout(600);
  const typing = await page.evaluate(() =>
    performance.getEntriesByName('markdown:render').map((e) => e.duration),
  );
  const longTyping = await page.evaluate(() => window.__long.splice(0));

  console.log('Markdown preview benchmark: 5 000-line document, side by side');
  console.log(`  build: ${preview ? 'production (vite preview)' : 'development (vite)'}`);
  console.log(`  blocks: ${blocks}; preview shown ${shown} ms after the click`);
  console.log(`  first rendering: ${ms(first)}; long tasks: ${ms(longOpening)}`);
  console.log(`  renderings while typing: ${ms(typing)}; long tasks: ${ms(longTyping)}`);
} finally {
  await browser.close();
  if (server?.pid) {
    if (process.platform === 'win32') server.kill();
    else process.kill(-server.pid);
  }
}
