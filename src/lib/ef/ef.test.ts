// Entity Framework manager (ADR 0018): the model drawn as a graph, saved positions over the
// layout, the document paths, the startup project and the rows of the EF panel.
import { describe, expect, it } from 'vitest';
import type { LayoutResult } from '../diagrams/layout';
import {
  contextKey,
  defaultStartup,
  efDocumentPath,
  efDocumentTitle,
  parseEfDocument,
  toolMismatch,
  toolVersionFor,
} from './documents';
import { modelGraph, propertyType, storeName, withPositions } from './graph';
import { efRows, rowScope } from './tree';
import type { EfDiscovery, EfEntity, EfModel, EfProject } from './types';

const LABELS = {
  pk: 'PK',
  fk: 'FK',
  owned: 'owned',
  keyless: 'keyless',
  view: 'view',
  abstract: 'abstract',
  complex: 'complex',
};

const entity = (e: Partial<EfEntity> & { name: string }): EfEntity => ({
  properties: [],
  keys: [],
  foreignKeys: [],
  navigations: [],
  skipNavigations: [],
  indexes: [],
  ...e,
});

const MODEL: EfModel = {
  entities: [
    entity({
      name: 'Shop.Customer',
      shortName: 'Customer',
      table: 'Customers',
      schema: 'sales',
      properties: [
        { name: 'Id', clrType: 'int', primaryKey: true },
        { name: 'Email', clrType: 'string', nullable: true },
      ],
      complexProperties: [{ name: 'Credit', clrType: 'Money', properties: [] }],
    }),
    entity({
      name: 'Shop.Address',
      shortName: 'Address',
      owned: true,
      foreignKeys: [
        {
          properties: ['CustomerId'],
          principalEntity: 'Shop.Customer',
          principalKey: ['Id'],
          ownership: true,
          unique: true,
          principalToDependent: 'Address',
        },
      ],
    }),
    entity({
      name: 'Shop.Order',
      shortName: 'Order',
      table: 'Orders',
      properties: [{ name: 'CustomerId', clrType: 'int', foreignKey: true }],
      foreignKeys: [
        {
          properties: ['CustomerId'],
          principalEntity: 'Shop.Customer',
          principalKey: ['Id'],
          dependentToPrincipal: 'Customer',
        },
        // A principal outside the model is not drawn.
        { properties: ['X'], principalEntity: 'Other.Thing', principalKey: ['Id'] },
      ],
    }),
    entity({ name: 'Shop.Product', shortName: 'Product', abstract: true }),
    entity({ name: 'Shop.Book', shortName: 'Book', baseType: 'Shop.Product' }),
    entity({ name: 'Shop.Total', shortName: 'Total', keyless: true, view: 'Totals' }),
  ],
};

describe('EF model graph', () => {
  it('draws entities with their properties, marks and store', () => {
    const graph = modelGraph(MODEL, 'ShopContext', LABELS);
    expect(graph.kind).toBe('classes');
    const customer = graph.nodes.find((n) => n.id === 'Shop.Customer')!;
    expect(customer).toMatchObject({
      label: 'Customer',
      kind: 'entity',
      detail: 'sales.Customers',
    });
    expect(customer.members?.map((m) => [m.name, m.type, m.tags])).toEqual([
      ['Id', 'int', ['PK']],
      ['Email', 'string?', []],
      ['Credit', 'Money', ['complex']],
    ]);
    expect(graph.nodes.find((n) => n.id === 'Shop.Address')?.badges).toEqual(['owned']);
    expect(graph.nodes.find((n) => n.id === 'Shop.Product')?.badges).toEqual(['abstract']);
    expect(graph.nodes.find((n) => n.id === 'Shop.Total')).toMatchObject({
      badges: ['keyless'],
      detail: 'view Totals',
    });
  });

  it('draws inheritance, ownership and foreign keys inside the model', () => {
    const graph = modelGraph(MODEL, 'ShopContext', LABELS);
    const edges = graph.edges.map((e) => [e.kind, e.from, e.to, e.label ?? '', !!e.many]);
    expect(edges).toEqual([
      ['association', 'Shop.Customer', 'Shop.Address', 'Address', false],
      ['association', 'Shop.Order', 'Shop.Customer', 'Customer', false],
      ['inherits', 'Shop.Book', 'Shop.Product', '', false],
    ]);
  });

  it('writes nullable types and store names', () => {
    expect(propertyType({ name: 'A', clrType: 'int?', nullable: true })).toBe('int?');
    expect(propertyType({ name: 'A', clrType: 'string', nullable: true })).toBe('string?');
    expect(propertyType({ name: 'A' })).toBeUndefined();
    expect(storeName(entity({ name: 'x', table: 'T' }), LABELS)).toBe('T');
    expect(storeName(entity({ name: 'x', view: 'V', viewSchema: 's' }), LABELS)).toBe('view s.V');
    expect(storeName(entity({ name: 'x' }), LABELS)).toBeUndefined();
  });
});

describe('diagram positions', () => {
  const layout: LayoutResult = {
    width: 400,
    height: 300,
    nodes: [
      { id: 'a', x: 24, y: 24, w: 100, h: 60 },
      { id: 'b', x: 24, y: 200, w: 100, h: 60 },
      { id: 'c', x: 250, y: 24, w: 100, h: 60 },
    ],
    groups: [],
    edges: [
      {
        id: 'ab',
        points: [
          [74, 84],
          [74, 120],
          [74, 200],
        ],
      },
      {
        id: 'ac',
        points: [
          [124, 54],
          [250, 54],
        ],
      },
    ],
  };
  const edges = [
    { id: 'ab', from: 'a', to: 'b', kind: 'association' as const },
    { id: 'ac', from: 'a', to: 'c', kind: 'association' as const },
  ];

  it('keeps the layout without positions', () => {
    expect(withPositions(layout, edges, {})).toBe(layout);
    expect(withPositions(layout, edges, { gone: { x: 1, y: 1 } })).toBe(layout);
  });

  it('moves nodes, redraws their edges border to border and grows the canvas', () => {
    const moved = withPositions(layout, edges, { b: { x: 600, y: 24 } });
    expect(moved.nodes.find((n) => n.id === 'b')).toMatchObject({ x: 600, y: 24 });
    // a → b now runs horizontally, from a's right border to b's left border.
    expect(moved.edges.find((e) => e.id === 'ab')?.points).toEqual([
      [124, 54],
      [600, 54],
    ]);
    // An edge between unmoved nodes keeps its route.
    expect(moved.edges.find((e) => e.id === 'ac')).toBe(layout.edges[1]);
    expect(moved.width).toBe(724);
    expect(moved.height).toBe(300);
  });
});

describe('EF documents', () => {
  it('names contexts and EDMX files as virtual paths', () => {
    const path = efDocumentPath({
      kind: 'context',
      project: 'src/Data/Data.csproj',
      context: 'ShopContext',
    });
    expect(path).toBe('ef:context:src/Data/Data.csproj#ShopContext');
    expect(parseEfDocument(path)).toEqual({
      kind: 'context',
      project: 'src/Data/Data.csproj',
      context: 'ShopContext',
    });
    expect(efDocumentTitle(path)).toBe('ShopContext');
    const edmx = efDocumentPath({ kind: 'edmx', path: 'legacy/Model.edmx' });
    expect(parseEfDocument(edmx)).toEqual({ kind: 'edmx', path: 'legacy/Model.edmx' });
    expect(efDocumentTitle(edmx)).toBe('Model.edmx');
    expect(parseEfDocument('src/a.cs')).toBeNull();
    expect(parseEfDocument('ef:context:nohash')).toBeNull();
    expect(contextKey('p', 'C')).toBe('p#C');
  });

  it('offers the tool at the project version and tells a mismatch', () => {
    const project = { framework: 'core', efVersion: '9.0.10' } as EfProject;
    expect(toolVersionFor(project)).toBe('9.0.10');
    expect(toolVersionFor({ ...project, designVersion: '9.0.11' })).toBe('9.0.11');
    expect(toolVersionFor({ ...project, framework: 'ef6' })).toBeNull();
    expect(toolVersionFor({ ...project, efVersion: '$(EfVersion)' })).toBeNull();
    expect(toolMismatch('8.0.11', '9.0.10')).toBe(true);
    expect(toolMismatch('9.0.1', '9.0.10')).toBe(false);
    expect(toolMismatch(undefined, '9.0.10')).toBe(false);
  });
});

const project = (p: Partial<EfProject> & { path: string }): EfProject => ({
  name: p.path.split('/').pop()!.replace('.csproj', ''),
  framework: null,
  providers: [],
  targetFrameworks: ['net9.0'],
  netfx: false,
  executable: false,
  references: [],
  contexts: [],
  migrations: [],
  connectionStrings: [],
  ...p,
});

const DISCOVERY: EfDiscovery = {
  projects: [
    project({ path: 'Api/Api.csproj', executable: true, references: ['Data/Data.csproj'] }),
    project({
      path: 'Data/Data.csproj',
      framework: 'core',
      efVersion: '9.0.10',
      contexts: [
        {
          name: 'ShopContext',
          file: 'Data/ShopContext.cs',
          line: 4,
          factory: 'ShopFactory',
          entitySets: [{ name: 'Orders', entity: 'Order', file: 'Data/Order.cs', line: 3 }],
        },
      ],
      migrations: [
        { id: '1_Initial', name: 'Initial', context: 'ShopContext', file: 'Data/M/1_Initial.cs' },
      ],
    }),
    project({ path: 'Tool/Tool.csproj', executable: true }),
  ],
  edmx: ['legacy/Model.edmx'],
  tool: null,
};

describe('EF panel rows', () => {
  it('chooses the startup project as Visual Studio does', () => {
    expect(defaultStartup(DISCOVERY, 'Data/Data.csproj')).toBe('Api/Api.csproj');
    expect(defaultStartup(DISCOVERY, 'Data/Data.csproj', 'Tool/Tool.csproj')).toBe(
      'Tool/Tool.csproj',
    );
    // Any project can be chosen (the probe says when it is no application); an unknown one not.
    expect(defaultStartup(DISCOVERY, 'Data/Data.csproj', 'Data/Data.csproj')).toBe(
      'Data/Data.csproj',
    );
    expect(defaultStartup(DISCOVERY, 'Data/Data.csproj', 'Gone/Gone.csproj')).toBe(
      'Api/Api.csproj',
    );
    expect(defaultStartup(DISCOVERY, 'Tool/Tool.csproj')).toBe('Tool/Tool.csproj');
  });

  const base = {
    models: {},
    migrations: {},
    probes: {},
    toggled: new Set<string>(),
    viewLabel: 'view',
  };

  it('lists projects of contexts, contexts, closed lists and EDMX files', () => {
    const rows = efRows(DISCOVERY, base);
    expect(rows.map((r) => `${r.depth}:${r.kind}`)).toEqual([
      '0:project',
      '1:context',
      '2:entities',
      '2:migrations',
      '0:edmx-group',
      '1:edmx',
    ]);
    expect(rowScope(rows[0])).toEqual({ project: 'Data/Data.csproj', context: 'ShopContext' });
    expect(rowScope(rows[5])).toBeNull();
  });

  it('opens lists, shows the model and the migration status once read', () => {
    const toggled = new Set([
      'g:Data/Data.csproj#ShopContext:entities',
      'g:Data/Data.csproj#ShopContext:migrations',
    ]);
    const before = efRows(DISCOVERY, { ...base, toggled });
    expect(
      before
        .filter((r) => r.kind === 'entity')
        .map((r) => r.kind === 'entity' && [r.label, r.file]),
    ).toEqual([['Order', 'Data/Order.cs']]);
    expect(before.find((r) => r.kind === 'migration')).toMatchObject({
      migration: { id: '1_Initial', applied: undefined },
      file: 'Data/M/1_Initial.cs',
    });
    const after = efRows(DISCOVERY, {
      ...base,
      toggled,
      models: {
        'Data/Data.csproj#ShopContext': {
          project: 'Data/Data.csproj',
          context: 'ShopContext',
          model: MODEL,
          messages: [],
          readAt: 0,
          durationMs: 1,
          totalMs: 1,
        },
        // A context only the probe found.
        'Data/Data.csproj#AuditContext': {
          project: 'Data/Data.csproj',
          context: 'AuditContext',
          error: 'boom',
          messages: [],
          readAt: 0,
          durationMs: 1,
          totalMs: 1,
        },
      },
      migrations: {
        'Data/Data.csproj#ShopContext': {
          list: [
            { id: '1_Initial', name: 'Initial', applied: true },
            { id: '2_Next', name: 'Next', applied: false },
          ],
          loading: false,
          error: null,
        },
      },
      probes: { 'Data/Data.csproj': { status: 'failed', stage: 'build', error: null } },
    });
    expect(after.filter((r) => r.kind === 'entity')).toHaveLength(MODEL.entities.length);
    expect(
      after
        .filter((r) => r.kind === 'migration')
        .map((r) => r.kind === 'migration' && r.migration.applied),
    ).toEqual([true, false]);
    expect(
      after.filter((r) => r.kind === 'context').map((r) => r.kind === 'context' && r.name),
    ).toEqual(['ShopContext', 'AuditContext']);
    expect(after[1].kind).toBe('problem');
    // Folded project: its rows are hidden.
    const folded = efRows(DISCOVERY, { ...base, toggled: new Set(['p:Data/Data.csproj']) });
    expect(folded.map((r) => r.kind)).toEqual(['project', 'edmx-group', 'edmx']);
  });
});
