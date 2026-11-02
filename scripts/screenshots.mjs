// Screenshots of the UI for the documentation and the issues (docs/screenshots), taken with
// the demo engine at 1440 × 900 (size used by the Bestiaire website). Starts the Vite dev
// server unless BAKU_URL points to a running one. CHROMIUM_PATH: an existing Chromium.
// From Makeneko (scripts/screenshots.mjs); differences: starts the server itself, scenarios
// selected by name (`npm run screenshots -- shell`).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
mkdirSync(out, { recursive: true });

let server;
let url = process.env.BAKU_URL;
if (!url) {
  url = 'http://localhost:1420/';
  server = spawn('npx', ['vite', '--port', '1420', '--strictPort'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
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

/** New page in a fresh profile (first start), with the given colour scheme and language. */
async function session(colorScheme, locale = 'fr-FR') {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme,
    locale,
  });
  await page.goto(url);
  await page.waitForTimeout(800);
  return page;
}

const shot = (page, name) => page.screenshot({ path: `${out}${name}.png` });

const scenarios = {
  // IDE shell: main tabs (one per workspace), dock panels, status bar (dark and light).
  async shell() {
    let page = await session('dark');
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Nouvel onglet' }).click();
    await page.waitForTimeout(300);
    await shot(page, 'shell-dark');
    await page.close();
    page = await session('light');
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Nouvel onglet' }).click();
    await page.getByText('Fabrikam.Logging').first().click();
    await page.waitForTimeout(400);
    await shot(page, 'shell-light');
    await page.close();
  },
};

// Settings: general (workspace tabs) and appearance (themes).
scenarios.settings = async () => {
  const page = await session('dark');
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(600);
  await shot(page, 'settings-general');
  await page.getByRole('button', { name: 'Apparence' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'settings-appearance');
  await page.close();
};

// Updates: title bar badge (the demo always publishes a newer version, found 20 s after launch)
// and the update window.
scenarios.updates = async () => {
  const page = await session('dark');
  const badge = page.locator('.update-badge');
  await badge.waitFor({ timeout: 30_000 });
  await badge.click();
  await page.waitForTimeout(600);
  await shot(page, 'updates');
  await page.close();
};

const wanted = process.argv.slice(2);
try {
  for (const [name, run] of Object.entries(scenarios))
    if (!wanted.length || wanted.includes(name)) await run();
} finally {
  await browser.close();
  server?.kill();
}
console.log(`Screenshots in ${out}`);
