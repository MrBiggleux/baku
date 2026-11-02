/*
 * Simulated workspaces of the demo engine: a .NET + Angular solution, a .slnx library and a
 * plain folder. Fictitious names only.
 */
import type { Workspace } from '../types';

const SHOP: Workspace = {
  kind: 'sln',
  name: 'Contoso.Shop',
  path: '/demo/contoso-shop/Contoso.Shop.sln',
  root: '/demo/contoso-shop',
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
  solution: { configurations: [], nodes: [] },
};

export const DEMO_WORKSPACES: readonly Workspace[] = [SHOP, LIBRARY, NOTES];
