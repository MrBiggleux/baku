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
  // Its own process group (detached), killed as a whole at the end: an orphan server would keep
  // serving an outdated list of public files to the next runs.
  server = spawn('npx', ['vite', '--port', '1420', '--strictPort'], {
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

/** Screenshot once every image (file icons…) is loaded. */
async function shot(page, name) {
  await page.waitForFunction(() => [...document.images].every((img) => img.complete));
  await page.screenshot({ path: `${out}${name}.png` });
}

const scenarios = {
  // Workspace trust (ADR 0023): the question on opening a folder, then restricted mode.
  async trust() {
    for (const [scheme, locale] of [
      ['dark', 'en-GB'],
      ['light', 'fr-FR'],
    ]) {
      const page = await session(scheme, locale);
      await page.evaluate(() =>
        localStorage.setItem(
          'baku.demo.trust',
          JSON.stringify({ '/demo/contoso-shop': 'unknown' }),
        ),
      );
      await page.reload();
      await page.waitForTimeout(800);
      await page.getByText('Contoso.Shop').first().click();
      await page.locator('.trust-dialog').waitFor();
      await page.waitForTimeout(400);
      await shot(page, `trust-${scheme}`);
      if (scheme === 'dark') {
        await page.locator('.trust-dialog .btn').first().click();
        await page.locator('.trust-dialog').waitFor({ state: 'detached' });
        await page.waitForTimeout(300);
        await shot(page, 'trust-restricted-dark');
      }
      await page.close();
    }
  },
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
  // Built-in help (F1) over a workspace: table of contents, search, first topic.
  async help() {
    const page = await session('dark');
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await page.keyboard.press('F1');
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(600);
    await shot(page, 'help-dark');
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

// Settings › Keymap (issue #28): the Rider preset, its table of shortcuts and their scopes.
scenarios.keymap = async () => {
  const page = await session('dark');
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Raccourcis clavier' }).click();
  await page.getByRole('radio', { name: 'Rider' }).click();
  await page.waitForTimeout(500);
  // The editor shortcuts, where Rider differs most from VS Code (the search reads the scopes).
  await page.getByRole('button', { name: 'Agrandir' }).click();
  await page.getByRole('searchbox').fill('éditeur');
  await page.waitForTimeout(400);
  await shot(page, 'keymap');
  await page.close();
};

// Explorer: Solution view of a .NET + Angular solution, Files view with ignored files.
scenarios.explorer = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    for (const name of ['src', 'Contoso.Shop.Api', 'Controllers', 'Contoso.Shop.Domain', 'Orders'])
      await item(name).click();
    await page.waitForTimeout(150);
    await item('tests').click();
    await item('Contoso.Shop.Tests').click();
    await item('OrderTests.cs').click();
    await page.waitForTimeout(300);
    await shot(page, `explorer-solution-${scheme}`);
    if (scheme === 'dark') {
      await page.getByRole('radio', { name: 'Fichiers', exact: true }).click();
      await page.getByRole('button', { name: 'Afficher les fichiers ignorés par Git' }).click();
      await page.waitForTimeout(200);
      for (const name of ['src', 'Contoso.Shop.Api', 'shop-web', 'src'])
        await page.getByRole('treeitem', { name, exact: true }).last().click();
      await page.waitForTimeout(300);
      await shot(page, 'explorer-files-dark');
    }
    await page.close();
  }
};

// Explorer, second stage: Dependencies of a project from the MSBuild evaluation (simulated
// workspace host), MSBuild version in the status bar.
scenarios.dependencies = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Api').click();
  await item('Dépendances').first().click();
  // Evaluated after start-up: wait for the groups.
  await item('Paquets').first().waitFor({ timeout: 15_000 });
  await item('Frameworks').first().click();
  await item('Projets').first().click();
  await item('Paquets').first().click();
  await page.waitForTimeout(400);
  await shot(page, 'explorer-dependencies-dark');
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

// Integrated terminal: the demo shell of Contoso.Shop, opened with its shortcut.
scenarios.terminal = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+Shift+Backquote');
  await page.locator('.terminal-view .xterm').waitFor();
  // A taller bottom zone, as when working in the terminal.
  const handle = await page.locator('.dock-resizer-bottom').boundingBox();
  if (handle) {
    const x = handle.x + handle.width / 2;
    await page.mouse.move(x, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, 430, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(870, 200);
  }
  await page.waitForTimeout(400);
  for (const command of ['dotnet --version', 'ls']) {
    await page.keyboard.type(command, { delay: 15 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(400);
  await shot(page, 'terminal-dark');
  await page.close();
};

// Find in files (Ctrl+Shift+F): results of `Order` in a .NET + Angular solution.
scenarios.search = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+Shift+F');
  await page.waitForTimeout(200);
  await page.keyboard.type('Order');
  await page.getByText(/résultats dans/).waitFor();
  await page.waitForTimeout(600);
  // A match selected, as when browsing the results with the keyboard.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  await shot(page, 'search-dark');
  await page.close();
};

// Editor: tabs (pinned, preview in italics), TextMate highlighting of C#, TypeScript with an
// inline Angular template, and an Angular HTML template; status bar position and language.
scenarios.editor = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
    await item('OrdersController.cs').dblclick();
    // Monaco is loaded with the first file.
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    for (const name of ['shop-web', 'src', 'app', 'orders']) await item(name).last().click();
    await page.waitForTimeout(200);
    await item('orders.component.ts').dblclick();
    await item('app.component.html').dblclick();
    for (const name of ['Contoso.Shop.Domain', 'Orders']) await item(name).click();
    await page.waitForTimeout(200);
    await item('Order.cs').click();
    await page.waitForTimeout(600);
    const tab = (name) => page.getByRole('tab', { name, exact: true });
    await tab(scheme === 'dark' ? 'orders.component.ts' : 'app.component.html').click();
    // Grammars load on demand: give the tokeniser a moment.
    await page.waitForTimeout(1200);
    await page.locator('.monaco-editor textarea').first().focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Control+Home');
    await page.waitForTimeout(300);
    await shot(page, `editor-${scheme}`);
    await page.close();
  }
};

// Monaco's own UI in the language of Baku (issue #44): the editor context menu and the find /
// replace widget in French, the context menu in Serbian.
scenarios['editor-fr'] = async () => {
  for (const [locale, name, find] of [
    ['fr-FR', 'editor-fr', true],
    ['sr-Latn-RS', 'editor-sr', false],
  ]) {
    const page = await session('dark', locale);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    const item = (label) => page.getByRole('treeitem', { name: label, exact: true });
    for (const label of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(label).click();
    await item('OrdersController.cs').dblclick();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await page.waitForTimeout(1200);
    const line = page.locator('.monaco-editor .view-line', { hasText: 'MaxPageSize = 100' });
    await line.click({ button: 'right' });
    // The "Peek" submenu open (definition, implementations, references).
    await page.locator('.monaco-menu .monaco-submenu-item').first().hover();
    await page.locator('.monaco-menu').nth(1).waitFor();
    await page.waitForTimeout(400);
    await shot(page, `${name}-contextmenu`);
    if (find) {
      await page.keyboard.press('Escape');
      await line.click();
      await page.keyboard.press('Control+H');
      await page.keyboard.type('order');
      await page.locator('.monaco-editor .find-widget.visible').waitFor();
      // The tooltip of the "match case" toggle.
      await page.locator('.monaco-editor .find-widget .monaco-custom-toggle').first().hover();
      await page.waitForTimeout(800);
      await shot(page, `${name}-find`);
    }
    await page.close();
  }
};

// Markdown preview (issue #18): README.md side by side with its preview (table, alerts,
// highlighted C#, task list), then docs/architecture.md with its Mermaid flowchart and
// sequence diagram, in both colour schemes.
scenarios.markdown = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await page.getByRole('radio', { name: 'Fichiers', exact: true }).click();
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    await item('README.md').dblclick();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    const split = page.getByRole('radio', { name: 'Côte à côte' });
    await split.click();
    // A lower bottom zone: more room for the document.
    const handle = await page.locator('.dock-resizer-bottom').boundingBox();
    if (handle) {
      const x = handle.x + handle.width / 2;
      await page.mouse.move(x, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, 860, { steps: 8 });
      await page.mouse.up();
    }
    await page.mouse.move(700, 600);
    await page.locator('.md-body pre.md-code[data-highlighted]').first().waitFor();
    if (scheme === 'dark') {
      // The architecture table, the C# block and the warning; the editor follows the preview.
      await page
        .locator('.md-preview')
        .evaluate((el) => (el.scrollTop = el.querySelector('#architecture').offsetTop - 16));
      await page.waitForTimeout(800);
      await shot(page, 'markdown-readme-dark');
    }
    await item('docs').click();
    await item('architecture.md').dblclick();
    await split.click();
    await page.mouse.move(700, 600);
    // Mermaid is loaded with the first diagram: wait for both diagrams.
    await page.locator('.md-mermaid[data-state="drawn"]').nth(1).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await shot(page, `markdown-${scheme}`);
    await page.close();
  }
};

/** Makes the bottom zone of the dock taller (its handle dragged up to `y`). */
async function tallBottom(page, y) {
  const handle = await page.locator('.dock-resizer-bottom').boundingBox();
  if (!handle) return;
  const x = handle.x + handle.width / 2;
  await page.mouse.move(x, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

// Tasks (issue #22) and Output (issue #21): the npm scripts of the Angular app and the custom
// tasks beside the coloured output of `ng build` (a warning with its clickable location), while
// `ng serve` keeps running.
scenarios.tasks = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await tallBottom(page, 400);
  // Tasks shown apart, on the right of the Output panel.
  await page.getByRole('tab', { name: 'Tâches' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Afficher à part, à droite' }).click();
  await page.waitForTimeout(300);
  const run = (command) =>
    page.locator('.task-row', { hasText: command }).getByRole('button', { name: 'Lancer' }).click();
  await run('ng serve');
  await page.waitForTimeout(400);
  await run('ng build');
  await page.waitForTimeout(3500);
  await page.mouse.move(870, 200);
  await page.waitForTimeout(300);
  await shot(page, 'tasks-dark');
  await page.close();
};

// .NET build (issue #23): Ctrl+Shift+B on Contoso.Shop, one error and two warnings in the Error
// List, badges on the projects of the explorer, the error opened in the editor, result and
// configuration in the status bar.
scenarios.build = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await tallBottom(page, 520);
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.error-row', { hasText: 'CS0246' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await page.locator('.error-row', { hasText: 'CS0246' }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('treeitem', { name: 'Contoso.Shop.Infrastructure' }).waitFor();
  await page.mouse.move(870, 140);
  await page.waitForTimeout(300);
  await shot(page, 'build-dark');
  await page.close();
};

// Compile check of .NET Framework outside Windows (issue #37): the legacy Tailspin.Intranet
// solution built with Ctrl+Shift+B, its "Compile check" badge (tooltip) in the status bar, the
// CS0246 error and the note of the skipped SSDT project in the Error List (messages shown), the
// error opened; then its help topic, opened by a click on the badge.
scenarios.netfx = async () => {
  const page = await session('dark');
  await page.getByText('Tailspin.Intranet').first().click();
  await page.waitForTimeout(400);
  await tallBottom(page, 520);
  await page.locator('.compile-check').waitFor();
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.error-row', { hasText: 'CS0246' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  await page.locator('.error-list button', { hasText: 'message' }).first().click();
  await page.locator('.error-row', { hasText: 'CS0246' }).click();
  await page.locator('.monaco-editor .view-lines').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.locator('.compile-check').hover();
  await page.waitForTimeout(700);
  await shot(page, 'netfx-dark');
  await page.locator('.compile-check').click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'netfx-help-dark');
  await page.close();
};

// Explorer context menu (issue #31): right click on a project (file operations, build, terminal,
// reveal, paths), then the "New file" dialog with its templates.
scenarios.contextmenu = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Domain').click();
  await item('Orders').click();
  await page.waitForTimeout(300);
  await item('Contoso.Shop.Domain').click({ button: 'right' });
  await page.waitForTimeout(400);
  // Hover "Nouveau fichier…" (highlighted entry).
  await page.getByRole('menuitem', { name: 'Nouveau fichier…' }).hover();
  await page.waitForTimeout(300);
  await shot(page, 'explorer-contextmenu-dark');
  await page.getByRole('menuitem', { name: 'Nouveau fichier…' }).click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.type('Customer');
  await page.waitForTimeout(500);
  await shot(page, 'explorer-newfile-dark');
  await page.close();
};

// Attached folders (issue #38): the Angular back-office attached to Contoso.Shop (Rider's
// "Attach Existing Folder"), expanded under the projects in the Solution view, a component open.
scenarios.attached = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('contoso-ui').click();
  await item('src').last().click();
  await item('app').last().click();
  await item('products').click();
  await page.waitForTimeout(200);
  await item('app.component.html').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await item('product-list.component.ts').dblclick();
  // Grammars load on demand: give the tokeniser a moment.
  await page.waitForTimeout(1200);
  // The npm scripts of its package.json are tasks of the workspace.
  await page.getByRole('tab', { name: 'Tâches' }).click();
  await page.waitForTimeout(600);
  await shot(page, 'explorer-attached-dark');
  await page.close();
};

// Error List (issue #40): the diagnostics of Contoso.Shop grouped by project, sorted by code
// (arrow in the header), the Domain group collapsed.
scenarios.errorlist = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await tallBottom(page, 430);
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.error-row', { hasText: 'CS0246' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await page.locator('.error-list-group').click();
  await page.getByRole('option', { name: 'Par projet' }).click();
  await page.locator('.error-sort', { hasText: 'Code' }).click();
  await page.locator('.error-group', { hasText: 'Contoso.Shop.Domain' }).click();
  await page.locator('.error-row', { hasText: 'CS1998' }).click();
  await page.waitForTimeout(1200);
  await page.locator('.error-grid-scroll').focus();
  await page.mouse.move(870, 140);
  await page.waitForTimeout(300);
  await shot(page, 'errorlist-dark');
  await page.close();
};

// Code intelligence (issues #24–#26, simulated Roslyn LS): the completion list of `orders.`
// with the documentation of the selected member, then a hover on a call with an analyzer
// warning (squiggle, message and quick info); the server's state in the status bar.
scenarios.intelligence = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
  await item('OrdersController.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  // A lower bottom zone: more room for the code.
  await tallBottom(page, 860);
  // Simulated download, start and project load of the server.
  await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
  await page.waitForTimeout(800);
  // Further down: the actions with the logging call (warning CA1848).
  await page.locator('.monaco-editor .view-line', { hasText: 'MaxPageSize = 100' }).click();
  await page.keyboard.press('Control+End');
  await page.waitForTimeout(400);
  const line = page.locator('.monaco-editor .view-line', { hasText: 'order.Cancel(reason' });
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('orders.', { delay: 60 });
  await page.locator('.monaco-editor .suggest-widget.visible').waitFor();
  await page.keyboard.press('ArrowDown');
  // Details of the selected item (its documentation), as Ctrl+Space shows them.
  await page.keyboard.press('Control+Space');
  await page.waitForTimeout(500);
  // Once resolved, the details show the documentation too.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(700);
  await shot(page, 'intelligence-completion-dark');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(300);
  const call = page
    .locator('.monaco-editor .view-line span span', { hasText: /^LogInformation$/ })
    .first();
  await call.hover();
  await page.locator('.monaco-editor .monaco-hover:not(.hidden)').first().waitFor();
  await page.waitForTimeout(900);
  await shot(page, 'intelligence-hover-dark');
  await page.close();
};

// TypeScript (issue #27, simulated typescript-language-server): an Angular component of the
// attached front-end, coloured by the server's semantic tokens (classes, interfaces,
// functions, parameters, properties; declarations in bold, read-only symbols in their own
// colour), with the completion list of an array and the details of the selected method; then
// the same file in the light theme.
scenarios.typescript = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    await item('contoso-ui').click();
    await item('src').last().click();
    await item('app').last().click();
    await item('products').click();
    await page.waitForTimeout(200);
    await item('product-list.component.ts').dblclick();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await tallBottom(page, 860);
    await page
      .locator('.statusbar .lsp-status[data-state="ready"]', { hasText: 'TypeScript' })
      .waitFor();
    await page.waitForTimeout(1200);
    if (scheme === 'dark') {
      const line = page.locator('.monaco-editor .view-line', { hasText: 'restock(product' });
      await line.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('const low = this.items().f', { delay: 50 });
      await page.locator('.monaco-editor .suggest-widget.visible').waitFor();
      await page.keyboard.press('Control+Space');
      await page.waitForTimeout(500);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(700);
    }
    await shot(page, `typescript-${scheme}`);
    await page.close();
  }
};

// Angular (issue #51, simulated @angular/language-server): a template of the attached
// front-end, with the completion of a `@for` variable (the fields of a `Product`); then an
// unknown property underlined, with its message (light theme).
scenarios.angular = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    await item('contoso-ui').click();
    await item('src').last().click();
    await item('app').last().click();
    await item('products').click();
    await page.waitForTimeout(200);
    await item('product-list.component.html').dblclick();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await tallBottom(page, 860);
    await page
      .locator('.statusbar .lsp-status[data-state="ready"]', { hasText: 'Angular' })
      .waitFor();
    await page.waitForTimeout(800);
    const line = page.locator('.monaco-editor .view-line', { hasText: 'product.stock' });
    await line.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    if (scheme === 'dark') {
      await page.keyboard.insertText('<td>{{ product.');
      await page.keyboard.press('Control+Space');
      await page.locator('.monaco-editor .suggest-widget.visible').waitFor();
      await page.waitForTimeout(500);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(500);
      await shot(page, 'angular-completion-dark');
    } else {
      await page.keyboard.insertText('<td>{{ product.price * discount | percent }}</td>');
      await page.locator('.monaco-editor .squiggly-error').first().waitFor();
      await page.waitForTimeout(400);
      const word = page
        .locator('.monaco-editor .view-line span span', { hasText: /^discount$/ })
        .first();
      await word.hover();
      await page.locator('.monaco-editor .monaco-hover:not(.hidden)').first().waitFor();
      await page.waitForTimeout(900);
      await shot(page, 'angular-diagnostic-light');
    }
    await page.close();
  }
};

// Go to file (issue #41): the palette on the files of the workspace and of its attached folder,
// matched letters highlighted; then `@`, the symbols of the open C# file (light theme).
scenarios.gotofile = async () => {
  let page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+P');
  await page.keyboard.type('ordcon', { delay: 40 });
  await page.locator('.palette-item').first().waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'gotofile-dark');
  await page.close();

  page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+P');
  await page.keyboard.type('OrdersController', { delay: 30 });
  await page.locator('.palette-item').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
  await page.waitForTimeout(800);
  await page.keyboard.press('Control+P');
  await page.keyboard.type('@', { delay: 30 });
  await page.locator('.palette-item').first().waitFor();
  await page.waitForTimeout(500);
  await shot(page, 'gotofile-symbols-light');
  await page.close();
};

// Rename symbol (issue #41, simulated server): F2 on the `orders` repository of the
// controller, a new name, and the preview of the edits in the open file and the closed ones.
scenarios.rename = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
  await item('OrdersController.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
  await page.waitForTimeout(800);
  // `orders` of `orders.ListAsync(…)`: the cursor on the word, then F2.
  await page
    .locator('.monaco-editor .view-line span span', { hasText: /^orders$/ })
    .first()
    .click();
  await page.keyboard.press('F2');
  await page.locator('.rename-form input').first().waitFor();
  await page.keyboard.type('repository', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.locator('.rename-file').first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'rename-dark');
  await page.close();
};

// Debugging (issue #42, simulated session): breakpoints in OrdersController.Create (one plain,
// one logpoint), F5 on Contoso.Shop (its build fails in the demo: "launch anyway"), the stop at
// the breakpoint, two steps over: current statement in the editor, the debug toolbar in the
// title bar, Variables with `order` expanded (changed values), Call Stack with the external
// code grouped, the program's output. Then the breakpoint editor of the logpoint.
scenarios.debug = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
  await item('OrdersController.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(600);
  // Down to `Create`, then a click in the glyph margin of two of its lines.
  await page.locator('.monaco-editor .view-line', { hasText: 'MaxPageSize = 100' }).click();
  await page.keyboard.press('Control+G');
  await page.keyboard.type('38');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const margin = await page.locator('.monaco-editor .glyph-margin').first().boundingBox();
  const gutter = async (text, button = 'left') => {
    const line = await page
      .locator('.monaco-editor .view-line', { hasText: text })
      .first()
      .boundingBox();
    await page.mouse.click(margin.x + margin.width / 2, line.y + line.height / 2, { button });
  };
  await gutter('var order = Order.Create(');
  await gutter('logger.LogInformation(', 'right');
  await page.getByRole('menuitem', { name: 'Ajouter un point de journalisation…' }).click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.type('Order {order.Id}: {order.Total}');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await tallBottom(page, 540);
  await page.keyboard.press('F5');
  await page.getByRole('button', { name: 'Lancer quand même' }).click({ timeout: 20000 });
  await page.locator('.monaco-editor .debug-current-line').waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  await page.keyboard.press('F10');
  await page.waitForTimeout(400);
  await page.keyboard.press('F10');
  await page.waitForTimeout(400);
  await page.keyboard.press('F10');
  await page.locator('.monaco-editor .debug-current-line').waitFor();
  await page.waitForTimeout(500);
  await page
    .locator('.value-row', { hasText: /^order/ })
    .first()
    .click();
  await page.waitForTimeout(400);
  await page
    .locator('.value-row', { hasText: /^Lines/ })
    .first()
    .click();
  await page.waitForTimeout(500);
  await page.mouse.move(870, 160);
  await page.waitForTimeout(300);
  await shot(page, 'debug-dark');
  // The other panels, through the palette: Watch (two expressions), Breakpoints, and the
  // Debug Console with the logpoint's message and an evaluation.
  const showPanel = async (name) => {
    await page.keyboard.press('Control+Shift+P');
    // The palette closed just before is still fading out: the new one is the last.
    await page.locator('.palette [role="combobox"]').last().fill(`>${name}`);
    await page.locator('.palette [role="option"]', { hasText: name }).last().click();
    await page.waitForTimeout(500);
  };
  // Continue: the logpoint writes its message, the next request stops at the breakpoint again.
  await page.keyboard.press('F5');
  await page.waitForTimeout(2600);
  await page.locator('.monaco-editor .debug-current-line').waitFor();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('F10');
    await page.waitForTimeout(350);
  }
  await showPanel('panneau : Espion');
  for (const expression of ['order.Total', 'request.Lines[1].UnitPrice']) {
    await page.getByPlaceholder('Ajouter une expression à espionner…').fill(expression);
    await page.keyboard.press('Enter');
  }
  await showPanel('panneau : Points d’arrêt');
  await showPanel('panneau : Console de débogage');
  await page.getByPlaceholder('Évaluer une expression dans le cadre sélectionné…').waitFor();
  await page.waitForTimeout(300);
  await page
    .getByPlaceholder('Évaluer une expression dans le cadre sélectionné…')
    .fill('order.Lines.Count');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await page.mouse.move(870, 160);
  await shot(page, 'debug-panels-dark');
  // The breakpoint editor of the logpoint (right click in the margin, then "edit").
  await gutter('logger.LogInformation(', 'right');
  await page.getByRole('menuitem', { name: 'Modifier le point d’arrêt…' }).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(500);
  await shot(page, 'debug-breakpoint');
  await page.close();
};

// Node.js and browser debugging (issue #43, simulated js-debug and netcoredbg sessions): the
// compound configuration "API + web" of Contoso.Shop's `.baku/launch.json` starts the ASP.NET
// Core API, `ng serve` (npm start) and Chrome together. Breakpoints in OrdersController.cs, in
// the dev server's proxy (proxy.conf.js) and in orders.component.ts (TypeScript, through the
// source maps): the three sessions stop, each with its call stack (js-debug's child sessions
// under their launcher). Then the launch configuration editor on the compound.
scenarios['debug-js'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  const margin = async () => page.locator('.monaco-editor .glyph-margin').first().boundingBox();
  /** Opens a file of the explorer. */
  const open = async (folders, file) => {
    for (const name of folders) {
      const node = item(name).last();
      if ((await node.getAttribute('aria-expanded')) !== 'true') await node.click();
    }
    await item(file).dblclick();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await page.waitForTimeout(600);
  };
  /** A breakpoint on the visible line holding `text`. */
  const breakpoint = async (text) => {
    const box = await margin();
    const line = await page
      .locator('.monaco-editor .view-line', { hasText: text })
      .first()
      .boundingBox();
    await page.mouse.click(box.x + box.width / 2, line.y + line.height / 2);
    await page.waitForTimeout(200);
  };
  await open(['src', 'shop-web'], 'proxy.conf.js');
  await breakpoint('const isOrders');
  await open(['src', 'app', 'orders'], 'orders.component.ts');
  await breakpoint('this.orders().reduce(');
  await open(['Contoso.Shop.Api', 'Controllers'], 'OrdersController.cs');
  // `Create` is further down: go to its first statement.
  await page.locator('.monaco-editor .view-line', { hasText: 'MaxPageSize = 100' }).click();
  await page.keyboard.press('Control+G');
  await page.keyboard.type('38');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await breakpoint('var order = Order.Create(');
  // The compound configuration in the debug toolbar, then F5.
  await page.locator('.debug-startup').click();
  await page.getByRole('option', { name: /API \+ web/ }).click();
  await tallBottom(page, 470);
  await page.keyboard.press('F5');
  await page.getByRole('button', { name: 'Lancer quand même' }).click({ timeout: 20000 });
  await page.waitForFunction(
    () => document.querySelectorAll('.session-row.session-stopped').length === 3,
    null,
    {
      timeout: 20000,
    },
  );
  await page.waitForTimeout(800);
  await page.mouse.move(870, 160);
  await shot(page, 'debug-js-dark');
  // The browser's session: its TypeScript frame in the editor.
  await page.locator('.session-row', { hasText: 'Contoso Shop' }).click();
  await page.waitForTimeout(300);
  await page.locator('.frame-row', { hasText: 'computation' }).first().click();
  await page.locator('.monaco-editor .debug-current-line').waitFor();
  await page.waitForTimeout(600);
  await page.mouse.move(870, 160);
  await shot(page, 'debug-js-browser-dark');
  // Stop all, then the launch configuration editor on the compound.
  await page.keyboard.press('Shift+F5');
  await page.waitForFunction(() => !document.querySelector('.session-row'), null, {
    timeout: 10000,
  });
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Configurations de lancement…' }).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(400);
  await page.locator('.launch-item', { hasText: 'Chrome' }).click();
  await page.waitForTimeout(300);
  await shot(page, 'debug-launch-dark');
  await page.close();
};

// Attach to a process (issue #67): the table of my debuggable processes, then all the processes
// of every user, sorted by user, in the maximised dialog.
scenarios['attach-process'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Attacher à un processus…' }).click();
  await page.locator('.proc-row[aria-selected]').first().waitFor();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  await shot(page, 'attach-process-dark');
  await page.getByRole('radio', { name: 'Tous les processus' }).click();
  await page.getByRole('switch', { name: '.NET et Node.js seulement' }).click();
  await page.getByRole('button', { name: 'Utilisateur', exact: true }).click();
  await page.getByRole('button', { name: 'Agrandir' }).click();
  await page.waitForTimeout(500);
  await page.locator('.proc-row', { hasText: 'Fabrikam.Billing.Api' }).click();
  await page.mouse.move(700, 120);
  await page.waitForTimeout(300);
  await shot(page, 'attach-process-all-dark');
  await page.close();
};

// Web projects as startup projects (issue #67): the launch profiles of Contoso.Shop.Api (IIS
// Express listed, not launched), then Tailspin.Intranet's legacy ASP.NET MVC application,
// marked as needing Windows and IIS Express.
scenarios['startup-web'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.locator('.debug-profile').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.locator('.debug-profile').click();
  await page.waitForTimeout(400);
  await shot(page, 'startup-web-profiles-dark');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Nouvel onglet' }).click();
  await page.getByText('Tailspin.Intranet').first().click();
  await page.waitForTimeout(2500);
  await page.locator('.debug-startup').click();
  await page.waitForTimeout(400);
  await shot(page, 'startup-web-legacy-dark');
  await page.close();
};

// Project properties (issue #33): the Build section of Contoso.Shop.Api, values with their
// origin (project file, Directory.Build.props, SDK default), per configuration.
scenarios.properties = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Api').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Propriétés' }).click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('tab', { name: 'Génération' }).waitFor({ timeout: 10000 });
  await page.getByRole('tab', { name: 'Génération' }).click();
  await page.getByRole('radio', { name: 'Release' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'properties-dark');
  await page.close();
};

// Solution editing (issue #34): the "Add" submenu of a solution folder.
const openAddMenu = async (page) => {
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('tests').click();
  await page.waitForTimeout(300);
  await item('src').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ajouter' }).hover();
  await page.waitForTimeout(400);
  await page.getByRole('menuitem', { name: 'Nouveau projet…' }).hover();
  await page.waitForTimeout(300);
};
scenarios['solution-edit'] = async () => {
  const page = await session('dark');
  await openAddMenu(page);
  await shot(page, 'solution-edit-dark');
  await page.close();
};

// The "New project" window (issues #34 and #46): the templates of `dotnet new` grouped by
// category, with their icons and language badges; the xUnit project chosen in F#, the list
// scrolled to the Desktop and Tests groups.
scenarios['solution-newproject'] = async () => {
  const page = await session('dark');
  await openAddMenu(page);
  await page.getByRole('menuitem', { name: 'Nouveau projet…' }).click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.type('Contoso.Shop.Billing.Tests');
  await page.locator('[data-template="xunit"]').click();
  await page.getByRole('dialog').getByRole('combobox', { name: 'Langage' }).click();
  await page.getByRole('option', { name: 'F#' }).click();
  await page.getByRole('group', { name: 'Bureau et mobile' }).evaluate((group) => {
    const list = group.parentElement;
    list.scrollTop = group.offsetTop - list.offsetTop;
  });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await shot(page, 'solution-newproject-dark');
  await page.close();
};

// "Add existing": a folder with a project and scripts, mirrored in the solution.
scenarios['solution-folder'] = async () => {
  const page = await session('dark');
  await openAddMenu(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page
    .getByRole('treeitem', { name: 'Contoso.Shop', exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ajouter', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Dossier existant…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.waitForTimeout(400);
  await page.keyboard.type('tools');
  await dialog.getByRole('switch').waitFor();
  await page.keyboard.press('Escape');
  await dialog.getByRole('switch').click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  await shot(page, 'solution-folder-dark');
  await page.close();
};

// Properties of a file: an HTML template embedded in its assembly, with the code that reads it.
scenarios['file-properties'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    await item('src').click();
    await item('Contoso.Shop.Infrastructure').click();
    await item('Emails').click();
    await item('order-confirmed.html').click();
    await page.keyboard.press('Alt+Enter');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Action de génération' }).click();
    await page.getByRole('option', { name: 'EmbeddedResource' }).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await shot(page, `file-properties-${scheme}`);
    await page.close();
  }
};

// NuGet package manager (issue #35): Browse with a search and the details of a package for the
// whole solution; Updates with a vulnerable and a deprecated package; the explorer's badges.
async function openNuget(scheme) {
  const page = await session(scheme);
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page
    .getByRole('treeitem', { name: 'Contoso.Shop', exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Gérer les paquets NuGet de la solution…' }).click();
  await page.getByRole('dialog').waitFor();
  return page;
}
scenarios.nuget = async () => {
  const page = await openNuget('dark');
  await page.getByRole('searchbox').fill('serilog');
  await page.getByRole('option', { name: /Serilog\.Sinks\.File/ }).click({ timeout: 10000 });
  await page.getByText('Apache-2.0').waitFor({ timeout: 10000 });
  await page.getByRole('checkbox', { name: /Contoso.Shop.Infrastructure/ }).check();
  await page.waitForTimeout(500);
  await shot(page, 'nuget-dark');
  await page.close();
};
scenarios['nuget-updates'] = async () => {
  const page = await openNuget('light');
  await page.getByRole('radio', { name: /Mises à jour/ }).click();
  await page.getByRole('option', { name: /Newtonsoft\.Json/ }).click({ timeout: 10000 });
  await page.getByText(/Version installée 12.0.3/).waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  await shot(page, 'nuget-updates-light');
  await page.keyboard.press('Escape');
  // Explorer: Dependencies › Packages of the API with its badges and the package menu.
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Api').click();
  await item('Dépendances').first().click();
  await item('Paquets').first().click();
  await page.waitForTimeout(1500);
  await item('Newtonsoft.Json').click({ button: 'right' });
  await page.waitForTimeout(300);
  await shot(page, 'nuget-explorer-light');
  await page.close();
};

scenarios['nuget-filters'] = async () => {
  // Installed packages filtered on the vulnerable ones (high severity), then the export dialog.
  const page = await openNuget('light');
  await page.getByRole('radio', { name: /Installés/ }).click();
  await page.getByRole('option', { name: /Newtonsoft\.Json/ }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /^Vulnérables/ }).click();
  await page.getByRole('button', { name: /^Élevée/ }).click();
  await page.waitForTimeout(400);
  await shot(page, 'nuget-filters-light');
  await page.getByRole('button', { name: 'Exporter…' }).click();
  await page.getByRole('dialog', { name: /Exporter les paquets/ }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'nuget-export-light');
  await page.close();
};

// Retargeting (issue #36): Contoso.Shop from net9.0 to net10.0, an internal package with
// .NET Framework files only (update offered), EF Core and ASP.NET Core aligned on .NET 10.
scenarios.retarget = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    await page
      .getByRole('treeitem', { name: 'Contoso.Shop', exact: true })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Changer le framework cible…' }).click();
    await page.getByRole('dialog').waitFor();
    await page.getByText('Contoso.Reporting 3.2.0').waitFor({ timeout: 10000 });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    await shot(page, `retarget-${scheme}`);
    await page.close();
  }
};

// Unit tests (issue #45): the Tests panel after a run, its failure selected (message, stack
// with its location), then the "Run | Debug" lenses over the tests in the editor.
scenarios.tests = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Tests');
  await page.locator('.palette [role="option"]', { hasText: 'Tests' }).last().click();
  await page.getByRole('tree', { name: 'Tests' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Lancer tous les tests' }).click();
  // Build of the test project, then its run and the Vitest specs.
  await page.locator('.tests-summary .test-count.failed').waitFor({ timeout: 30000 });
  await page.locator('.tests-summary .test-count.running').waitFor({ state: 'detached' });
  await page.getByRole('tree', { name: 'Tests' }).waitFor();
  await tallBottom(page, 330);
  await page.locator('.test-row', { hasText: 'Total_sums_the_lines' }).click();
  await page.waitForTimeout(400);
  await page.mouse.move(870, 160);
  await shot(page, 'tests-dark');
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['tests', 'Contoso.Shop.Tests']) await item(name).click();
  await item('OrderTests.cs').dblclick();
  await tallBottom(page, 600);
  await page.locator('.monaco-editor .codelens-decoration').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await page.mouse.move(870, 160);
  await shot(page, 'tests-editor-dark');
  await page.close();
};

// Debugging a JavaScript test (issue #47): a breakpoint in the Vitest spec of the Angular app,
// "Debug" on its test in the Tests panel; js-debug's worker stops in `orders.service.spec.ts`
// (call stack: launcher, `vitest`, its worker), Vitest's output in the run's channel.
scenarios['tests-debug-js'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'shop-web', 'src', 'app', 'orders']) {
    const node = item(name).last();
    if ((await node.getAttribute('aria-expanded')) !== 'true') await node.click();
  }
  await item('orders.service.spec.ts').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(800);
  const margin = await page.locator('.monaco-editor .glyph-margin').first().boundingBox();
  const target = await page
    .locator('.monaco-editor .view-line', { hasText: "params.get('pageSize')" })
    .first()
    .boundingBox();
  await page.mouse.click(margin.x + margin.width / 2, target.y + target.height / 2);
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Tests');
  await page.locator('.palette [role="option"]', { hasText: 'Tests' }).last().click();
  await page.getByRole('tree', { name: 'Tests' }).waitFor({ timeout: 10000 });
  await page.locator('.test-row', { hasText: 'sends the page size' }).waitFor({ timeout: 10000 });
  await page.locator('.test-row', { hasText: 'sends the page size' }).click();
  await page.getByRole('button', { name: 'Déboguer', exact: true }).click();
  await page.locator('.session-row.session-stopped').waitFor({ timeout: 20000 });
  await page.locator('.monaco-editor .debug-current-line').waitFor({ timeout: 10000 });
  await tallBottom(page, 520);
  await page.waitForTimeout(900);
  await page.mouse.move(870, 160);
  await shot(page, 'tests-debug-js-dark');
  // Continued: the run ends, its results in the Tests panel.
  await page.keyboard.press('F5');
  await page.waitForFunction(() => !document.querySelector('.session-row'), null, {
    timeout: 10000,
  });
  await page.close();
};

/** Contoso.Shop's tests run with coverage from the Coverage panel; the page with its results. */
async function coverageRun() {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Couverture');
  await page.locator('.palette [role="option"]', { hasText: 'Couverture' }).last().click();
  await page.getByRole('button', { name: 'Lancer tous les tests avec la couverture' }).waitFor();
  // The tests are discovered when the panel's button is first enabled.
  await page.waitForFunction(
    () =>
      !document.querySelector(
        '.cov-panel button[aria-label="Lancer tous les tests avec la couverture"]:disabled',
      ),
    null,
    { timeout: 20000 },
  );
  await page.getByRole('button', { name: 'Lancer tous les tests avec la couverture' }).click();
  // Build, the xUnit project with coverlet.collector, then shop-web with coverage-v8.
  await page.getByRole('treegrid', { name: 'Couverture' }).waitFor({ timeout: 40000 });
  await page.waitForFunction(() => !document.querySelector('.tests-summary .running'), null, {
    timeout: 40000,
  });
  await page.getByRole('treegrid', { name: 'Couverture' }).waitFor();
  return page;
}

// Code coverage (issue #77): the Coverage panel after a run with coverage of Contoso.Shop
// (projects, then files: lines with their bars, branches, lines never run), sorted by lines,
// then the coverage of the lines changed on the branch.
scenarios.coverage = async () => {
  const page = await coverageRun();
  await tallBottom(page, 360);
  await page.locator('.cov-sort', { hasText: 'Lignes' }).click();
  await page.locator('.cov-row', { hasText: 'Order.cs' }).first().click();
  await page.waitForTimeout(400);
  await page.mouse.move(870, 160);
  await shot(page, 'coverage-dark');
  await page
    .getByRole('button', { name: 'Couverture des lignes modifiées sur la branche' })
    .click();
  await page.locator('.cov-row.diff').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(300);
  await shot(page, 'coverage-diff-dark');
  await page.close();
};

// The coverage in the editor (issue #77): Order.cs opened from the Coverage panel, its bands
// (covered, striped where a branch was never taken, hollow where never run) and line tints,
// beside the "Run | Debug | Coverage" lenses of the tests.
scenarios['coverage-editor'] = async () => {
  const page = await coverageRun();
  await page.locator('.cov-row', { hasText: 'Order.cs' }).first().dblclick();
  await page.locator('.monaco-editor .cov-band').first().waitFor({ timeout: 15000 });
  await tallBottom(page, 640);
  await page.waitForTimeout(700);
  await page.mouse.move(870, 160);
  await shot(page, 'coverage-editor-dark');
  await page.close();
};

/** Contoso.Shop with the Entity Framework panel shown, its context selected. */
async function efPanel() {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>Entity Framework : afficher');
  await page.locator('.palette [role="option"]', { hasText: 'afficher le panneau' }).last().click();
  await page.locator('.ef-row.ef-row-context').first().waitFor({ timeout: 15000 });
  await page.locator('.ef-row.ef-row-context').first().click();
  return page;
}

/** The model of `ShopDbContext`, built and read by the (demo) probe, opened as a document. */
async function efModel() {
  const page = await efPanel();
  // The demo's API project does not build (its Error List): the context's own project starts.
  await page.locator('.ef-startup-select').click();
  await page.getByRole('option', { name: 'Contoso.Shop.Infrastructure' }).click();
  await page.getByRole('button', { name: 'Ouvrir le modèle' }).click();
  await page.locator('.ef-entity').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(300);
  return page;
}

// Boards of the Arduino ecosystem (ADR 0019): the WeatherStation sketch, the board and port in
// the title bar, a Verify with its warning in the Error List and the memory use in the Output.
scenarios['boards-upload'] = async () => {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(400);
  await page.getByText('WeatherStation.ino').first().click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await page.waitForTimeout(2600);
  await page.mouse.move(700, 60);
  await shot(page, 'boards-upload-dark');
  await page.close();
};

// Code assistance in sketches (E-M3): arduino-language-server in front of Arduino's clangd, the
// members of `Serial` completed with their documentation, an unused variable underlined.
scenarios['arduino-completion'] = async () => {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(400);
  await page.getByText('WeatherStation.ino').first().click();
  await page.waitForTimeout(800);
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  // The server downloads, builds the sketch, then publishes its diagnostics.
  await page.waitForTimeout(3500);
  // End of `Serial.begin(115200);` (line 14), then a new line.
  await page
    .locator('.monaco-editor .view-lines')
    .first()
    .click({ position: { x: 300, y: 242 } });
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Serial.pr', { delay: 60 });
  await page.locator('.suggest-widget .monaco-list-row').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  await shot(page, 'arduino-completion-dark');
  await page.close();
};

// Debugging a sketch (E-M4): the WeatherStation on an UNO R4 Minima, Debug in the title bar
// compiles it for debugging, (simulated) probe-rs writes it to the board, and a breakpoint of
// `loop()` stops core 0: the current line, `reading` expanded in Variables, the call stack down
// to the core's `main()`, the sketch's RTT text in the Output.
scenarios['arduino-debug'] = async () => {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(400);
  await page.getByText('WeatherStation.ino').first().click();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(800);
  await page.locator('.boards-board').click();
  await page.getByRole('option', { name: /Arduino UNO R4 Minima/ }).click();
  await page.waitForTimeout(600);
  // Down to the end of `loop()`.
  await page.locator('.monaco-editor .view-line', { hasText: 'void setup()' }).click();
  await page.keyboard.press('Control+G');
  await page.keyboard.type('44');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const margin = await page.locator('.monaco-editor .glyph-margin').first().boundingBox();
  const line = await page
    .locator('.monaco-editor .view-line', { hasText: 'Serial.print("temperature:")' })
    .first()
    .boundingBox();
  await page.mouse.click(margin.x + margin.width / 2, line.y + line.height / 2);
  await page.waitForTimeout(300);
  await tallBottom(page, 520);
  await page.getByRole('button', { name: 'Déboguer' }).click();
  await page.locator('.monaco-editor .debug-current-line').waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  // Two more readings: their RTT lines in the Output, the values that follow.
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('F5');
    await page.waitForTimeout(1400);
    await page.locator('.monaco-editor .debug-current-line').waitFor({ timeout: 10000 });
  }
  await page.waitForTimeout(400);
  await page
    .locator('.value-row', { hasText: /^reading/ })
    .first()
    .click();
  await page.waitForTimeout(500);
  await page.mouse.move(870, 160);
  await page.waitForTimeout(300);
  await shot(page, 'arduino-debug-dark');
  await page.close();
};

// Boards manager (ADR 0019): the cores of the package indexes, installed ones first, with
// their boards; install, update and remove.
scenarios['boards-manager'] = async () => {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('gérer les cœurs');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  await wideLeft(page, 420);
  await page.waitForTimeout(300);
  await shot(page, 'boards-manager-dark');
  await page.close();
};

// Library manager (ADR 0019, E-M3): the installed libraries with those of the UNO's core,
// Servo included in the open sketch, the examples of LiquidCrystal in their menu.
scenarios['arduino-libraries'] = async () => {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(400);
  await page.getByText('WeatherStation.ino').first().click();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(800);
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('gérer les bibliothèques');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.locator('.boards-library').first().waitFor({ timeout: 10000 });
  await wideLeft(page, 440);
  await page.waitForTimeout(300);
  const servo = page.locator('.boards-library', { hasText: 'Servo' });
  await servo.getByRole('button', { name: 'Inclure dans le sketch' }).click();
  await page.waitForTimeout(900);
  const lcd = page.locator('.boards-library', { hasText: 'LiquidCrystal' });
  await lcd.getByRole('button', { name: 'Exemples' }).click();
  // The pointer away: the button's tooltip would cover the menu.
  await page.mouse.move(900, 760);
  await page.waitForTimeout(500);
  await shot(page, 'arduino-libraries-dark');
  await page.close();
};

// Serial Monitor (ADR 0019, E-M2): the UNO's port opened from the boards toolbar, the
// WeatherStation's lines with their times, a command typed and its answer.
async function serialMonitor() {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(400);
  await page.getByText('WeatherStation.ino').first().click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Moniteur série : ouvrir le port de la carte' }).click();
  await page.locator('.serial-line').first().waitFor({ timeout: 15000 });
  await tallBottom(page, 400);
  return page;
}

scenarios['serial-monitor'] = async () => {
  const page = await serialMonitor();
  await page.getByRole('button', { name: 'Horodatage' }).click();
  await page.waitForTimeout(1500);
  const input = page.getByRole('textbox', { name: 'Envoyer à la carte' });
  await input.fill('status');
  await input.press('Enter');
  await page.waitForTimeout(1800);
  await page.mouse.move(700, 60);
  await shot(page, 'serial-monitor-dark');
  await page.close();
};

// Serial Plotter: the temperature and humidity of the same board as curves.
scenarios['serial-plotter'] = async () => {
  const page = await serialMonitor();
  await page.getByRole('radio', { name: 'Courbes' }).click();
  await page.waitForTimeout(9000);
  await page.mouse.move(700, 60);
  await shot(page, 'serial-plotter-dark');
  await page.close();
};

// USB Devices (E-M2): the boards with their serial ports first, the UNO's descriptors, then a
// Raspberry Pi Pico plugged in BOOTSEL mode (a drive, no port), marked as new.
scenarios['usb-devices'] = async () => {
  const page = await session('dark');
  await page.getByText('WeatherStation').first().click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('Périphériques USB');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.locator('.device-row').first().waitFor({ timeout: 15000 });
  await wideLeft(page, 400);
  await page.getByRole('button', { name: 'Détails de Arduino Uno' }).click();
  await page.locator('.device-row.fresh').waitFor({ timeout: 15000 });
  await page.waitForTimeout(700);
  await page.mouse.move(870, 300);
  await shot(page, 'usb-devices-dark');
  await page.close();
};

// Entity Framework manager (ADR 0018): the EF panel (project, context, entities) and the model
// of `ShopDbContext` as a document: tables, properties and columns, keys, relations, indexes.
scenarios['ef-model'] = async () => {
  const page = await efModel();
  await wideLeft(page, 400);
  await page.locator('.ef-row.ef-row-entities').first().click();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await page.mouse.move(870, 160);
  await shot(page, 'ef-model-dark');
  await page.close();
};

// The diagram of the model (viewer of #54): owned lines, the foreign key to Product, PK / FK
// marks; one entity moved by the keyboard (positions saved in .baku/ef/).
scenarios['ef-diagram'] = async () => {
  const page = await efModel();
  await page.getByRole('radio', { name: 'Diagramme' }).click();
  await page.locator('.dg-node').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  const product = page.locator('.dg-node', { hasText: 'Product' }).first();
  const box = await product.boundingBox();
  if (box) {
    await page.mouse.move(box.x + 40, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y - 60, { steps: 10 });
    await page.mouse.up();
  }
  await page.waitForTimeout(400);
  await page.mouse.move(870, 860);
  await shot(page, 'ef-diagram-dark');
  await page.close();
};

// Migrations of `ShopDbContext` with their status (applied, pending) read by `dotnet ef`, beside
// the model; then the confirmation of `database update`, which names the server and the
// database (never the connection string or its password).
scenarios['ef-migrations'] = async () => {
  const page = await efModel();
  await wideLeft(page, 470);
  await page.locator('.ef-row.ef-row-migrations').first().click();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(
    () => document.querySelectorAll('.ef-row.ef-row-migration').length >= 3,
    null,
    { timeout: 15000 },
  );
  await page.waitForTimeout(500);
  await page.locator('.ef-row.ef-row-migration').last().click();
  await page.mouse.move(870, 860);
  await shot(page, 'ef-migrations-dark');
  await page.getByRole('button', { name: 'Mettre à jour la base de données' }).click();
  await page.getByRole('dialog').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await shot(page, 'ef-update-dark');
  await page.close();
};

/** Widens the left dock zone (its resizer dragged to `x`). */
async function wideLeft(page, x) {
  const handle = await page.locator('.dock-resizer-left').boundingBox();
  if (!handle) return;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

// Angular's test builders (issue #48): the attached back-office `contoso-ui` is an Angular 21
// app whose `test` target uses `@angular/build:unit-test`; its project ("Vitest · ng test") runs
// through `ng test`, its results in the Tests panel, then the builder's and Vitest's output in
// the run's channel.
scenarios['angular-tests'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Tests');
  await page.locator('.palette [role="option"]', { hasText: 'Tests' }).last().click();
  await page.getByRole('tree', { name: 'Tests' }).waitFor({ timeout: 10000 });
  // The back-office's specs only (a filter keeps their groups open).
  await page.getByRole('searchbox', { name: 'Filtrer les tests' }).fill('app/products');
  const project = page.locator('.test-row.project', { hasText: 'contoso-ui' });
  await project.waitFor({ timeout: 10000 });
  await project.click();
  await page
    .getByRole('tabpanel', { name: 'Tests' })
    .getByRole('button', { name: 'Lancer', exact: true })
    .first()
    .click();
  const test = page.locator('.test-row', { hasText: 'highlights five items or fewer' });
  await test.waitFor({ timeout: 10000 });
  await page.locator('.tests-summary .test-count.passed').waitFor({ timeout: 30000 });
  await page.locator('.tests-summary .test-count.running').waitFor({ state: 'detached' });
  await page.getByRole('tree', { name: 'Tests' }).waitFor();
  await tallBottom(page, 330);
  await test.click();
  await page.waitForTimeout(400);
  await page.mouse.move(870, 160);
  await shot(page, 'angular-tests-dark');
  await page.getByRole('tab', { name: 'Sortie' }).click();
  await page.waitForTimeout(500);
  await page.mouse.move(870, 160);
  await shot(page, 'angular-tests-output-dark');
  await page.close();
};

// Jira, GitHub and Confluence (issues #49, #56): the built-in plugins, enabled (off by default)
// as the integrations turned on before them are (`baku.integrations`, moved once by
// src/plugins/migrate.ts), with the simulated sites and account of the demo engine.
async function integrationsSession(colorScheme) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme,
    locale: 'fr-FR',
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('baku.shots.seeded')) return;
    sessionStorage.setItem('baku.shots.seeded', '1');
    const enabled = { jira: true, confluence: true, github: true, webhooks: true };
    localStorage.setItem('baku.integrations', JSON.stringify({ state: { enabled }, version: 1 }));
  });
  await page.goto(url);
  await page.waitForTimeout(800);
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(600);
  return page;
}
/** Shows a plugin's view from the palette (`Vue : Jira · Tickets`). */
async function showView(page, name) {
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill(`>Vue : ${name}`);
  await page.locator('.palette [role="option"]', { hasText: name }).last().click();
  await page.locator('.plugin-view-item').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
}
async function openOrders(page) {
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
  await item('OrdersController.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(800);
}
/** Widens the right zone of the dock (the Plugin views panel). */
async function wideRight(page, x) {
  const handle = await page.locator('.dock-resizer-right').boundingBox();
  if (!handle) return;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}
/** Selects an item of the plugin view and waits for its detail. */
async function selectItem(page, text, detail) {
  await page.locator('.plugin-view-item', { hasText: text }).first().click();
  await page.locator('.plugin-view-detail', { hasText: detail }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
}
/** Picks a value in one of the lists of a view's bar. */
async function chooseInBar(page, label, option) {
  await page.locator('.plugin-view-bar [role="combobox"]', { hasText: label }).first().click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await page.waitForTimeout(800);
}

// Jira: my open issues, the issue of the branch first, the detail of SHOP-142 with its buttons;
// then a key in the code, linked, with its hover card; the plugin's sites in Settings › Plugins.
scenarios.jira = async () => {
  const page = await integrationsSession('dark');
  await openOrders(page);
  await showView(page, 'Jira · Tickets');
  await wideRight(page, 860);
  await selectItem(page, 'Paginate the orders API', 'Acceptance criteria');
  await page.mouse.move(700, 880);
  await shot(page, 'jira-dark');
  // A key typed in a comment of the code: a link with its card.
  const line = page.locator('.monaco-editor .view-line', { hasText: 'MaxPageSize = 100' });
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' // SHOP-142: from the options');
  await page.waitForTimeout(1500);
  const link = page.locator('.monaco-editor .detected-link', { hasText: 'SHOP-142' }).first();
  await link.waitFor({ timeout: 10000 });
  await link.hover({ position: { x: 6, y: 4 } });
  await page.locator('.monaco-hover', { hasText: 'Paginate' }).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await shot(page, 'jira-editor-dark');
  // The sites of the plugin, in Settings › Plugins (Settings › Integrations before #56).
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  await page.getByRole('button', { name: 'Plugins', exact: true }).click();
  const card = page.locator('.plugin-card', { hasText: 'baku.jira' });
  await card.locator('summary', { hasText: 'Réglages du plugin' }).click();
  await card.locator('.plugin-list-item').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot(page, 'plugins-jira-settings');
  await page.close();
};

// Jira writes (issue #56): "Change status…" lists the transitions of SHOP-142; "Ready for
// review", then a comment in Markdown: the detail shows the new status and the comment.
scenarios['jira-transition'] = async () => {
  const page = await integrationsSession('dark');
  await openOrders(page);
  await showView(page, 'Jira · Tickets');
  await wideRight(page, 860);
  await selectItem(page, 'Paginate the orders API', 'Acceptance criteria');
  await page.locator('.plugin-detail-actions button', { hasText: 'Changer l’état' }).click();
  await page.locator('.plugin-pick-list [role="option"]').first().waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'jira-transition-dark');
  await page.locator('.plugin-pick-list [role="option"]', { hasText: 'Ready for review' }).click();
  await page.locator('.plugin-view-item', { hasText: 'In Review' }).first().waitFor();
  await page.locator('.plugin-detail-actions button', { hasText: 'Commenter' }).click();
  await page
    .locator('.plugin-input textarea')
    .fill('Ready for review: `pageSize` is read from `OrdersOptions`, **100** at most.');
  await page.waitForTimeout(300);
  await shot(page, 'jira-comment-dark');
  await page.keyboard.press('Control+Enter');
  await page
    .locator('.plugin-view-detail', { hasText: 'read from OrdersOptions' })
    .waitFor({ timeout: 10000 });
  await page.locator('.plugin-view-detail').evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await page.waitForTimeout(500);
  await shot(page, 'jira-commented-dark');
  await page.close();
};

// GitHub: pull requests with their checks, the review threads of #57 in the editor; the Actions
// run of #57 with the log of its failed job in the output (log engine: levels, build locations).
scenarios.github = async () => {
  const page = await integrationsSession('dark');
  await openOrders(page);
  await showView(page, 'GitHub · GitHub');
  await wideRight(page, 900);
  await selectItem(page, '#57', 'Pages of 1 to 100');
  await page.locator('.plugin-detail-actions button', { hasText: 'fils de revue' }).click();
  await page.locator('.monaco-editor .plugin-thread-glyph').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  await page.mouse.move(700, 880);
  await shot(page, 'github-dark');
  await chooseInBar(page, 'Pull requests', 'Actions');
  await page.locator('.plugin-view-item', { hasText: 'CI #412' }).first().click();
  const job = page.locator('.plugin-view-item', { hasText: 'dotnet (build, tests)' }).first();
  await job.waitFor({ timeout: 10000 });
  await job.click();
  await page.locator('.plugin-detail-actions button', { hasText: 'Afficher le journal' }).click();
  await page.locator('.output-panel, .output').first().waitFor({ timeout: 10000 });
  await page.getByText('error CS1503').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await shot(page, 'github-actions-dark');
  await page.close();
};

// Confluence: a search with the excerpts of Cloud, and a page read in Markdown (read-only).
scenarios.confluence = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await integrationsSession(scheme);
    await showView(page, 'Confluence · Pages');
    await wideRight(page, 820);
    await page.locator('.plugin-view-search input').fill('orders');
    await page.waitForTimeout(900);
    await selectItem(page, 'Orders API', 'Endpoints');
    await page.locator('.plugin-view-detail table').waitFor({ timeout: 10000 });
    await page.mouse.move(500, 800);
    await page.waitForTimeout(300);
    await shot(page, `confluence-${scheme}`);
    await page.close();
  }
};

// Markdown editing (issue #74): a table typed at the end of README.md, aligned by "Format the
// table", a task list continued by Enter, a link to a missing file underlined, and the
// preview beside it with the workspace's image (docs/images/overview.png, read in base64).
scenarios['markdown-editing'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  await page.getByRole('radio', { name: 'Fichiers', exact: true }).click();
  await page.getByRole('treeitem', { name: 'README.md', exact: true }).dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.getByRole('radio', { name: 'Côte à côte' }).click();
  // The workspace's image, read in base64.
  await page.locator('.md-preview img[src^="data:"]').waitFor({ timeout: 15000 });
  await page.locator('.monaco-editor .view-lines').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+End');
  for (const line of [
    '',
    '## Status',
    '',
    '| Step | Owner | Done |',
    '|:--|--|:-:|',
    '| Paging | Ana | yes |',
    '| Payments with Stripe | Léa | no |',
  ])
    await page.keyboard.type(`${line}\n`, { delay: 5 });
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>Markdown : mettre en forme');
  await page
    .locator('.palette [role="option"]', { hasText: 'mettre en forme le tableau' })
    .first()
    .click();
  await page.waitForTimeout(400);
  await page.locator('.monaco-editor .view-lines').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n- [x] Orders paging', { delay: 5 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Read [the spec](docs/spec.md)', { delay: 5 });
  // Diagnostics (broken link, markdownlint) and the preview follow the typing.
  await page.locator('.monaco-editor .squiggly-warning').first().waitFor({ timeout: 15000 });
  await page.keyboard.press('Home');
  // The focused edit context can scroll the editor's containers sideways: put them back.
  await page.evaluate(() => {
    const editor = document.querySelector('.monaco-editor');
    for (const el of [...editor.querySelectorAll('*')].filter((e) => e.scrollLeft > 0))
      el.scrollLeft = 0;
  });
  await page.waitForTimeout(800);
  await page
    .locator('.md-preview')
    .evaluate((el) => (el.scrollTop = el.querySelector('img')?.offsetTop - 120 || el.scrollHeight));
  await page.mouse.move(700, 880);
  await page.waitForTimeout(600);
  await shot(page, 'markdown-editing-dark');
  await page.close();
};

// Jira in daily work (issue #74): the active sprint of the SHOP board by columns, the detail of
// SHOP-142 with its sub-tasks, linked issues and attachments, the branch's issue in the status
// bar.
scenarios['jira-sprint'] = async () => {
  const page = await integrationsSession('dark');
  await showView(page, 'Jira · Tickets');
  await wideRight(page, 820);
  await chooseInBar(page, 'Tickets ouverts de SHOP', 'Sprint actif');
  const sprint = page.locator('.plugin-view-item', { hasText: 'Sprint 31' }).first();
  await sprint.waitFor({ timeout: 10000 });
  await sprint.click();
  await page.keyboard.press('ArrowRight');
  for (const column of ['In Progress', 'In Review']) {
    await page.locator('.plugin-view-item', { hasText: column }).first().click();
    await page.keyboard.press('ArrowRight');
  }
  await selectItem(page, 'Paginate the orders API', 'Acceptance criteria');
  await page.locator('.plugin-view-detail', { hasText: 'orders-page2.har' }).waitFor();
  await page
    .locator('.plugin-view-detail')
    .evaluate((el) => (el.scrollTop = el.querySelector('h4')?.offsetTop ?? 0));
  await page.mouse.move(500, 880);
  await page.waitForTimeout(500);
  await shot(page, 'jira-sprint-dark');
  await page.close();
};

// Confluence in daily work (issue #74): the page tree of the bound space ENG, the spec of the
// branch's issue under "Orders API", read in Markdown.
scenarios['confluence-tree'] = async () => {
  const page = await integrationsSession('dark');
  await showView(page, 'Confluence · Pages');
  await wideRight(page, 820);
  await chooseInBar(page, 'Recherche', 'Arborescence');
  const orders = page.locator('.plugin-view-item', { hasText: 'Orders API' }).first();
  await orders.waitFor({ timeout: 10000 });
  await orders.click();
  await page.keyboard.press('ArrowRight');
  await selectItem(page, 'Orders paging (SHOP-142)', 'SHOP-142');
  await page.mouse.move(500, 880);
  await page.waitForTimeout(400);
  await shot(page, 'confluence-tree-dark');
  await page.close();
};

// Code actions (issue #50, simulated Roslyn): `Guid.NewGuid()` selected in Order.Create, then
// Alt+Enter: quick fixes and refactorings, Roslyn's nested variants listed under their parent;
// the variant that adds a parameter and updates the call sites opens the preview of its edits
// in the three files.
scenarios.codeactions = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Domain', 'Orders']) await item(name).click();
  await item('Order.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
  await page.waitForTimeout(800);
  // Find selects the text; Escape leaves the selection in the editor.
  await page.locator('.monaco-editor .view-line', { hasText: 'Order Create(' }).click();
  await page.keyboard.press('Control+F');
  await page.keyboard.type('Guid.NewGuid()', { delay: 20 });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.keyboard.press('Alt+Enter');
  await page.locator('.action-widget .monaco-list-row.action').first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'codeactions-dark');
  await page.locator('.action-widget .monaco-list-row.action', { hasText: 'call sites' }).click();
  await page.locator('.rename-file').first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'codeactions-preview-dark');
  await page.close();
};

// Search everywhere (issue #50): Shift twice over a workspace whose C# server runs: types, files,
// symbols and actions of the query in the All tab (recent items first); then the Text tab, in
// the light theme. Prints the time of the file index's first answer.
scenarios['search-everywhere'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
    await item('OrdersController.cs').dblclick();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
    await page.waitForTimeout(800);
    await page.keyboard.press('Shift');
    await page.keyboard.press('Shift');
    await page.locator('.everywhere').waitFor();
    if (scheme === 'dark') {
      await page.keyboard.type('order', { delay: 60 });
      await page.locator('.everywhere-item').first().waitFor();
      await page.waitForSelector('.everywhere[data-files-ms]');
      await page.waitForTimeout(700);
      const ms = await page.locator('.everywhere').getAttribute('data-files-ms');
      console.log(`search everywhere: first files ${ms} ms after the last key`);
      await shot(page, 'search-everywhere-dark');
    } else {
      for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
      await page.keyboard.type('Cancel', { delay: 40 });
      await page.locator('.everywhere-item').first().waitFor();
      await page.waitForTimeout(800);
      await shot(page, 'search-everywhere-text-light');
    }
    await page.close();
  }
};

// Diagrams (issue #54): the project dependencies of Contoso.Shop (Api selected, its dependencies
// highlighted), the class diagram of the Orders domain (explorer menu of the folder), and the
// usages of `OrderService.PlaceOrder` (editor menu), one caller expanded.
async function openDiagramWindow(page) {
  await page.locator('.diagram-window .dg-node').first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Agrandir' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Ajuster à la fenêtre' }).click();
  await page.waitForTimeout(400);
}

scenarios['diagram-projects'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page
    .getByRole('treeitem', { name: 'Contoso.Shop', exact: true })
    .first()
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Diagramme des dépendances' }).click();
  await openDiagramWindow(page);
  await page.locator('.dg-node-head', { hasText: 'Contoso.Shop.Api' }).first().click();
  await page.getByRole('radio', { name: 'Dépendances' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'diagram-projects');
  await page.close();
};

scenarios['diagram-classes'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Domain').click();
  await item('Orders').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Diagramme de classes' }).click();
  await openDiagramWindow(page);
  await page.locator('.dg-node-head', { hasText: 'IOrderRepository' }).first().click();
  await page.waitForTimeout(400);
  await shot(page, 'diagram-classes');
  await page.close();
};

scenarios['diagram-usages'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Domain', 'Orders']) await item(name).click();
  await item('OrderService.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor({ timeout: 20000 });
  const name = page.locator('.monaco-editor .view-line span', { hasText: /^PlaceOrder$/ }).first();
  await name.click();
  await name.click({ button: 'right' });
  await page.waitForTimeout(500);
  const entry = page.getByRole('menuitem', { name: 'Afficher le diagramme des utilisations' });
  await entry.hover();
  await page.waitForTimeout(200);
  await entry.click();
  await openDiagramWindow(page);
  // One level more: the callers of Reorder.
  await page.locator('.dg-node-head', { hasText: 'Reorder' }).first().click();
  await page
    .locator('.diagram-details')
    .getByRole('button', { name: 'Afficher les appelants' })
    .click();
  await page.locator('.dg-node', { hasText: 'Again' }).first().waitFor();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Ajuster à la fenêtre' }).click();
  await page.locator('.dg-node-head', { hasText: 'PlaceOrder' }).first().click();
  await page.waitForTimeout(400);
  await shot(page, 'diagram-usages');
  await page.close();
};

// Plugins (issue #53): Settings › Plugins with the built-in demo analysis plugin and the sample
// "hello" plugin, both disabled, then the approval of the permissions when enabling one.
async function enableDemoAnalysis(page, shotName) {
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await page.locator('.plugin-card').first().waitFor();
  await page.waitForTimeout(400);
  if (shotName) await shot(page, shotName);
  await page.getByRole('switch', { name: 'Activer Analyse de code (démo)' }).click();
  await page.getByRole('button', { name: 'Approuver et activer' }).waitFor();
  await page.waitForTimeout(400);
  if (shotName) await shot(page, `${shotName}-approval`);
  await page.getByRole('button', { name: 'Approuver et activer' }).click();
  await page.waitForTimeout(400);
}

scenarios.plugins = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await enableDemoAnalysis(page, 'plugins');
  await page.locator('summary', { hasText: 'Permissions' }).first().click();
  await page.locator('summary', { hasText: 'Réglages du plugin' }).first().click();
  await page.waitForTimeout(300);
  await shot(page, 'plugins-enabled');
  await page.close();
};

// Findings (issues #52, #53): the demo analysis plugin runs its analyzer (Output) and publishes
// SARIF findings; the Findings panel grouped by severity with the detail of a SQL injection
// (code flow, rule help), and the squiggles of the editor.
scenarios.findings = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    await enableDemoAnalysis(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await tallBottom(page, 400);
    await page.keyboard.press('Control+Shift+P');
    await page.locator('.palette [role="combobox"]').last().fill('>Analyser');
    await page.locator('.palette [role="option"]', { hasText: 'Analyser l’espace' }).last().click();
    const row = page.locator('.finding-row', { hasText: 'cs/sql-injection' });
    await row.waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    await row.dblclick();
    await page.locator('.finding-detail').waitFor();
    await page.waitForTimeout(1800);
    await page.locator('.findings-scroll').focus();
    await page.waitForTimeout(300);
    await shot(page, `findings-${scheme}`);
    await page.close();
  }
};

// Built-in analysis plugins (issue #52), on the simulated tools of the demo engine.
async function enableBuiltin(page, name, shotName) {
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await page.locator('.plugin-card').first().waitFor();
  await page.getByRole('switch', { name: `Activer ${name}` }).click();
  await page.getByRole('button', { name: 'Approuver et activer' }).waitFor();
  await page.waitForTimeout(400);
  if (shotName) await shot(page, shotName);
  await page.getByRole('button', { name: 'Approuver et activer' }).click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

async function runCommand(page, search, option) {
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill(`>${search}`);
  await page.locator('.palette [role="option"]', { hasText: option }).last().click();
}

// CodeQL: the approval of its permissions, then an analysis of Contoso.Shop (C# and TypeScript)
// and the detail of a SQL injection with its code flow (source → sink).
scenarios.codeql = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    await enableBuiltin(page, 'CodeQL', scheme === 'dark' ? 'codeql-approval' : undefined);
    await tallBottom(page, 380);
    await runCommand(page, 'CodeQL', 'Analyser l’espace de travail');
    const row = page.locator('.finding-row', { hasText: 'cs/sql-injection' });
    await row.waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    await row.dblclick();
    await page.locator('.finding-detail').waitFor();
    await page.waitForTimeout(1800);
    await page.locator('.findings-scroll').focus();
    await page.waitForTimeout(300);
    await shot(page, `codeql-${scheme}`);
    await page.close();
  }
};

// SonarQube: issues, security hotspots and the quality gate of SonarCloud for the current branch
// (status bar and Plugin views panel), the detail of an issue.
scenarios.sonarqube = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    await enableBuiltin(page, 'SonarQube');
    await tallBottom(page, 380);
    await runCommand(page, 'SonarQube', 'Rafraîchir les issues');
    const row = page.locator('.finding-row', { hasText: 'csharpsquid:S3649' });
    await row.waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    await row.dblclick();
    await page.locator('.finding-detail').waitFor();
    const views = page.getByRole('tab', { name: 'Vues des plugins' });
    if (await views.count()) {
      await views.first().click();
      await page.waitForTimeout(800);
    }
    await page.waitForTimeout(1500);
    await page.locator('.findings-scroll').focus();
    await page.waitForTimeout(300);
    await shot(page, `sonarqube-${scheme}`);
    await page.close();
  }
};

// Design patterns (issue #55): "New from pattern…" on the Domain project, the Strategy pattern
// in a Payments sub-folder (diagram, conventions of the project), then its preview with the
// registration in Program.cs ticked.
async function openStrategy(page) {
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Domain').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Nouveau à partir d’un patron…' }).click();
  await page.locator('.pattern-option').first().waitFor({ timeout: 15000 });
  await page.locator('.pattern-option', { hasText: 'Stratégie (avec un résolveur)' }).click();
  await page.getByRole('tab', { name: 'Paramètres' }).click();
  await page.getByRole('textbox', { name: 'Sous-dossier' }).fill('Payments');
  await page.locator('.pattern-diagram[data-state="drawn"]').waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
}

scenarios.patterns = async () => {
  const page = await session('dark');
  await openStrategy(page);
  await shot(page, 'patterns');
  await page.close();
};

scenarios['patterns-preview'] = async () => {
  const page = await session('dark');
  await openStrategy(page);
  await page.getByRole('button', { name: 'Aperçu' }).click();
  await page.getByRole('checkbox', { name: 'Enregistrer les services dans' }).check();
  await page.locator('.pattern-edit:not(.off)').waitFor();
  await page.locator('.pattern-registration').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, 'patterns-preview');
  await page.close();
};

// Guide and advisor of the patterns (issue #97): the Guide tab of the Strategy; then, AI on (the
// simulated provider), "What do you want to do?" with a payment need, the suggestions, and the
// first one picked (its settings filled in); and the local suggestions with AI off (light).
scenarios['patterns-guide'] = async () => {
  const page = await session('dark');
  await openStrategy(page);
  await page.getByRole('tab', { name: 'Guide' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'patterns-guide');
  await page.close();
};

async function openPatterns(page) {
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('Contoso.Shop.Domain').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Nouveau à partir d’un patron…' }).click();
  await page.locator('.pattern-option').first().waitFor({ timeout: 15000 });
}

scenarios['patterns-advisor'] = async () => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    locale: 'fr-FR',
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('baku.shots.seeded')) return;
    sessionStorage.setItem('baku.shots.seeded', '1');
    const state = {
      enabled: true,
      provider: 'anthropic',
      models: { anthropic: 'claude-sonnet-5-5' },
    };
    localStorage.setItem('baku.ai.settings', JSON.stringify({ state, version: 1 }));
  });
  await page.goto(url);
  await page.waitForTimeout(800);
  await openPatterns(page);
  await page
    .getByRole('textbox', { name: 'Que voulez-vous faire ?' })
    .fill(
      'Accepter plusieurs moyens de paiement (carte, PayPal, Twint) et en ajouter de nouveaux sans toucher au code existant',
    );
  await page.getByRole('button', { name: 'Suggérer' }).click();
  await page.locator('.pattern-suggestion').first().waitFor({ timeout: 15000 });
  await page.locator('.pattern-suggestion').first().click();
  await page.locator('.pattern-diagram[data-state="drawn"]').waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  await shot(page, 'patterns-advisor');
  await page.close();
};

scenarios['patterns-advisor-local'] = async () => {
  const page = await session('light');
  await openPatterns(page);
  await page
    .getByRole('textbox', { name: 'Que voulez-vous faire ?' })
    .fill('Annuler et rétablir les actions de l’utilisateur');
  await page.getByRole('textbox', { name: 'Que voulez-vous faire ?' }).press('Enter');
  await page.locator('.pattern-suggestion').first().waitFor({ timeout: 15000 });
  await page.locator('.pattern-suggestion').first().click();
  await page.locator('.pattern-diagram[data-state="drawn"]').waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  await shot(page, 'patterns-advisor-local');
  await page.close();
};

// WF3 migration assistant (ADR 0020, issue #93): Tailspin.Intranet with its Windows Workflow
// Foundation 3 library; the WF3 panel (from the palette) lists its workflows read by Baku.Wf3,
// then the state machine opens with its activity tree, a state selected; and the sequential
// workflow scrolled to its rules (light).
async function openWf3(page) {
  await page.getByText('Tailspin.Intranet').first().click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>Workflows WF3');
  await page.locator('.palette [role="option"]', { hasText: 'Workflows WF3' }).last().click();
  await page.locator('.wf3-row').first().waitFor({ timeout: 15000 });
}

scenarios.wf3 = async () => {
  const page = await session('dark');
  await openWf3(page);
  await page.locator('.wf3-row', { hasText: 'ApprovalWorkflow' }).click();
  await page.locator('.wf3-tree').waitFor();
  await page.locator('.wf3-tree').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: 'Replier la zone' }).last().click();
  await page.locator('.wf3-doc').evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(500);
  await shot(page, 'wf3');
  await page.close();
};

scenarios['wf3-rules'] = async () => {
  const page = await session('light');
  await openWf3(page);
  await page.locator('.wf3-row', { hasText: 'OrderWorkflow' }).click();
  await page.getByRole('button', { name: 'Replier la zone' }).last().click();
  await page.waitForTimeout(300);
  await page.locator('.wf3-ruleset').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, 'wf3-rules');
  await page.close();
};

// WF3 conversion to plain C# (ADR 0020, issue #94): OrderWorkflow converted from its view, the
// preview with the original class on the left and its TODO(wf3) lines; then, the project
// created, the workflow view with its conversion and the steps left (light).
async function previewConversion(page) {
  await openWf3(page);
  await page.locator('.wf3-row', { hasText: 'OrderWorkflow' }).click();
  await page.locator('.wf3-doc').getByRole('button', { name: 'Convertir…' }).click();
  await page.getByRole('button', { name: 'Générer l’aperçu' }).click();
  await page.locator('.wf3-diff .monaco-diff-editor').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
}

scenarios['wf3-convert'] = async () => {
  const page = await session('dark');
  await previewConversion(page);
  await shot(page, 'wf3-convert');
  await page.close();
};

scenarios['wf3-converted'] = async () => {
  const page = await session('light');
  await previewConversion(page);
  await page.getByRole('button', { name: /Créer le projet/ }).click();
  await page.waitForTimeout(2500);
  await page
    .getByRole('tab', { name: /^OrderWorkflow$/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Replier la zone' }).last().click();
  await page.locator('.wf3-converted summary').click();
  await page.waitForTimeout(500);
  await shot(page, 'wf3-converted');
  await page.close();
};

// WF3 conversion to CoreWF (ADR 0020, issue #95): the state machine ApprovalWorkflow, whose
// recommended target (CoreWF) is preselected; the preview of its activities (StateMachine built
// in C#) with the package added to the project.
scenarios['wf3-corewf'] = async () => {
  const page = await session('dark');
  await openWf3(page);
  await page.locator('.wf3-row', { hasText: 'ApprovalWorkflow' }).click();
  await page.locator('.wf3-doc').getByRole('button', { name: 'Convertir…' }).click();
  await page.getByRole('button', { name: 'Générer l’aperçu' }).click();
  await page.locator('.wf3-diff .monaco-diff-editor').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await shot(page, 'wf3-corewf');
  await page.close();
};

// WF3 migration report (ADR 0020, issue #96): the workflows of the solution and the host code
// of its console host (runtime, SQL persistence and tracking, local service events,
// configuration), each with what replaces it for CoreWF.
scenarios['wf3-report'] = async () => {
  const page = await session('dark');
  await openWf3(page);
  await page.getByRole('button', { name: 'Rapport de migration' }).click();
  await page.locator('.wf3-host-usages li').first().waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Replier la zone' }).last().click();
  await page.waitForTimeout(600);
  await shot(page, 'wf3-report');
  // The export: WF3-MIGRATION.md written at the root and opened.
  await page.getByRole('button', { name: 'Exporter en Markdown' }).click();
  await page
    .getByRole('tab', { name: /WF3-MIGRATION\.md/ })
    .first()
    .waitFor({ timeout: 10000 });
  await page.close();
};

// Structured logs (issue #57): the API run as a task with the JSON console of ASP.NET Core, its
// Output channel in the structured view, filtered on the failed request (its TraceId), the
// exception expanded with its own frames clickable and the framework frames folded.
scenarios.logs = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await tallBottom(page, 230);
  await page.getByRole('tab', { name: 'Tâches' }).click();
  await page
    .locator('.task-row', { hasText: 'API (JSON console logs)' })
    .getByRole('button', { name: 'Lancer' })
    .click();
  await page.waitForTimeout(4500);
  await page.getByRole('button', { name: 'Vue structurée' }).click();
  await page.locator('.log-row', { hasText: 'unhandled exception' }).waitFor();
  await page
    .locator('.log-row', { hasText: 'unhandled exception' })
    .locator('.log-correlation')
    .click();
  await page.waitForTimeout(500);
  await page
    .locator('.log-row', { hasText: 'unhandled exception' })
    .locator('.log-row-main')
    .click();
  await page.waitForTimeout(500);
  await page.mouse.move(1000, 150);
  await shot(page, 'logs-dark');
  await page.close();
};

// Log file (issue #57): the API's Serilog compact JSON file in the log viewer (light theme), a
// request every few seconds (live tail), the failed request expanded: exception and properties.
scenarios['logs-file'] = async () => {
  const page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.getByRole('radio', { name: 'Fichiers', exact: true }).click();
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('logs').click();
  await item('api-20261103.clef').dblclick();
  await page.locator('.log-row', { hasText: 'responded 500' }).waitFor();
  // The bottom zone closed: the viewer takes the height of the editor area.
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(6500);
  await page.locator('.log-row', { hasText: 'responded 500' }).locator('.log-row-main').click();
  await page.waitForTimeout(500);
  await page.mouse.move(1000, 600);
  await shot(page, 'logs-file-light');
  await page.close();
};

// Log sources (issue #60): the Logs panel, shown through the palette.
async function showLogsPanel(page) {
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Logs');
  await page.locator('.palette [role="option"]', { hasText: 'panneau : Logs' }).last().click();
  await page.waitForTimeout(500);
}

/** Reception turned on before the start (HTTP, syslog, OTLP), as Settings › Logs saves it. */
async function receiving(page) {
  await page.evaluate(() =>
    localStorage.setItem(
      'baku.logIngest',
      JSON.stringify({
        state: {
          prefs: {
            enabled: true,
            on: { http: true, udp: false, syslog: true, otlp: true },
            ports: { http: 5341, udp: 7071, syslog: 5514, otlp: 4318 },
            network: false,
            maxMb: 32,
            companionPath: '',
          },
        },
        version: 1,
      }),
    ),
  );
  await page.reload();
  await page.waitForTimeout(800);
}

// Several sources (issue #60): the `logs` folder of Contoso.Shop in the Logs panel (the API's two
// files and the billing worker's), merged by time; the worker's clock is two minutes ahead, so its
// file gets an offset of −2 minutes; its failed payment expanded.
scenarios['logs-sources'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await showLogsPanel(page);
  await tallBottom(page, 170);
  await page.locator('.logs-start-form').getByRole('button', { name: 'Ouvrir' }).click();
  await page.locator('li.log-source', { hasText: 'worker-20261103.clef' }).waitFor();
  const offset = page
    .locator('li.log-source', { hasText: 'worker-20261103.clef' })
    .getByRole('spinbutton');
  await offset.fill('-2');
  await offset.press('Enter');
  await page.waitForTimeout(600);
  await page.locator('.log-row', { hasText: 'Payment of order' }).locator('.log-row-main').click();
  await page.waitForTimeout(500);
  await page.mouse.move(1000, 120);
  await shot(page, 'logs-sources-dark');
  await page.close();
};

// Network reception (issue #60): Settings › Logs (light theme) with HTTP (Seq), syslog and OTLP
// listening on the loopback, then the received streams opened together in the Logs panel.
scenarios['logs-network'] = async () => {
  const page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>Réglages');
  await page.locator('.palette [role="option"]', { hasText: 'Réglages' }).first().click();
  await page.waitForTimeout(500);
  await page.locator('.settings-nav-item', { hasText: 'Logs' }).click();
  await page.getByRole('switch', { name: 'Recevoir des logs' }).click();
  await page.getByRole('switch', { name: 'Syslog (UDP et TCP)' }).click();
  await page.waitForTimeout(600);
  await shot(page, 'logs-network-settings-light');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await showLogsPanel(page);
  await tallBottom(page, 200);
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Tout ouvrir ensemble' }).click();
  await page.locator('.log-row').first().waitFor();
  await page.waitForTimeout(4500);
  await page.mouse.move(1000, 120);
  await shot(page, 'logs-network-light');
  await page.close();
};

// Trace view (issue #60): the OTLP stream of Contoso.Shop, a failed `POST /api/orders` request
// expanded and its trace: server span, EF Core query and payment call in error, its logs.
scenarios['logs-trace'] = async () => {
  const page = await session('dark');
  await receiving(page);
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await showLogsPanel(page);
  await tallBottom(page, 120);
  await page.getByRole('button', { name: /otel-contoso-shop/ }).click();
  const failed = page.locator('.log-row.tone-error', { hasText: 'POST /api/orders' }).first();
  await failed.waitFor();
  await failed.locator('.log-row-main').click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Voir la trace' }).first().click();
  await page.locator('.trace-bar').first().waitFor();
  await page.waitForTimeout(800);
  await page.mouse.move(1000, 120);
  await shot(page, 'logs-trace-dark');
  await page.close();
};

// AI chat (issue #58): Contoso.Shop with AI turned on (`baku.ai.settings`), Order.cs open; the
// simulated provider of the demo reads the tests (a tool call), then proposes a two-file edit.
async function aiSession() {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    locale: 'fr-FR',
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('baku.shots.seeded')) return;
    sessionStorage.setItem('baku.shots.seeded', '1');
    const state = {
      enabled: true,
      provider: 'anthropic',
      models: { anthropic: 'claude-sonnet-5-5' },
    };
    localStorage.setItem('baku.ai.settings', JSON.stringify({ state, version: 1 }));
  });
  await page.goto(url);
  await page.waitForTimeout(800);
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Domain', 'Orders']) await item(name).click();
  await item('Order.cs').dblclick();
  await page.locator('.monaco-editor').first().waitFor();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Assistant IA');
  await page.locator('.palette [role="option"]', { hasText: 'Assistant IA' }).last().click();
  await page.locator('.ai-composer textarea').waitFor();
  // The palette gives the focus back to the editor as it closes: then into the composer.
  await page.waitForTimeout(600);
  await page.locator('.ai-composer textarea').click();
  await page
    .locator('.ai-composer textarea')
    .fill('Peut-on annuler une commande déjà expédiée ? Il faudrait l’interdire.');
  await page.keyboard.press('Enter');
  await page.locator('.ai-proposal').waitFor({ timeout: 20000 });
  // The closing answer, after the proposal.
  await page.locator('.ai-composer button', { hasText: 'Envoyer' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  return page;
}

scenarios['ai-chat'] = async () => {
  const page = await aiSession();
  await page.mouse.move(1000, 300);
  await shot(page, 'ai-chat');
  await page.close();
};

// The review window: Monaco's diff editor, the files and the hunks of the proposal.
scenarios['ai-edit'] = async () => {
  const page = await aiSession();
  await page.locator('.ai-proposal button', { hasText: 'Relire' }).click();
  await page.locator('.ai-diff-host .monaco-diff-editor').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await shot(page, 'ai-edit');
  await page.close();
};

// Settings › AI: turned on, Claude with its models and prices, the key in the keychain.
scenarios['ai-settings'] = async () => {
  const page = await session('dark');
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'IA', exact: true }).click();
  await page.waitForTimeout(400);
  await page.getByRole('switch', { name: 'Activer l’IA' }).click();
  await page.waitForTimeout(800);
  await shot(page, 'ai-settings');
  await page.close();
};

// File nesting (issue #61): resources, appsettings and styles nested under their main file in
// the Solution view; a legacy project's DependentUpon (Designer.cs under .resx and .settings).
scenarios.nesting = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Api', 'Resources']) await item(name).click();
  // A file with nested files: → expands it (a click opens it).
  const expand = async (name) => {
    await item(name).click();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
  };
  await expand('SharedResource.resx');
  await expand('appsettings.json');
  for (const name of ['wwwroot', 'css']) await item(name).click();
  await expand('site.scss');
  await expand('site.css');
  await item('SharedResource.resx').dblclick();
  await page.locator('.resx-row', { hasText: 'OrderShipped' }).waitFor();
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(800);
  await shot(page, 'nesting-dark');
  await page.close();
};

/** Opens a file of Contoso.Shop.Api (or of the legacy Admin tool) from the Solution view. */
async function openResource(page, folders, file) {
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of folders) await item(name).click();
  await item(file).dblclick();
  await page.waitForTimeout(600);
}

// .resx editor (issue #62): the cultures side by side, a missing Serbian translation, an image
// and a linked file, a multi-line value being edited.
scenarios.resx = async () => {
  const page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await openResource(page, ['src', 'Contoso.Shop.Api', 'Resources'], 'SharedResource.resx');
  await page.locator('.resx-row', { hasText: 'OrderShipped' }).waitFor();
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(300);
  const cell = page.locator('.resx-row', { hasText: 'OutOfStock' }).locator('.resx-cell').nth(3);
  await cell.click();
  await page.waitForTimeout(200);
  await page
    .locator('.resx-row', { hasText: 'OrderShipped' })
    .locator('.resx-cell')
    .nth(2)
    .dblclick();
  await page.waitForTimeout(300);
  await shot(page, 'resx-light');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Manquantes/ }).click();
  await page.waitForTimeout(300);
  await shot(page, 'resx-missing-light');
  await page.close();
};

// .settings editor (issue #62): the settings of a legacy WPF tool, values edited by type.
scenarios['settings-file'] = async () => {
  const page = await session('dark');
  await page.getByText('Tailspin.Intranet').first().click();
  await page.waitForTimeout(500);
  await openResource(page, ['tools', 'Tailspin.Intranet.Admin', 'Properties'], 'Settings.settings');
  await page.locator('.settings-table').waitFor();
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(300);
  await page.locator('.settings-table tbody tr').nth(1).locator('input').first().focus();
  await page.waitForTimeout(200);
  await shot(page, 'settings-dark');
  await page.close();
};

// Effective configuration of appsettings (issue #62): Production over the base file, with the
// source of each value and the values it replaces.
scenarios.appsettings = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await openResource(page, ['src', 'Contoso.Shop.Api'], 'appsettings.json');
  await page.keyboard.press('Control+j');
  await page.getByRole('radio', { name: 'Configuration', exact: true }).click();
  await page.locator('.appsettings-table').waitFor();
  await page.getByRole('combobox', { name: 'Environnement' }).click();
  await page.getByRole('option', { name: 'Production', exact: true }).click();
  await page.waitForTimeout(400);
  await page.mouse.move(1000, 700);
  await shot(page, 'appsettings-dark');
  await page.close();
};

// Documents of the plugins and spec coverage review (issue #64): AI turned on, the built-in
// Confluence and Jira plugins enabled (the integrations of #49 moved to them), Contoso.Shop on
// its branch `feature/SHOP-142-order-paging`, the AI panel open.
async function specSession() {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    locale: 'fr-FR',
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('baku.shots.seeded')) return;
    sessionStorage.setItem('baku.shots.seeded', '1');
    const state = {
      enabled: true,
      provider: 'anthropic',
      models: { anthropic: 'claude-sonnet-5-5' },
    };
    localStorage.setItem('baku.ai.settings', JSON.stringify({ state, version: 1 }));
    const enabled = { jira: true, confluence: true };
    localStorage.setItem('baku.integrations', JSON.stringify({ state: { enabled }, version: 1 }));
  });
  await page.goto(url);
  await page.waitForTimeout(800);
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Assistant IA');
  await page.locator('.palette [role="option"]', { hasText: 'Assistant IA' }).last().click();
  await page.locator('.ai-composer textarea').waitFor();
  await page.waitForTimeout(600);
  // A wider AI panel: the chips and the review card read better.
  const handle = await page.locator('.dock-resizer-right').boundingBox();
  if (handle) {
    const y = handle.y + handle.height / 2;
    await page.mouse.move(handle.x + handle.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(860, y, { steps: 8 });
    await page.mouse.up();
  }
  return page;
}

/** The + menu, then the picker of Confluence pages with a search. */
async function pickConfluence(page, search) {
  await page.getByRole('button', { name: 'Ajouter du contexte' }).click();
  await page.getByRole('menuitem', { name: 'Page Confluence…' }).click();
  const input = page.locator('.ai-context-picker input');
  await input.waitFor();
  await input.fill(search);
  await page.locator('.ai-picker-results [role="option"]').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
}

scenarios['ai-context-confluence'] = async () => {
  const page = await specSession();
  await pickConfluence(page, 'orders');
  await page.mouse.move(1000, 850);
  await shot(page, 'ai-context-confluence');
  await page.close();
};

scenarios['spec-review'] = async () => {
  const page = await specSession();
  await pickConfluence(page, 'Orders paging');
  await page.locator('.ai-picker-results [role="option"]', { hasText: 'SHOP-142' }).click();
  await page.locator('.ai-chip', { hasText: 'Orders paging' }).waitFor({ timeout: 10000 });
  await page.locator('.ai-composer button', { hasText: 'Couverture' }).click();
  await page.getByRole('button', { name: 'Lancer la revue' }).click();
  const open = page.locator('.ai-review-card button', { hasText: 'Ouvrir la revue' });
  await page.locator('.ai-review-counts').waitFor({ timeout: 20000 });
  await page.locator('.ai-review-card[aria-busy="false"]').waitFor({ timeout: 30000 });
  await open.click();
  await page.locator('.ai-review-table').waitFor();
  await page.locator('.ai-review-table tr', { hasText: 'web app' }).click();
  await page.locator('.ai-review-code').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  await page.mouse.move(700, 880);
  await shot(page, 'spec-review');
  await page.close();
};

// Where the plugin views are (issue #53): the "Plugin views" button of the title bar, with the
// views of the enabled Jira, Confluence and GitHub plugins.
scenarios['plugins-views-entry'] = async () => {
  const page = await integrationsSession('dark');
  await page.locator('header button[aria-label="Vues des plugins"]').click();
  await page.getByRole('menuitem', { name: 'Jira · Tickets' }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await shot(page, 'plugins-views-entry');
  await page.close();
};

// A plugin view split (issue #53): the Jira issues with the detail widened by its handle, then
// the list hidden (the detail takes the panel, previous / next above it).
scenarios['plugins-view-split'] = async () => {
  const page = await integrationsSession('dark');
  await showView(page, 'Jira · Tickets');
  await wideRight(page, 520);
  await selectItem(page, 'Paginate the orders API', 'Acceptance criteria');
  const handle = await page.locator('.plugin-view-body > .splitter').boundingBox();
  if (handle) {
    const y = handle.y + handle.height / 2;
    await page.mouse.move(handle.x + handle.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(handle.x - 140, y, { steps: 8 });
    await page.mouse.up();
  }
  await page.locator('.plugin-view-body > .splitter').focus();
  await page.waitForTimeout(400);
  await shot(page, 'plugins-view-split');
  await page.getByRole('button', { name: 'Masquer la liste' }).click();
  await page.locator('.plugin-view-nav').waitFor();
  await page.getByRole('button', { name: 'Élément suivant (Alt+↓)' }).click();
  await page.locator('.plugin-view-detail').waitFor();
  await page.waitForTimeout(800);
  await page.mouse.move(700, 880);
  await shot(page, 'plugins-view-split-hidden');
  await page.close();
};

// Hidden symbols (issue #63), set in Settings › Editor: whitespace always, coloured guides, a ruler
// at column 100. The legacy C# file of Tailspin.Intranet, written with tabs, CRLF and a BOM (its
// .editorconfig): tabs as arrows, trailing spaces as dots, the no-break and zero-width spaces of
// two titles framed; the status bar shows the indentation (its tooltip: from .editorconfig),
// the encoding and the line ends.
scenarios.whitespace = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Tailspin.Intranet').first().click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Control+,');
    await page.getByRole('button', { name: 'Éditeur', exact: true }).click();
    await page.getByRole('combobox', { name: 'Espaces et tabulations' }).click();
    await page.getByRole('option', { name: 'Toujours' }).click();
    await page.getByRole('radio', { name: 'Colorés' }).click();
    await page.getByRole('textbox', { name: 'Règles verticales' }).fill('100');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await openResource(page, ['src', 'Tailspin.Intranet.Core', 'Reports'], 'ReportService.cs');
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await page.waitForTimeout(1500);
    await page.locator('.monaco-editor .view-line', { hasText: 'Latest(int count)' }).click();
    await page.waitForTimeout(300);
    await page.locator('.statusbar button', { hasText: 'Tabulations' }).hover();
    await page.waitForTimeout(800);
    await shot(page, `whitespace-${scheme}`);
    await page.close();
  }
};

// Indentation (issue #63): the menu of the status bar item (indent using spaces, sizes), then
// Settings › Editor with the per-language settings of YAML.
scenarios.indentation = async () => {
  const page = await session('dark');
  await page.getByText('Tailspin.Intranet').first().click();
  await page.waitForTimeout(500);
  await openResource(page, ['src', 'Tailspin.Intranet.Core', 'Reports'], 'ReportService.cs');
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(1200);
  await page.locator('.statusbar button', { hasText: 'Tabulations' }).click();
  await page.getByRole('menuitem', { name: 'Indenter avec des espaces' }).hover();
  await page.waitForTimeout(600);
  await shot(page, 'indentation-menu-dark');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  await page.getByRole('button', { name: 'Éditeur', exact: true }).click();
  await page.getByRole('button', { name: 'Agrandir' }).click();
  await page.getByRole('combobox', { name: 'Langage' }).click();
  await page.getByRole('option', { name: 'YAML' }).click();
  await page.waitForTimeout(300);
  await page.locator('.settings-content').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.mouse.move(600, 300);
  await page.waitForTimeout(500);
  await shot(page, 'indentation-settings-dark');
  await page.close();
};

// References from the explorer (issue #65): the "Add reference" submenu of a project, the
// project picker with its refusals (circular dependency, already referenced), the assembly
// picker with the workspace's suggestions, then the Assemblies group with its menu.
scenarios.references = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await page.waitForTimeout(1500);
  await item('Contoso.Shop.Infrastructure').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ajouter une référence' }).hover();
  await page.waitForTimeout(400);
  await page.getByRole('menuitem', { name: 'Ajouter une référence de projet…' }).hover();
  await page.waitForTimeout(300);
  await shot(page, 'references-menu-dark');
  await page.getByRole('menuitem', { name: 'Ajouter une référence de projet…' }).click();
  await page.getByRole('dialog').waitFor();
  await page
    .getByText(/Dépendance circulaire/)
    .first()
    .waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'references-project-dark');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await item('Contoso.Shop.Infrastructure').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ajouter une référence' }).hover();
  await page
    .getByRole('menuitem', { name: 'Ajouter une référence d’assembly ou de fichier…' })
    .click();
  await page.getByRole('dialog').waitFor();
  const field = page.getByRole('dialog').getByRole('combobox');
  await field.fill('Pricing');
  await page
    .getByRole('option', { name: /Contoso\.Legacy\.Pricing\.dll/ })
    .click({ timeout: 10000 });
  await field.fill('Barcodes');
  await page.getByRole('option', { name: /Northwind\.Barcodes\.dll/ }).click({ timeout: 10000 });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await shot(page, 'references-assembly-dark');
  await page.getByRole('button', { name: 'Ajouter 2 références' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.waitForTimeout(1500);
  await item('Contoso.Shop.Infrastructure').click();
  await page.waitForTimeout(300);
  await item('Dépendances').first().click();
  await item('Assemblys').first().click();
  await page.waitForTimeout(300);
  await item('Northwind.Barcodes').click({ button: 'right' });
  await page.waitForTimeout(400);
  await shot(page, 'references-explorer-dark');
  await page.close();
};

// Attached folders as roots next to the solution (issue #66): the Solution view with the
// solution and the attached Angular back-office side by side, then the Files view.
scenarios['attached-roots'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  await item('src').click();
  await item('contoso-ui').click();
  await item('src').last().click();
  await item('app').click();
  await page.waitForTimeout(400);
  await shot(page, 'attached-roots-solution-dark');
  await page.getByRole('radio', { name: 'Fichiers', exact: true }).click();
  await page.waitForTimeout(400);
  await shot(page, 'attached-roots-files-dark');
  await page.close();
};

// Menu of the empty area of the explorer (issue #66): Solution view with its "Add" submenu,
// then the Files view.
scenarios['explorer-empty-menu'] = async () => {
  for (const view of ['solution', 'files']) {
    const page = await session('dark');
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(400);
    if (view === 'files') {
      await page.getByRole('radio', { name: 'Fichiers', exact: true }).click();
      await page.waitForTimeout(300);
    }
    const tree = page.getByRole('tree');
    const box = await tree.boundingBox();
    await page.mouse.click(box.x + 120, box.y + box.height - 80, { button: 'right' });
    await page.waitForTimeout(300);
    if (view === 'solution') {
      await page.getByRole('menuitem', { name: 'Ajouter', exact: true }).hover();
      await page.waitForTimeout(400);
    }
    await shot(page, `explorer-empty-menu-${view}-dark`);
    await page.close();
  }
};

// Unpinned panels (issue #68): the Explorer group and the bottom group unpinned to the window
// edges (tab strips), a file in the editor; the build fails and its Error List slides out over
// the editor.
scenarios['dock-autohide'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['tests', 'Contoso.Shop.Tests']) await item(name).click();
  await item('OrderTests.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor({ timeout: 20000 });
  const unpin = page.getByRole('button', { name: 'Masquer automatiquement (désépingler)' });
  await unpin.last().click();
  await unpin.first().click();
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.dock-flyout.open .error-row', { hasText: 'CS0246' }).waitFor({
    timeout: 15000,
  });
  // The toast of the failed build leaves the corner free.
  await page.evaluate(async () => {
    const { useToasts } = await import('/src/store/toasts.ts');
    useToasts.setState({ toasts: [] });
  });
  await page.mouse.move(870, 160);
  await page.waitForTimeout(800);
  await shot(page, 'dock-autohide-dark');
  await page.close();
};

// Notification centre (issue #68): the bell of the status bar with its unread count, the key
// events of a session (failed build, failed tests, debug session ended, new version) with their
// level, source, time and action; the error filter.
scenarios.notifications = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.error-row', { hasText: 'CS0246' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  // Events of the engines the demo does not play by itself: through the app's own `notify`.
  await page.evaluate(async () => {
    const { t } = await import('/src/i18n/index.ts');
    const { notify, useToasts } = await import('/src/store/toasts.ts');
    notify.event('info', t('debug.console.exited', { name: 'Contoso.Shop.Api', code: 0 }), {
      action: { label: t('ui.notifications.actions.debugConsole'), panel: 'debugConsole' },
    });
    notify.event('error', t('ui.notifications.events.testsFailed'), {
      detail: Object.entries({ passed: 12, failed: 1, skipped: 2 })
        .map(([k, count]) => t(`tests.summary.${k}`, { count }))
        .join(' · '),
      source: 'Contoso.Shop',
      action: { label: t('ui.notifications.actions.tests'), panel: 'tests' },
    });
    notify.event('info', t('updates.available', { version: '0.4.0' }), {
      action: { label: t('ui.notifications.actions.update'), command: 'updates.show' },
    });
    useToasts.setState({ toasts: [] });
  });
  await page.locator('.notification-bell').click();
  await page.locator('.notifications .notification').first().waitFor();
  await page.waitForTimeout(500);
  await page.locator('.notification', { hasText: 'Échec de la génération' }).hover();
  await page.waitForTimeout(400);
  await shot(page, 'notifications-dark');
  await page.close();
};

// Outline panel (issue #70): the symbols of Order.cs from the (simulated) C# server, the cursor
// in `AddLine` followed by the panel; then, in the light theme, the XML structure of a project
// file, the cursor on a package reference.
scenarios.outline = async () => {
  const showOutline = async (page) => {
    await page.keyboard.press('Control+Shift+P');
    await page.locator('.palette [role="combobox"]').last().fill('>panneau : Structure');
    await page
      .locator('.palette [role="option"]', { hasText: 'panneau : Structure' })
      .last()
      .click();
    await page.locator('.outline-panel').waitFor();
  };
  let page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Domain', 'Orders']) await item(name).click();
  await item('Order.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
  await showOutline(page);
  await page.locator('.outline-row', { hasText: 'AddLine' }).waitFor();
  // A click on a symbol, then the cursor moved into its body: the row follows.
  await page.locator('.outline-row', { hasText: 'AddLine' }).click();
  await page.waitForTimeout(300);
  await page.locator('.monaco-editor .view-line', { hasText: 'var existing = _lines' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'outline-dark');
  await page.close();

  page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  const open = async (name) => {
    await page.keyboard.press('Control+P');
    await page.keyboard.type(name, { delay: 20 });
    await page.locator('.palette-item').first().waitFor();
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.locator('.monaco-editor .view-lines').first().waitFor();
  };
  await open('Contoso.Shop.Api.csproj');
  await showOutline(page);
  await page.locator('.outline-row', { hasText: 'PackageReference' }).first().waitFor();
  await page.locator('.monaco-editor .view-line', { hasText: 'Swashbuckle' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'outline-light');
  await page.close();
};

// Outline of a note (plain text): its titles (underlined, `…:` labels, numbered, capitals) as a
// tree, the cursor in the "1.1 Sprint 12" section followed by the panel.
const MEETING_NOTE = `Réunion du lundi
================

Présents :
- Dana, Hugo, Inès

1. Planning
Revue du sprint précédent, puis découpage du suivant.

1.1 Sprint 12
Objectifs : paiement en plusieurs fois, export des commandes.

1.2 Risques
La migration de la base de commandes peut glisser d’une semaine.

2. Questions ouvertes
Hébergement des fichiers d’export ?

TODO
- appeler Dana pour le budget
- relire la spec d’export
`;
scenarios['outline-note'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+n');
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.insertText(MEETING_NOTE);
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette [role="combobox"]').last().fill('>panneau : Structure');
  await page.locator('.palette [role="option"]', { hasText: 'panneau : Structure' }).last().click();
  await page.locator('.outline-row', { hasText: 'Sprint 12' }).waitFor();
  await page.locator('.monaco-editor .view-line', { hasText: 'paiement en plusieurs' }).click();
  await page.waitForTimeout(600);
  await shot(page, 'outline-note-dark');
  await page.close();
};

// Git (issue #75), on the simulated repository of Contoso.Shop (feature branch, 2 ahead, 1 behind).
async function gitSession(scheme) {
  const page = await session(scheme);
  await page.getByText('Contoso.Shop').first().click();
  // The Git state starts on idle, after the workspace.
  await page.locator('.statusbar .git-status').waitFor();
  return page;
}

// Explorer decorations: modified, added, untracked, renamed and conflicted files, folders
// aggregating their content, the branch in the status bar.
scenarios['git-status'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await gitSession(scheme);
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    for (const name of [
      'src',
      'Contoso.Shop.Api',
      'Controllers',
      'Contoso.Shop.Infrastructure',
      'Migrations',
    ])
      await item(name).click();
    await page.locator('.tree-row .git-badge').first().waitFor();
    await page.waitForTimeout(400);
    await shot(page, `git-status-${scheme}`);
    await page.close();
  }
};

// Editor gutter: lines added, modified and deleted against HEAD; the inline change with Revert.
scenarios['git-gutter'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await gitSession(scheme);
    await openOrders(page);
    const modified = page.locator('.monaco-editor .git-gutter.modified').first();
    await modified.waitFor();
    if (scheme === 'dark') {
      const box = await modified.boundingBox();
      await page.mouse.click(box.x + 2, box.y + box.height / 2);
      await page.locator('.git-hunk').waitFor();
    }
    await page.waitForTimeout(500);
    await shot(page, `git-gutter-${scheme}`);
    await page.close();
  }
};

// Blame: the annotation of the current line (setting on), then the blame column of the file;
// then the Git code lenses (last author over the members) with the references peek of a type
// used in several files (list on the left, preview on the right).
scenarios['git-blame'] = async () => {
  const page = await gitSession('dark');
  await openOrders(page);
  await runCommand(page, 'blame de la ligne courante', 'Annotation de blame');
  await page.locator('.monaco-editor .view-line', { hasText: 'public sealed class' }).click();
  await page.locator('.monaco-editor .git-blame-inline').first().waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'git-blame-line');
  await runCommand(page, 'blame de la ligne courante', 'Annotation de blame');
  await runCommand(page, 'masquer le blame', 'Afficher / masquer le blame du fichier');
  await page.locator('.monaco-editor .git-blame-col').first().waitFor();
  await page.waitForTimeout(500);
  await shot(page, 'git-blame');
  await runCommand(page, 'masquer le blame', 'Afficher / masquer le blame du fichier');
  await page.locator('.monaco-editor .git-blame-col').first().waitFor({ state: 'detached' });
  await page
    .locator('.monaco-editor .codelens-decoration', { hasText: 'Modifié' })
    .first()
    .waitFor();
  await page.locator('.palette-backdrop').waitFor({ state: 'detached' });
  await page
    .locator('.view-line span', { hasText: /^IOrderRepository$/ })
    .first()
    .click();
  await page.keyboard.press('Shift+F12');
  await page.locator('.reference-zone-widget .reference-file').first().waitFor();
  await page.waitForTimeout(800);
  await shot(page, 'git-lens-references');
  await page.close();
};

// HTML, CSS and JSON servers (issue #72): a package.json checked against its SchemaStore schema
// (a version that is not a string, an unknown module type) with the completion of its keys;
// then, in the light theme, a SCSS file with an unknown property and the CSS properties offered.
scenarios['html-css-json'] = async () => {
  const openFile = async (page, name) => {
    await page.keyboard.press('Control+P');
    await page.keyboard.type(name, { delay: 20 });
    await page.locator('.palette-item').first().waitFor();
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.locator('.monaco-editor .view-lines').first().waitFor();
  };
  /** Replaces `from` by `to` in the active model, then puts the cursor after `cursor`. */
  const edit = (page, from, to, cursor) =>
    page.evaluate(
      async ([from, to, cursor]) => {
        const { monaco } = await import('/src/editor/monaco.ts');
        const editor = monaco.editor.getEditors().find((e) => e.hasTextFocus() || e.getModel());
        const model = editor.getModel();
        const at = model.getValue().indexOf(from);
        const start = model.getPositionAt(at);
        const end = model.getPositionAt(at + from.length);
        editor.executeEdits('screenshot', [
          {
            range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
            text: to,
          },
        ]);
        const target = model.getPositionAt(model.getValue().indexOf(cursor) + cursor.length);
        editor.setPosition(target);
        editor.focus();
      },
      [from, to, cursor],
    );
  let page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await openFile(page, 'shop-web/package.json');
  await page
    .locator('.statusbar .lsp-status[data-state="ready"]')
    .first()
    .waitFor({ timeout: 20000 });
  await edit(
    page,
    '"version": "1.4.0",\n  "private": true,',
    '"version": 1.4,\n  "private": true,\n  "type": "esm",\n  ""',
    '"type": "esm",\n  "',
  );
  await page.locator('.monaco-editor .squiggly-warning').first().waitFor({ timeout: 10000 });
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget .monaco-list-row').first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'html-css-json-dark');
  await page.close();

  page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await openFile(page, 'shop-web/src/styles.scss');
  await page
    .locator('.statusbar .lsp-status[data-state="ready"]')
    .first()
    .waitFor({ timeout: 20000 });
  await edit(page, '  margin: 0;\n', '  margin: 0;\n  colr: $brand;\n  bo\n', '  bo');
  await page.locator('.monaco-editor .squiggly-warning').first().waitFor({ timeout: 10000 });
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget .monaco-list-row').first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'html-css-json-light');
  await page.close();
};

// Formatters and exclusions (issue #72): Settings › Languages and files, the formatter of each
// language and the JSON schemas; then (light) the exclusions of the user and of the workspace,
// the explorer without the excluded folder.
scenarios.formatters = async () => {
  const openSection = async (page) => {
    await page.keyboard.press('Control+,');
    await page.locator('.settings-nav-item', { hasText: 'Langages et fichiers' }).click();
    await page.locator('.languages-settings').waitFor();
  };
  let page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await openSection(page);
  const select = page.getByRole('combobox', { name: 'Mise en forme : C#' });
  await select.click();
  await page.getByRole('option', { name: 'dotnet format' }).click();
  await page.getByRole('combobox', { name: 'Mise en forme : TypeScript et JavaScript' }).click();
  await page.getByRole('option', { name: 'Prettier du projet' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'formatters-dark');
  await page.close();

  page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(400);
  await openSection(page);
  const user = page.getByLabel('Fichiers et dossiers exclus (tous les espaces de travail)');
  await user.fill('logs/\n*.clef');
  await page.getByLabel('Exclusions de Contoso.Shop').fill('docs/adr/');
  await page.getByLabel('Fichiers interdits à l’IA dans Contoso.Shop').fill('infra/secrets/');
  await page.getByLabel('Fichiers interdits à l’IA dans Contoso.Shop').blur();
  await page.waitForTimeout(400);
  await page.locator('.languages-settings h3', { hasText: 'Exclusions' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, 'formatters-light');
  await page.close();
};

// Issue #73: next to the startup project, the framework of the multi-targeted Contoso.Shop.Api,
// the split "Build" button with its menu, "Run without debugging" (the API runs in its Output
// channel, its stop button shown) and "Just My Code".
scenarios['run-build-buttons'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.locator('.debug-framework').waitFor({ timeout: 10000 });
  await tallBottom(page, 560);
  await page.getByRole('button', { name: 'Exécuter sans débogage' }).click();
  await page.getByRole('button', { name: 'Lancer quand même' }).click({ timeout: 20000 });
  await page.getByText('Now listening on').first().waitFor({ timeout: 20000 });
  // The page the launch profile opens is not part of the screenshot.
  for (const other of page.context().pages()) if (other !== page) await other.close();
  await page.getByRole('button', { name: 'Autres générations' }).click();
  await page.getByRole('menuitem').first().waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'run-build-buttons-dark');
  await page.close();
};

// Argument sets of the startup project: the editor with three sets (the arguments as the
// program receives them), then "Run every argument set" (a channel per set, the summary).
scenarios['argument-sets'] = async () => {
  let page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.locator('.debug-args').waitFor({ timeout: 10000 });
  const editSets = async () => {
    await page.locator('.debug-args').click();
    await page.getByRole('option', { name: 'Modifier les jeux d’arguments…' }).click();
    await page.getByRole('dialog').waitFor();
  };
  await editSets();
  const dialog = page.getByRole('dialog');
  const sets = [
    ['Import', 'import --file "C:\\data\\commandes mars.csv" --dry-run'],
    ['Aide', '--help'],
    ['Migration', 'migrate --to 2026.12 --verbose'],
  ];
  for (const [name, args] of sets) {
    await dialog.getByRole('button', { name: 'Ajouter un jeu' }).first().click();
    await dialog.getByRole('textbox', { name: 'Nom' }).fill(name);
    await dialog.getByRole('textbox', { name: 'Ligne de commande' }).fill(args);
  }
  await dialog.getByRole('option', { name: /Import/ }).click();
  await page.waitForTimeout(500);
  await shot(page, 'argument-sets-dark');
  await dialog.getByRole('button', { name: 'Enregistrer et utiliser ce jeu' }).click();
  await page.waitForTimeout(300);
  await page.locator('.debug-args').click();
  await page.getByRole('listbox').waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'argument-sets-select-dark');
  await page.keyboard.press('Escape');
  await page.close();

  // The series: built once, a channel per set, the summary of their exit codes.
  page = await session('light');
  await page.getByText('Contoso.Shop').first().click();
  await page.locator('.debug-args').waitFor({ timeout: 10000 });
  await tallBottom(page, 520);
  await page.getByRole('button', { name: 'Autres façons de démarrer' }).click();
  await page.getByRole('menuitem', { name: 'Exécuter tous les jeux d’arguments' }).click();
  await page.getByRole('dialog').waitFor();
  const light = page.getByRole('dialog');
  for (const [name, args] of sets) {
    await light.getByRole('button', { name: 'Ajouter un jeu' }).first().click();
    await light.getByRole('textbox', { name: 'Nom' }).fill(name);
    await light.getByRole('textbox', { name: 'Ligne de commande' }).fill(args);
  }
  await light.getByRole('button', { name: 'Enregistrer et tout exécuter' }).click();
  await page
    .getByRole('button', { name: 'Lancer quand même' })
    .click({ timeout: 20000 })
    .catch(() => {});
  await page
    .getByText(/jeux d’arguments exécutés|Série arrêtée/)
    .first()
    .waitFor({ timeout: 90000 });
  for (const other of page.context().pages()) if (other !== page) await other.close();
  await page.waitForTimeout(500);
  await shot(page, 'argument-sets-series-light');
  await page.close();
};

// HTTPS development certificate: the question before the start of an ASP.NET Core application, on
// a simulated Mac (its text names the system).
scenarios['https-certificate'] = async () => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    locale: 'fr-FR',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
  });
  // Outside the holidays (their decoration is on the logo).
  await page.clock.install({ time: new Date('2026-10-05T10:00:00') });
  await page.goto(url);
  await page.getByText('Contoso.Shop').first().click();
  await page.locator('.debug-args').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Exécuter sans débogage' }).click();
  await page
    .getByRole('button', { name: 'Lancer quand même' })
    .click({ timeout: 20000 })
    .catch(() => {});
  await page.getByRole('button', { name: 'Créer et approuver' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  await shot(page, 'https-certificate-dark');
  await page.getByRole('button', { name: 'Créer et approuver' }).click();
  // The certificate created, the program starts and listens on its address.
  await page.getByText('Now listening on: https://').first().waitFor({ timeout: 20000 });
  await page.close();
};

// Issue #73: Exception Settings, with a type of System.IO and one of the user's checked, and
// JavaScript's uncaught exceptions with a condition.
scenarios['exception-settings'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('Paramètres des exceptions', { delay: 15 });
  await page.locator('.palette-item').first().waitFor();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog
    .getByRole('textbox', { name: 'Ajouter le type' })
    .fill('Contoso.Shop.Domain.OrderRejectedException');
  await dialog.getByRole('button', { name: 'Ajouter le type' }).click();
  await dialog.getByRole('checkbox', { name: 'InvalidOperationException' }).check();
  await dialog.getByRole('checkbox', { name: 'FileNotFoundException' }).check();
  // `System` folded (its check box mixed): the user's type and System.IO in view.
  for (const name of [
    'System',
    'System.Collections.Generic',
    'System.ComponentModel.DataAnnotations',
  ])
    await dialog.getByRole('button', { name, exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Condition' }).fill('error.name == "HttpError"');
  await dialog.locator('.exception-tree').evaluate((tree) => (tree.scrollTop = 0));
  await dialog.locator('.modal-body').evaluate((body) => (body.scrollTop = 0));
  await page.waitForTimeout(500);
  await shot(page, 'exception-settings-dark');
  await page.close();
};

// Issue #73: two terminals side by side, a search in the left one, and a compiler's file path
// shown as a link.
scenarios['terminal-split'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+Shift+Backquote');
  await page.locator('.terminal-view .xterm').waitFor();
  await tallBottom(page, 430);
  await page.waitForTimeout(300);
  for (const command of ['dotnet --version', 'ls']) {
    await page.keyboard.type(command, { delay: 15 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
  }
  await page.getByRole('button', { name: /Diviser le terminal/ }).click();
  await page.locator('.terminal-pane').nth(1).locator('.xterm').waitFor();
  await page.waitForTimeout(300);
  await page.keyboard.type('dotnet build', { delay: 15 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.locator('.terminal-pane').first().locator('.xterm').click();
  await page.getByRole('button', { name: /Rechercher dans le terminal/ }).click();
  await page.locator('.terminal-find input').waitFor();
  await page.keyboard.type('src', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  // A path of the build's output under the mouse: underlined as a link.
  const path = await page
    .locator('.terminal-pane')
    .nth(1)
    .getByText('OrdersController.cs')
    .first()
    .boundingBox();
  if (path) await page.mouse.move(path.x + 120, path.y + path.height / 2);
  await page.waitForTimeout(400);
  await shot(page, 'terminal-split-dark');
  await page.close();
};

// Replace in files (issue #71): the replace field of the Search panel, then the preview of the
// replacements with a regex group, one checkbox per file and per occurrence.
scenarios.replace = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+Shift+F');
  await page.waitForTimeout(200);
  await page.keyboard.type('Order(\\w*)');
  await page.getByRole('button', { name: 'Expression régulière' }).click();
  await page.getByRole('button', { name: 'Respecter la casse' }).click();
  await page.getByText(/résultats dans/).waitFor();
  await page.getByRole('button', { name: 'Afficher le remplacement' }).click();
  await page.getByRole('textbox', { name: 'Remplacer par' }).fill('Purchase$1');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(400);
  // One occurrence left out, as when reviewing them one by one.
  await page
    .getByRole('checkbox', { name: /Garder l’occurrence/ })
    .nth(1)
    .click();
  await page.waitForTimeout(300);
  await shot(page, 'replace-dark');
  await page.close();
};

/** Opens a file of Contoso.Shop by "Go to file" and waits for its editor. */
async function goToFile(page, name) {
  await page.keyboard.press('Control+P');
  await page.keyboard.type(name, { delay: 20 });
  await page.locator('.palette-item').first().waitFor();
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page
    .locator('.editor-group.active-group .editor-tab.active, .editor-tab.active', {
      hasText: name,
    })
    .first()
    .waitFor();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.waitForTimeout(300);
}

// Split editor (issue #71): two groups side by side, a tab dragged from one to the other with
// the pointer, the drop guide shown on the way.
scenarios['split-editor'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await goToFile(page, 'OrdersController.cs');
    await goToFile(page, 'Order.cs');
    await goToFile(page, 'orders.component.ts');
    await page.keyboard.press('Control+\\');
    await page.waitForTimeout(400);
    await goToFile(page, 'OrderLine.cs');
    await page.waitForTimeout(1200);
    if (scheme === 'dark') {
      // A tab of the first group dragged over the second one.
      const tab = page.getByRole('tab', { name: 'Order.cs', exact: true }).first();
      const box = await tab.boundingBox();
      const target = await page
        .locator('.editor-group')
        .nth(1)
        .locator('.editor-body')
        .boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 40, box.y + 30, { steps: 4 });
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
        steps: 8,
      });
      await page.waitForTimeout(400);
      await shot(page, 'split-editor-dark');
      await page.mouse.up();
    } else {
      await page.waitForTimeout(400);
      await shot(page, 'split-editor-light');
    }
    await page.close();
  }
};

// Moving tabs in the grid of groups: two columns, the right one cut in two (Program.cs above,
// appsettings.json below), and the tab menu's "Move" submenu (left, right, up, down).
scenarios['move-editor'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  for (const name of ['Order.cs', 'OrderService.cs', 'Program.cs']) await goToFile(page, name);
  const move = async (name, direction) => {
    await page.getByRole('tab', { name, exact: true }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Déplacer', exact: true }).hover();
    await page.getByRole('menuitem', { name: direction, exact: true }).click();
    await page.waitForTimeout(500);
  };
  await move('Program.cs', 'À droite');
  await goToFile(page, 'appsettings.json');
  await move('appsettings.json', 'En bas');
  await page.waitForTimeout(800);
  await page.getByRole('tab', { name: 'OrderService.cs', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Déplacer', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'En bas', exact: true }).hover();
  await page.waitForTimeout(600);
  await shot(page, 'move-editor-dark');
  await page.close();
};

// Comparison tab: appsettings.json compared with a production copy from the clipboard, moved to a
// second group beside the file (live: an edit of the file shows at once); inline and folded in
// the light theme.
const PRODUCTION_SETTINGS = `{
  "Logging": {
    "LogLevel": {
      "Default": "Warning",
      "Microsoft.AspNetCore": "Warning"
    }
  },
  // Local SQL Server; overridden by the environment in production.
  "ConnectionStrings": {
    "Shop": "Server=sql-prod-01;Database=ContosoShop;User Id=shop;Encrypt=True"
  },
  "Shop": {
    "Currency": "EUR",
    "MaxOrderLines": 100,
    "FreeShippingFrom": 49.9,
    "Features": ["gift-wrap", "express-delivery", "click-and-collect"],
    "Maintenance": false
  },
  "AllowedHosts": "shop.contoso.com"
}
`;
scenarios.compare = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await goToFile(page, 'appsettings.json');
    await page.evaluate((text) => navigator.clipboard.writeText(text), PRODUCTION_SETTINGS);
    await page.keyboard.press('Control+Shift+P');
    await page.keyboard.type('comparer le fichier actif avec le presse', { delay: 10 });
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.locator('.compare-bar').waitFor();
    // The comparison in a group of its own, beside the file.
    await page.keyboard.press('Control+Alt+ArrowRight');
    await page.waitForTimeout(1200);
    if (scheme === 'light') {
      await page.getByRole('radio', { name: 'En ligne' }).click();
      await page.getByRole('button', { name: 'Replier les parties identiques' }).click();
      await page.waitForTimeout(800);
    }
    await page.getByRole('button', { name: 'Différence suivante' }).click();
    await page.mouse.move(700, 860);
    await page.waitForTimeout(600);
    await shot(page, scheme === 'dark' ? 'compare-dark' : 'compare-inline-light');
    await page.close();
  }
};

// Pinned tabs (issue #71): two pinned tabs first, with their pin, and the tab menu (pin, split,
// move to another group).
scenarios['pinned-tabs'] = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  for (const name of ['Program.cs', 'OrdersController.cs', 'Order.cs', 'OrderLine.cs'])
    await goToFile(page, name);
  for (const name of ['Order.cs', 'Program.cs']) {
    await page.getByRole('tab', { name, exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Épingler l’onglet' }).click();
    await page.waitForTimeout(200);
  }
  await page.getByRole('tab', { name: 'OrderLine.cs', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Diviser à droite' }).hover();
  await page.waitForTimeout(600);
  await shot(page, 'pinned-tabs-dark');
  await page.close();
};

// Decompiled sources (issue #78, simulated Roslyn): F12 on `ILogger` in the controller, the
// notice of the first decompiled document, then the read-only `ILogger.cs` decompiled from
// Microsoft.Extensions.Logging.Abstractions with its banner and badge; "Original source" asks
// before the SourceLink download, then opens the original file.
scenarios.decompiled = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    await goToFile(page, 'OrdersController.cs');
    await page.locator('.statusbar .lsp-status[data-state="ready"]').waitFor();
    await page.waitForTimeout(800);
    await page
      .locator('.monaco-editor .view-line span span', { hasText: /^ILogger$/ })
      .first()
      .click();
    await page.keyboard.press('F12');
    await page.getByRole('button', { name: 'Afficher le code décompilé' }).click();
    await page.locator('.editor-decompiled').waitFor();
    await page.locator('.monaco-editor .view-lines').first().waitFor();
    await page.waitForTimeout(800);
    if (scheme === 'dark') {
      // Hover inside the decompiled document: the server answers there too.
      await page
        .locator('.monaco-editor .view-line span span', { hasText: /^ILogger$/ })
        .first()
        .hover();
      await page.locator('.monaco-hover').first().waitFor();
      await page.waitForTimeout(500);
      await shot(page, 'decompiled-dark');
    } else {
      await page.getByRole('button', { name: 'Source d’origine' }).click();
      await page.getByRole('dialog').waitFor();
      await page.waitForTimeout(400);
      await shot(page, 'decompiled-sourcelink-ask-light');
      await page.getByRole('button', { name: 'Télécharger', exact: true }).click();
      await page.locator('.editor-tab.active', { hasText: 'ILogger.cs' }).waitFor();
      await page.locator('.editor-decompiled', { hasText: 'SourceLink' }).waitFor();
      await page.waitForTimeout(800);
      await shot(page, 'decompiled-sourcelink-light');
    }
    await page.close();
  }
};

/** Like `session`, with a query of the address (`?keymap`, `?import`: shown for Playwright too). */
async function sessionWith(colorScheme, query) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme,
    locale: 'fr-FR',
  });
  await page.goto(`${url}?${query}`);
  await page.waitForTimeout(800);
  return page;
}

// Settings of another IDE (VS Code, Rider, Visual Studio) from the first-start question.
scenarios.importSettings = async () => {
  const page = await sessionWith('dark', 'keymap');
  await page.getByRole('button', { name: 'Importer les réglages d’un autre IDE…' }).click();
  await page.getByRole('option', { name: /Visual Studio Code/ }).waitFor();
  await page.waitForTimeout(900);
  await shot(page, 'import-settings-vscode');
  await page.getByRole('option', { name: /Rider/ }).click();
  await page.waitForTimeout(700);
  await shot(page, 'import-settings-rider');
  await page.close();
};

// VS Code's launch configurations and tasks of a workspace: the offer, then the launch editor.
scenarios.importVscode = async () => {
  let page = await sessionWith('dark', 'import');
  await page.getByText('Fabrikam.Logging').first().click();
  await page.getByText('Configurations VS Code trouvées').waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'import-vscode-offer');
  await page.close();
  // A new session: no offer over the launch configurations editor.
  page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('Configurations de lancement');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.locator('.launch-import').click();
  await page.waitForTimeout(900);
  await shot(page, 'import-vscode-launch');
  await page.close();
};

// Inlay hints of the C# server: parameter names of literals, types of `var`.
scenarios.inlayHints = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+P');
  await page.keyboard.type('OrderTests');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  // The server loads its projects (the status bar then names it), then the hints come.
  await page.getByText('Roslyn', { exact: true }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await shot(page, 'inlay-hints');
  await page.close();
};

// Local history of a file: its versions and the diff with the current text.
scenarios.localHistory = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+P');
  await page.keyboard.type('Order.cs');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('Historique local');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: /il y a 2 heures/ }).click();
  await page.waitForTimeout(1500);
  await shot(page, 'local-history');
  await page.close();
};

// Notes (a scratchpad): JSON pasted in a note, recognised and formatted, beside an XML note; then the notes list of the start page and "Open in Baku" in the settings.
scenarios.notes = async () => {
  const page = await session('dark');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+N');
  await page.waitForTimeout(1500);
  // Pasted (no tags closed by the editor as when typed).
  await page.keyboard.insertText(
    '<order id="1042"><customer>Contoso</customer><line sku="W-1" qty="2"/></order>',
  );
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: /^Formater le XML/ }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+N');
  await page.waitForTimeout(1000);
  await page.keyboard.insertText(
    '{"orderId":1042,"customer":{"name":"Contoso","country":"FR"},"lines":[{"sku":"W-1","qty":2,"price":19.9},{"sku":"G-7","qty":1,"price":4.5}],"paid":true}',
  );
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /^Formater le JSON/ }).click();
  await page.mouse.move(800, 500);
  await page.waitForTimeout(800);
  await shot(page, 'notes');
  await page.close();

  const start = await session('dark');
  await start.evaluate(() => {
    const now = Date.now();
    localStorage.setItem(
      'baku.demo.notes',
      JSON.stringify({
        'n-demo-01': {
          text: 'SELECT Id, Total FROM Orders WHERE Paid = 0',
          modifiedMs: now - 3 * 86400e3,
        },
        'n-demo-02': {
          text: '<order id="1042">\n  <customer>Contoso</customer>\n</order>',
          modifiedMs: now - 7200e3,
        },
        'n-demo-03': { text: '{\n  "orderId": 1042,\n  "paid": true\n}', modifiedMs: now - 60e3 },
      }),
    );
  });
  await start.reload();
  await start.waitForTimeout(1200);
  await shot(start, 'notes-start');
  await start.keyboard.press('Control+,');
  await start.waitForTimeout(800);
  await start.getByRole('switch', { name: 'Ouvrir dans Baku' }).click();
  await start.waitForTimeout(500);
  await start.getByRole('switch', { name: 'Ouvrir dans Baku' }).scrollIntoViewIfNeeded();
  await shot(start, 'open-in-baku');
  await start.close();
};

// Tab groups: grouped by project (Api, Domain, shop-web), a group made by hand ("Revue") with
// its bubble open (name, colour); in the light theme, by extension with a collapsed group.
scenarios['tab-groups'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.waitForTimeout(300);
    const files =
      scheme === 'dark'
        ? ['OrdersController.cs', 'Order.cs', 'orders.component.ts', 'Program.cs', 'OrderLine.cs']
        : ['OrdersController.cs', 'Order.cs', 'orders.component.ts', 'Program.cs', 'README.md'];
    for (const name of files) await goToFile(page, name);
    const mode = scheme === 'dark' ? 'Par projet' : 'Par extension';
    await runCommand(page, 'grouper les onglets', mode);
    await page.waitForTimeout(500);
    const tab = (name) =>
      page.locator('.editor-tab', { has: page.locator('.editor-tab-name', { hasText: name }) });
    if (scheme === 'dark') {
      await tab('OrderLine.cs').first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Groupe d’onglets', exact: true }).hover();
      await page.getByRole('menuitem', { name: 'Nouveau groupe', exact: true }).click();
      await page.locator('.tab-group-editor input').waitFor();
      await page.keyboard.type('Revue', { delay: 30 });
      await page.locator('.tab-group-color').nth(4).click();
      await page.locator('.tab-group-editor input').focus();
      await page.waitForTimeout(500);
    } else {
      await page.locator('.tab-group-chip', { hasText: '.cs' }).first().click();
      await page.waitForTimeout(500);
    }
    await shot(page, `tab-groups-${scheme}`);
    await page.close();
  }
};

// Git around the editor: the branch picker of the status bar, the history of a file and the
// comparison of a commit with its parent (read-only revisions).
scenarios['git-history'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await gitSession(scheme);
    if (scheme === 'dark') {
      await page.locator('.statusbar .git-status').click();
      await page.locator('.git-branch-list [role="option"]').first().waitFor();
      await page.keyboard.type('re', { delay: 40 });
      await page.waitForTimeout(500);
      await shot(page, 'git-branches');
      await page.keyboard.press('Escape');
    }
    await openOrders(page);
    await runCommand(page, 'historique git', 'Historique Git du fichier');
    await page.locator('.git-history-list [role="option"]').first().waitFor();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
    if (scheme === 'dark') {
      await shot(page, 'git-history-dark');
      await page.keyboard.press('Enter');
      await page.locator('.compare-side-label').first().waitFor();
      await page.waitForTimeout(1200);
      await shot(page, 'git-history-compare');
    } else await shot(page, 'git-history-light');
    await page.close();
  }
};

// Workspace names: a main tab named in Baku (an alias), the solution's menu with "Rename
// solution…" and "Edit … as text"; in the light theme, the tab's name edited in place.
scenarios['workspace-rename'] = async () => {
  for (const scheme of ['dark', 'light']) {
    const page = await session(scheme);
    await page.getByText('Contoso.Shop').first().click();
    await page.locator('.ws-tab.active .ws-tab-name', { hasText: 'Contoso.Shop' }).waitFor();
    await page.locator('.ws-tab.active').dblclick();
    await page.locator('.ws-tab-input').waitFor();
    await page.keyboard.type('Boutique', { delay: 40 });
    if (scheme === 'dark') {
      await page.keyboard.press('Enter');
      await page
        .getByRole('treeitem', { name: 'Contoso.Shop', exact: true })
        .click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Renommer la solution…' }).hover();
    }
    await page.waitForTimeout(500);
    await shot(page, `workspace-rename-${scheme}`);
    await page.close();
  }
};

// "Seasons" themes (@bestiaire/seasons): Christmas on the start page (snow, Santa hat), spring
// in the editor (light palette, petals, flower crown), the Konami burst of New Year, and the
// "Seasons and holidays" settings. The occasion is forced, except Christmas (the date's
// occasion in December): run it between 1 and 29 December for the same picture.
async function seasonsSession(colorScheme, shown) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme,
    locale: 'fr-FR',
  });
  await page.addInitScript(
    ([kind, shown]) => {
      if (sessionStorage.getItem('baku.shots.seeded')) return;
      sessionStorage.setItem('baku.shots.seeded', '1');
      const theme =
        kind === 'dark' ? { darkTheme: 'seasonal-dark' } : { lightTheme: 'seasonal-light' };
      const state = { theme: kind, ...theme, seasonShown: shown };
      localStorage.setItem('baku.settings', JSON.stringify({ state, version: 1 }));
      // No greeting toast over the picture (same key as `dayKey` of the kit).
      const d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      localStorage.setItem('baku.seasons.greeted', day);
    },
    [colorScheme, shown],
  );
  await page.goto(url);
  // The sky fills up for a few seconds.
  await page.waitForTimeout(3000);
  return page;
}
scenarios.seasons = async () => {
  let page = await seasonsSession('dark', 'auto');
  await shot(page, 'seasons-christmas-dark');
  await page.keyboard.press('Control+,');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Apparence' }).click();
  await page.getByRole('heading', { name: 'Saisons et fêtes' }).scrollIntoViewIfNeeded();
  await page.locator('.settings-content').evaluate((el) => (el.scrollTop += 260));
  await page.waitForTimeout(500);
  await shot(page, 'seasons-settings-dark');
  await page.close();

  page = await seasonsSession('light', 'spring');
  await page.getByText('Contoso.Shop').first().click();
  await page.waitForTimeout(300);
  const item = (name) => page.getByRole('treeitem', { name, exact: true });
  for (const name of ['src', 'Contoso.Shop.Api', 'Controllers']) await item(name).click();
  await item('CheckoutController.cs').dblclick();
  await page.locator('.monaco-editor .view-lines').first().waitFor();
  // Grammars and code lenses load on demand.
  await page.waitForTimeout(5000);
  await shot(page, 'seasons-spring-light');
  await page.close();

  page = await seasonsSession('dark', 'newYear');
  for (const key of ['Up', 'Up', 'Down', 'Down', 'Left', 'Right', 'Left', 'Right'])
    await page.keyboard.press(`Arrow${key}`);
  await page.keyboard.press('b');
  await page.keyboard.press('a');
  await page.waitForTimeout(2200);
  await shot(page, 'seasons-newyear-dark');
  await page.close();
};

const wanted = process.argv.slice(2);
try {
  for (const [name, run] of Object.entries(scenarios))
    if (!wanted.length || wanted.includes(name)) await run();
} finally {
  await browser.close();
  if (server?.pid) {
    if (process.platform === 'win32') server.kill();
    else process.kill(-server.pid);
  }
}
console.log(`Screenshots in ${out}`);
