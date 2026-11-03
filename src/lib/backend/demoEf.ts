// Entity Framework manager of the demo engine (ADR 0018): Contoso.Shop's EF Core 9 context
// (`ShopDbContext` of Contoso.Shop.Infrastructure, started by Contoso.Shop.Api), the model the
// probe would read from its code, migrations with their status, `dotnet ef` runs simulated in
// the Output panel, and a legacy `.edmx` file. Types only from the app (engine chunk).
import type {
  EfContextInfo,
  EfDiagramPositions,
  EfDiscovery,
  EfEntity,
  EfMigration,
  EfModel,
  EfOperation,
  EfTarget,
  ProbeRequest,
  ProbeResult,
} from '../ef/types';
import type { OutputEntry } from '../types';
import { demoSimulatedRun } from './demoProcess';

const SHOP = '/demo/contoso-shop';
const INFRA = 'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj';
const API = 'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj';
export const DEMO_EDMX = 'src/Contoso.Shop.Infrastructure/Legacy/Pricing.edmx';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const discovery: EfDiscovery = {
  projects: [
    {
      path: API,
      name: 'Contoso.Shop.Api',
      framework: null,
      designVersion: '9.0.10',
      providers: [],
      targetFrameworks: ['net9.0', 'net8.0'],
      netfx: false,
      executable: true,
      references: ['src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj', INFRA],
      contexts: [],
      migrations: [],
      connectionStrings: ['Shop'],
    },
    {
      path: INFRA,
      name: 'Contoso.Shop.Infrastructure',
      framework: 'core',
      efVersion: '9.0.10',
      providers: ['Microsoft.EntityFrameworkCore.SqlServer'],
      targetFrameworks: ['net9.0'],
      netfx: false,
      executable: false,
      references: ['src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj'],
      contexts: [
        {
          name: 'ShopDbContext',
          namespace: 'Contoso.Shop.Infrastructure',
          file: 'src/Contoso.Shop.Infrastructure/ShopDbContext.cs',
          line: 7,
          entitySets: [
            {
              name: 'Orders',
              entity: 'Order',
              file: 'src/Contoso.Shop.Domain/Orders/Order.cs',
              line: 12,
            },
            {
              name: 'Products',
              entity: 'Product',
              file: 'src/Contoso.Shop.Domain/Products/Product.cs',
              line: 3,
            },
          ],
        },
      ],
      migrations: [
        {
          id: '20261012_Initial',
          name: 'Initial',
          context: 'ShopDbContext',
          file: 'src/Contoso.Shop.Infrastructure/Migrations/20261012_Initial.cs',
        },
      ],
      connectionStrings: [],
    },
  ],
  edmx: [DEMO_EDMX],
  tool: { kind: 'local', version: '9.0.10', path: `${SHOP}/.config/dotnet-tools.json` },
};

const guid = 'Guid';
const entity = (e: Partial<EfEntity> & { name: string }): EfEntity => ({
  shortName: e.name.split('.').pop(),
  properties: [],
  keys: [],
  foreignKeys: [],
  navigations: [],
  skipNavigations: [],
  indexes: [],
  ...e,
});

/** What the probe reads from `ShopDbContext` (conventions and its `OnModelCreating`). */
const SHOP_MODEL: EfModel = {
  productVersion: '9.0.10',
  entities: [
    entity({
      name: 'Contoso.Shop.Domain.Orders.Order',
      clrType: 'Order',
      table: 'Orders',
      properties: [
        {
          name: 'Id',
          clrType: guid,
          column: 'Id',
          columnType: 'uniqueidentifier',
          primaryKey: true,
        },
        {
          name: 'CreatedAt',
          clrType: 'DateTimeOffset',
          column: 'CreatedAt',
          columnType: 'datetimeoffset',
        },
        { name: 'CustomerId', clrType: guid, column: 'CustomerId', columnType: 'uniqueidentifier' },
        {
          name: 'Status',
          clrType: 'OrderStatus',
          column: 'Status',
          columnType: 'nvarchar(16)',
          maxLength: 16,
        },
      ],
      keys: [{ properties: ['Id'], primary: true, name: 'PK_Orders' }],
      navigations: [
        { name: 'Lines', target: 'Contoso.Shop.Domain.Orders.OrderLine', collection: true },
      ],
    }),
    entity({
      name: 'Contoso.Shop.Domain.Orders.OrderLine',
      clrType: 'OrderLine',
      table: 'OrderLine',
      owned: true,
      ownership: {
        owner: 'Contoso.Shop.Domain.Orders.Order',
        navigation: 'Lines',
        collection: true,
      },
      properties: [
        {
          name: 'OrderId',
          clrType: guid,
          column: 'OrderId',
          columnType: 'uniqueidentifier',
          primaryKey: true,
          foreignKey: true,
          shadow: true,
        },
        {
          name: 'Id',
          clrType: 'int',
          column: 'Id',
          columnType: 'int',
          primaryKey: true,
          shadow: true,
          valueGenerated: 'OnAdd',
        },
        {
          name: 'ProductId',
          clrType: guid,
          column: 'ProductId',
          columnType: 'uniqueidentifier',
          foreignKey: true,
        },
        { name: 'Quantity', clrType: 'int', column: 'Quantity', columnType: 'int' },
        { name: 'UnitPrice', clrType: 'decimal', column: 'UnitPrice', columnType: 'decimal(18,2)' },
      ],
      keys: [{ properties: ['OrderId', 'Id'], primary: true, name: 'PK_OrderLine' }],
      foreignKeys: [
        {
          properties: ['OrderId'],
          principalEntity: 'Contoso.Shop.Domain.Orders.Order',
          principalKey: ['Id'],
          deleteBehavior: 'Cascade',
          required: true,
          ownership: true,
          principalToDependent: 'Lines',
          name: 'FK_OrderLine_Orders_OrderId',
        },
        {
          properties: ['ProductId'],
          principalEntity: 'Contoso.Shop.Domain.Products.Product',
          principalKey: ['Id'],
          deleteBehavior: 'Restrict',
          required: true,
          name: 'FK_OrderLine_Products_ProductId',
        },
      ],
      indexes: [{ properties: ['ProductId'], name: 'IX_OrderLine_ProductId' }],
    }),
    entity({
      name: 'Contoso.Shop.Domain.Products.Product',
      clrType: 'Product',
      table: 'Products',
      properties: [
        {
          name: 'Id',
          clrType: guid,
          column: 'Id',
          columnType: 'uniqueidentifier',
          primaryKey: true,
        },
        { name: 'Name', clrType: 'string', column: 'Name', columnType: 'nvarchar(max)' },
        { name: 'Price', clrType: 'decimal', column: 'Price', columnType: 'decimal(18,2)' },
        { name: 'Sku', clrType: 'string', column: 'Sku', columnType: 'nvarchar(450)' },
      ],
      keys: [{ properties: ['Id'], primary: true, name: 'PK_Products' }],
      indexes: [{ properties: ['Sku'], unique: true, name: 'IX_Products_Sku' }],
    }),
  ],
};

/** The legacy pricing model (`Legacy/Pricing.edmx` of Contoso.Shop.Infrastructure, EF6 database first). */
const PRICING_MODEL: EfModel = {
  entities: [
    entity({
      name: 'PricingModel.PriceList',
      clrType: 'PriceList',
      table: 'PriceLists',
      schema: 'pricing',
      properties: [
        {
          name: 'PriceListId',
          clrType: 'int',
          column: 'PriceListId',
          columnType: 'int',
          primaryKey: true,
          valueGenerated: 'OnAdd',
        },
        {
          name: 'Name',
          clrType: 'string',
          column: 'Name',
          columnType: 'nvarchar(80)',
          maxLength: 80,
        },
        { name: 'ValidFrom', clrType: 'DateTime', column: 'ValidFrom', columnType: 'datetime' },
      ],
      keys: [{ properties: ['PriceListId'], primary: true }],
      navigations: [
        { name: 'Prices', target: 'PricingModel.Price', collection: true, inverse: 'PriceList' },
      ],
    }),
    entity({
      name: 'PricingModel.Price',
      clrType: 'Price',
      table: 'Prices',
      schema: 'pricing',
      properties: [
        {
          name: 'PriceId',
          clrType: 'int',
          column: 'PriceId',
          columnType: 'int',
          primaryKey: true,
          valueGenerated: 'OnAdd',
        },
        {
          name: 'PriceListId',
          clrType: 'int',
          column: 'PriceListId',
          columnType: 'int',
          foreignKey: true,
        },
        {
          name: 'Sku',
          clrType: 'string',
          column: 'Sku',
          columnType: 'nvarchar(32)',
          maxLength: 32,
        },
        { name: 'Amount', clrType: 'decimal', column: 'Amount', columnType: 'decimal(18,2)' },
      ],
      keys: [{ properties: ['PriceId'], primary: true }],
      foreignKeys: [
        {
          properties: ['PriceListId'],
          principalEntity: 'PricingModel.PriceList',
          principalKey: ['PriceListId'],
          deleteBehavior: 'Cascade',
          required: true,
          dependentToPrincipal: 'PriceList',
        },
      ],
      navigations: [
        {
          name: 'PriceList',
          target: 'PricingModel.PriceList',
          onDependent: true,
          inverse: 'Prices',
        },
      ],
    }),
  ],
};

let migrations: EfMigration[] = [
  { id: '20261012_Initial', name: 'Initial', safeName: 'Initial', applied: true },
  {
    id: '20261028093000_AddOrderLines',
    name: 'AddOrderLines',
    safeName: 'AddOrderLines',
    applied: true,
  },
  {
    id: '20261102161500_AddProductStock',
    name: 'AddProductStock',
    safeName: 'AddProductStock',
    applied: false,
  },
];
const positions = new Map<string, EfDiagramPositions>();

const info = (text: string): OutputEntry => ({ text: `info:    ${text}`, level: 'INFO' });
const data = (text: string): OutputEntry => ({ text: `data:    ${text}` });
const plain = (text: string): OutputEntry => ({ text });

function stamp() {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

/** The lines `dotnet ef` would print for an operation, and its effect on the demo state. */
function simulate(
  target: EfTarget,
  operation: EfOperation,
): { lines: OutputEntry[]; exit: number } {
  const build = target.noBuild ? [] : [info('Build started...'), info('Build succeeded.')];
  switch (operation.kind) {
    case 'migrations-add': {
      const id = `${stamp()}_${operation.name}`;
      migrations = [
        ...migrations,
        { id, name: operation.name, safeName: operation.name, applied: false },
      ];
      const dir = `${SHOP}/src/Contoso.Shop.Infrastructure/${operation.outputDir || 'Migrations'}`;
      return {
        lines: [
          ...build,
          info("Done. To undo this action, use 'ef migrations remove'"),
          data('{'),
          data(`  "migrationFile": "${dir}/${id}.cs",`),
          data(`  "metadataFile": "${dir}/${id}.Designer.cs",`),
          data(`  "snapshotFile": "${dir}/ShopDbContextModelSnapshot.cs"`),
          data('}'),
        ],
        exit: 0,
      };
    }
    case 'migrations-remove': {
      const last = migrations[migrations.length - 1];
      if (last?.applied && !operation.force)
        return {
          lines: [
            ...build,
            {
              text: `error:   The migration '${last.id}' has already been applied to the database. Revert it and try again.`,
              level: 'ERROR',
            },
          ],
          exit: 1,
        };
      migrations = migrations.slice(0, -1);
      return {
        lines: [
          ...build,
          info(`Removing migration '${last?.id}'.`),
          info('Removing model snapshot.'),
          info('Done.'),
        ],
        exit: 0,
      };
    }
    case 'migrations-script':
      return {
        lines: [...build, info(`Writing '${operation.output}'...`), info('Done.')],
        exit: 0,
      };
    case 'database-update': {
      const target = operation.migration;
      const index =
        target === '0'
          ? -1
          : target
            ? migrations.findIndex((m) => m.name === target || m.id === target)
            : migrations.length - 1;
      const lines = [...build];
      migrations = migrations.map((m, i) => {
        const applied = i <= index;
        if (applied && !m.applied) lines.push(info(`Applying migration '${m.id}'.`));
        if (!applied && m.applied) lines.push(info(`Reverting migration '${m.id}'.`));
        return { ...m, applied };
      });
      lines.push(info('Done.'));
      return { lines, exit: 0 };
    }
    case 'db-context-scaffold': {
      const dir = operation.outputDir || 'Models';
      return {
        lines: [
          ...build,
          plain(
            'To protect potentially sensitive information in your connection string, you should move it out of source code.',
          ),
          data('{'),
          data(
            `  "contextFile": "${SHOP}/src/Contoso.Shop.Infrastructure/${operation.contextDir || dir}/${operation.contextName || 'ContosoShopContext'}.cs",`,
          ),
          data(
            `  "entityTypeFiles": ["${SHOP}/src/Contoso.Shop.Infrastructure/${dir}/Order.cs", "${SHOP}/src/Contoso.Shop.Infrastructure/${dir}/Product.cs"]`,
          ),
          data('}'),
        ],
        exit: 0,
      };
    }
    case 'tool-install':
      return {
        lines: [
          plain(
            `You can invoke the tool from this directory using the following commands: 'dotnet tool run dotnet-ef' or 'dotnet dotnet-ef'.`,
          ),
          plain(`Tool 'dotnet-ef' (version '${operation.version}') was successfully installed.`),
        ],
        exit: 0,
      };
    default:
      return { lines: [info('Done.')], exit: 0 };
  }
}

export const demoEf = {
  async discover(root: string): Promise<EfDiscovery> {
    await sleep(120);
    return root === SHOP ? structuredClone(discovery) : { projects: [], edmx: [], tool: null };
  },
  async probe(request: ProbeRequest): Promise<ProbeResult> {
    // The time of a real probe on a warm EF Core 9 application (build excluded).
    await sleep(900);
    if (!request.startupAssembly.startsWith(SHOP))
      throw { code: 'ef-not-built', subject: request.startupAssembly };
    return {
      framework: 'ef-core',
      efVersion: '9.0.10',
      runtime: '.NET 9.0.10',
      contexts: [
        {
          name: 'ShopDbContext',
          fullName: 'Contoso.Shop.Infrastructure.ShopDbContext',
          assembly: 'Contoso.Shop.Infrastructure',
          provider: 'Microsoft.EntityFrameworkCore.SqlServer',
          model: structuredClone(SHOP_MODEL),
          durationMs: 412,
        },
      ],
      messages: [],
      durationMs: 640,
      totalMs: 880,
    };
  },
  async edmx(_root: string, path: string): Promise<EfModel> {
    await sleep(80);
    if (path !== DEMO_EDMX) throw { code: 'not-found', subject: path };
    return structuredClone(PRICING_MODEL);
  },
  async migrations(): Promise<EfMigration[]> {
    await sleep(700);
    return structuredClone(migrations);
  },
  async contextInfo(): Promise<EfContextInfo> {
    await sleep(500);
    return {
      type: 'Contoso.Shop.Infrastructure.ShopDbContext',
      providerName: 'Microsoft.EntityFrameworkCore.SqlServer',
      databaseName: 'ContosoShop',
      dataSource: '(localdb)\\MSSQLLocalDB',
    };
  },
  async run(tabId: string, target: EfTarget, operation: EfOperation): Promise<string> {
    await sleep(60);
    const { lines, exit } = simulate(target, operation);
    const args = ['dotnet-ef', operation.kind.replace('-', ' '), '--project', target.project];
    return demoSimulatedRun(
      tabId,
      { program: 'dotnet', args, cwd: target.startupProject.replace(/\/[^/]*$/, '') },
      [{ lines: [], wait: 600 }, ...lines.map((l) => ({ lines: [l], wait: 140 }))],
      exit,
    );
  },
  async diagramRead(_root: string, context: string): Promise<EfDiagramPositions | null> {
    return structuredClone(positions.get(context) ?? null);
  },
  async diagramWrite(_root: string, value: EfDiagramPositions): Promise<void> {
    positions.set(value.context, structuredClone(value));
  },
};

/** Startup and context projects of the demo (screenshots, tests). */
export const DEMO_EF = { root: SHOP, infrastructure: INFRA, api: API };
