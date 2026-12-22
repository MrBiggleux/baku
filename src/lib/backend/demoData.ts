/*
 * Simulated workspaces of the demo engine: a .NET + Angular solution, a .slnx library and a
 * plain folder. Fictitious names only.
 */
import type { AttachedFolder, Workspace } from '../types';
import { NETFX_FILES, NETFX_ROOT, NETFX_WORKSPACE } from './demoNetfxData';
import { DEMO_VSCODE_FILES } from './demoImport';
import { DEMO_ASPIRE_FILES } from './demoAspireFiles';
import { DEMO_RESOURCE_FILES } from './demoResources';

const SHOP: Workspace = {
  kind: 'sln',
  name: 'Contoso.Shop',
  path: '/demo/contoso-shop/Contoso.Shop.sln',
  root: '/demo/contoso-shop',
  // Attached folders come from the demo store (DEMO_ATTACHED, demo.ts), as from workspaces.json.
  attached: [],
  solution: {
    configurations: ['Debug|Any CPU', 'Release|Any CPU'],
    nodes: [
      {
        type: 'folder',
        name: 'Solution Items',
        children: [
          { type: 'file', path: 'Directory.Build.props' },
          { type: 'file', path: 'README.md' },
        ],
      },
      {
        type: 'folder',
        name: 'src',
        children: [
          {
            type: 'project',
            name: 'Contoso.Shop.Api',
            path: 'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj',
            kind: 'c-sharp',
          },
          {
            type: 'project',
            name: 'Contoso.Shop.Domain',
            path: 'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
            kind: 'c-sharp',
          },
          {
            type: 'project',
            name: 'Contoso.Shop.Infrastructure',
            path: 'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj',
            kind: 'c-sharp',
          },
          {
            type: 'project',
            name: 'shop-web',
            path: 'src/shop-web/shop-web.esproj',
            kind: 'other',
          },
          {
            type: 'project',
            name: 'Contoso.Shop.AppHost',
            path: 'src/Contoso.Shop.AppHost/Contoso.Shop.AppHost.csproj',
            kind: 'c-sharp',
          },
        ],
      },
      {
        type: 'folder',
        name: 'tests',
        children: [
          {
            type: 'project',
            name: 'Contoso.Shop.Tests',
            path: 'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj',
            kind: 'c-sharp',
          },
        ],
      },
    ],
  },
};

const LIBRARY: Workspace = {
  kind: 'slnx',
  name: 'Fabrikam.Logging',
  path: '/demo/fabrikam-logging/Fabrikam.Logging.slnx',
  root: '/demo/fabrikam-logging',
  attached: [],
  solution: {
    configurations: ['Debug|Any CPU', 'Release|Any CPU'],
    nodes: [
      {
        type: 'project',
        name: 'Fabrikam.Logging',
        path: 'src/Fabrikam.Logging/Fabrikam.Logging.csproj',
        kind: 'c-sharp',
      },
      {
        type: 'project',
        name: 'Fabrikam.Logging.Tests',
        path: 'tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj',
        kind: 'f-sharp',
      },
    ],
  },
};

const NOTES: Workspace = {
  kind: 'folder',
  name: 'team-notes',
  path: '/demo/team-notes',
  root: '/demo/team-notes',
  attached: [],
  solution: { configurations: [], nodes: [] },
};

/** A sketch folder (ADR 0019): an Arduino weather station, its `sketch.yaml` and a library. */
const WEATHER: Workspace = {
  kind: 'folder',
  name: 'WeatherStation',
  path: '/demo/WeatherStation',
  root: '/demo/WeatherStation',
  attached: [],
  solution: { configurations: [], nodes: [] },
};

export const DEMO_WORKSPACES: readonly Workspace[] = [
  SHOP,
  LIBRARY,
  NOTES,
  NETFX_WORKSPACE,
  WEATHER,
];

/** Angular back-office attached to Contoso.Shop by default (issue #38), outside its folder. */
export const DEMO_UI_FOLDER: AttachedFolder = {
  id: 'ui',
  name: 'contoso-ui',
  path: '/demo/contoso-ui',
};

/** Attached folders of the demo workspaces until the user changes them, by workspace path. */
export const DEMO_ATTACHED: Record<string, AttachedFolder[]> = {
  [SHOP.path]: [DEMO_UI_FOLDER],
};

/** Files of the demo workspaces, by root; `ignored`: excluded by `.gitignore`. */
export const DEMO_FILES: Record<string, { path: string; ignored?: boolean }[]> = {
  '/demo/contoso-shop': [
    ...[
      '.baku/launch.json',
      '.baku/integrations.json',
      ...DEMO_VSCODE_FILES['/demo/contoso-shop'],
      '.editorconfig',
      '.gitignore',
      'Contoso.Shop.sln',
      'Directory.Build.props',
      'README.md',
      '.github/workflows/ci.yml',
      'docs/architecture.md',
      'docs/adr/0001-modular-monolith.md',
      'docs/images/overview.png',
      // Log files of the API (issue #57): Serilog compact JSON (followed) and text.
      'logs/api-20261103.clef',
      'logs/api-20261103.log',
      'logs/worker-20261103.clef',
      'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj',
      'src/Contoso.Shop.Api/Program.cs',
      'src/Contoso.Shop.Api/appsettings.json',
      'src/Contoso.Shop.Api/appsettings.Development.json',
      'src/Contoso.Shop.Api/Controllers/CheckoutController.cs',
      'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      'src/Contoso.Shop.Api/Controllers/ProductsController.cs',
      // Blazor component (live preview of .razor files).
      'src/Contoso.Shop.Api/Components/OrderBadge.razor',
      'src/Contoso.Shop.Api/Properties/launchSettings.json',
      'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
      'src/Contoso.Shop.Domain/Orders/Order.cs',
      'src/Contoso.Shop.Domain/Orders/OrderLine.cs',
      'src/Contoso.Shop.Domain/Orders/IOrderRepository.cs',
      'src/Contoso.Shop.Domain/Orders/OrderService.cs',
      'src/Contoso.Shop.Domain/Products/Product.cs',
      'src/Contoso.Shop.Domain/Products/SkuRules.cs',
      'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj',
      'src/Contoso.Shop.Infrastructure/ShopDbContext.cs',
      'src/Contoso.Shop.Infrastructure/Jobs/NightlyReport.cs',
      'src/Contoso.Shop.Infrastructure/Migrations/20261012_Initial.cs',
      'src/shop-web/angular.json',
      'src/shop-web/package.json',
      'src/shop-web/proxy.conf.js',
      'src/shop-web/tsconfig.json',
      'src/shop-web/vitest.config.ts',
      'src/shop-web/src/main.ts',
      'src/shop-web/src/index.html',
      'src/shop-web/src/styles.scss',
      'src/shop-web/src/test-setup.ts',
      'src/shop-web/src/app/app.component.ts',
      'src/shop-web/src/app/app.component.html',
      'src/shop-web/src/app/orders/orders.component.ts',
      'src/shop-web/src/app/orders/orders.service.ts',
      'src/shop-web/src/app/orders/orders.service.spec.ts',
      'src/shop-web/src/assets/i18n/en.json',
      'src/shop-web/src/assets/i18n/fr.json',
      'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj',
      'tests/Contoso.Shop.Tests/OrderTests.cs',
      'tests/Contoso.Shop.Tests/Products/ProductTests.cs',
      // Vendor assemblies without a NuGet package: references by HintPath (issue #65).
      'lib/Contoso.Legacy.Pricing.dll',
      // The EF6 model of the legacy pricing service (database first), read by the EF panel.
      'src/Contoso.Shop.Infrastructure/Legacy/Pricing.edmx',
      'lib/Northwind.Barcodes.dll',
      // Resources, appsettings and nested files (issues #61, #62, demoResources.ts).
      ...DEMO_RESOURCE_FILES['/demo/contoso-shop'],
      // Tools not in the solution ("Add an existing folder"), a template to embed.
      'tools/README.md',
      'tools/Contoso.Shop.Seeder/Contoso.Shop.Seeder.csproj',
      'tools/Contoso.Shop.Seeder/Program.cs',
      'tools/scripts/reset-database.ps1',
      'src/Contoso.Shop.Infrastructure/Emails/order-confirmed.html',
      // .NET Aspire AppHost (the Aspire panel).
      ...DEMO_ASPIRE_FILES,
    ].map((path) => ({ path })),
    { path: 'src/Contoso.Shop.Api/bin/Debug/net9.0/Contoso.Shop.Api.dll', ignored: true },
    { path: 'src/Contoso.Shop.Api/obj/project.assets.json', ignored: true },
    { path: 'src/shop-web/node_modules/.package-lock.json', ignored: true },
    // Generated 50 000-line file of the editor benchmark (demoFiles.ts, issue #13).
    { path: 'src/Generated/Huge.cs', ignored: true },
    // Generated 5 000-line Markdown document of the preview measurement (issue #18).
    { path: 'docs/generated/Large.md', ignored: true },
    // Generated log of 1 000 000 events of the log viewer measurement (demoLogs.ts, issue #57).
    { path: 'logs/generated/perf-1m.log', ignored: true },
  ],
  '/demo/contoso-ui': [
    ...[
      '.gitignore',
      'README.md',
      'angular.json',
      'package.json',
      'proxy.conf.json',
      'tsconfig.json',
      'src/main.ts',
      'src/index.html',
      'src/styles.scss',
      'src/environments/environment.ts',
      'src/app/app.component.ts',
      'src/app/app.component.html',
      'src/app/app.component.scss',
      'src/app/app.routes.ts',
      'src/app/products/product.ts',
      'src/app/products/products.service.ts',
      'src/app/products/products.service.spec.ts',
      'src/app/products/product-list.component.ts',
      'src/app/products/product-list.component.spec.ts',
      'src/app/products/product-list.component.html',
      'src/app/products/product-list.component.scss',
    ].map((path) => ({ path })),
    { path: 'node_modules/.package-lock.json', ignored: true },
  ],
  '/demo/fabrikam-logging': [
    ...DEMO_VSCODE_FILES['/demo/fabrikam-logging'],
    'Fabrikam.Logging.slnx',
    'README.md',
    'src/Fabrikam.Logging/Fabrikam.Logging.csproj',
    'src/Fabrikam.Logging/LogSink.cs',
    'tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj',
    'tests/Fabrikam.Logging.Tests/SinkTests.fs',
  ].map((path) => ({ path })),
  '/demo/team-notes': ['README.md', 'meetings/2026-10-28.md', 'diagrams/flow.md'].map((path) => ({
    path,
  })),
  '/demo/WeatherStation': [
    'WeatherStation.ino',
    'sketch.yaml',
    'README.md',
    'src/Sensors.h',
    'src/Sensors.cpp',
    'data/config.json',
    { path: 'build/arduino.avr.uno/WeatherStation.ino.hex', ignored: true },
  ].map((entry) => (typeof entry === 'string' ? { path: entry } : entry)),
  // Legacy .NET Framework solution, compile-checked (issue #37).
  [NETFX_ROOT]: [...NETFX_FILES, ...DEMO_RESOURCE_FILES[NETFX_ROOT].map((path) => ({ path }))],
};
