import { describe, expect, it } from 'vitest';
import {
  angularComponents,
  angularHarness,
  angularJsComponents,
  angularJsHarness,
  BLAZOR_HARNESS,
  blazorComponents,
  blazorHarness,
  frameworkOf,
  importPath,
  reactComponents,
  reactHarness,
  relativeTo,
  viteUrl,
} from './harness';

const ORDER_LIST = `import styles from './OrderList.module.css';

export interface OrderListProps {
  title: string;
  orders: Order[];
  compact?: boolean;
  onOpen?: (order: Order) => void;
}

export function OrderList({ title, orders, onOpen }: OrderListProps) {
  return <ul>{orders.map((o) => <li key={o.id}>{o.name}</li>)}</ul>;
}

export const Badge = ({ label }: { label: string }) => <span>{label}</span>;

function helper() {}
`;

describe('component preview', () => {
  it('tells the framework of a file', () => {
    expect(frameworkOf('src/OrderList.tsx', '')).toBe('react');
    expect(frameworkOf('src/app/a.component.ts', '@Component({})')).toBe('angular');
    expect(frameworkOf('Scripts/app/x.component.js', "app.component('x', {")).toBe('angularjs');
    expect(frameworkOf('src/util.ts', '')).toBe(null);
  });

  it('finds the React components and their props', () => {
    expect(reactComponents(ORDER_LIST)).toEqual([
      {
        name: 'OrderList',
        exportName: 'OrderList',
        props: { title: 'Title', orders: [], onOpen: 'action' },
      },
      { name: 'Badge', exportName: 'Badge', props: { label: 'Label' } },
    ]);
    expect(reactComponents('function App() { return null; }\nexport default App;')).toEqual([
      { name: 'App', exportName: 'default', props: {} },
    ]);
  });

  it('finds the Angular inputs and the AngularJS bindings', () => {
    const angular =
      angularComponents(`@Component({ selector: 'app-x', standalone: true, template: '' })
export class OrderListComponent {
  @Input() title!: string;
  orders = input<Order[]>([]);
  open = output<Order>();
}
`);
    expect(angular).toEqual([
      {
        name: 'OrderListComponent',
        exportName: 'OrderListComponent',
        props: { title: 'Title', orders: [] },
      },
    ]);
    const [component] = angularJsComponents(
      "angular.module('intranet').component('reportList', {\n  templateUrl: 'x.html',\n  bindings: { reports: '<', heading: '@', onOpen: '&' }\n});",
    );
    expect(component).toMatchObject({
      name: 'reportList',
      module: 'intranet',
      props: { reports: [], heading: 'heading', onOpen: 'action' },
    });
  });

  it('writes the pages', () => {
    expect(importPath('node_modules/.baku-preview/react', 'src/OrderList.tsx')).toBe(
      '../../../src/OrderList.tsx',
    );
    const react = reactHarness({
      file: 'src/OrderList.tsx',
      exportName: 'OrderList',
      styles: ['src/index.css'],
    });
    expect(react.map((f) => f.path)).toEqual([
      'node_modules/.baku-preview/react/index.html',
      'node_modules/.baku-preview/react/main.js',
    ]);
    expect(react[1].text).toContain("import * as module from '../../../src/OrderList.tsx';");
    expect(react[1].text).toContain("import '../../../src/index.css';");
    const angular = angularHarness({
      file: 'src/app/orders/order-list.component.ts',
      exportName: 'OrderListComponent',
      styles: [],
      tsconfig: '/w/tsconfig.json',
    });
    expect(angular[1].text).toContain(
      "import { OrderListComponent } from '../../../src/app/orders/order-list.component';",
    );
    const [component] = angularJsComponents(
      "angular.module('intranet').component('reportList', { bindings: { reports: '<', onOpen: '&' } });",
    );
    const page = angularJsHarness({
      component,
      angular: 'src/Web/Scripts/angular.js',
      scripts: ['src/Web/Scripts/app/app.module.js'],
      base: 'src/Web',
    })[0].text;
    expect(page).toContain('<base href="/src/Web/" />');
    expect(page).toContain('<body ng-app="intranet">');
    expect(page).toContain(
      '<report-list reports="props.reports" on-open="action(\'onOpen\', $locals)"></report-list>',
    );
    expect(viteUrl('  ➜  Local:   http://localhost:5174/')).toBe('http://localhost:5174/');
  });
});

describe('Blazor', () => {
  const card = `<div>@Title</div>
@code {
    [Parameter, EditorRequired] public string Title { get; set; } = "";
    [Parameter]
    public decimal Price { get; set; }
    [Parameter] public bool InStock { get; set; }
    [Parameter] public EventCallback<string> OnBuy { get; set; }
    [Parameter] public RenderFragment? ChildContent { get; set; }
    [Parameter] public List<string> Tags { get; set; } = [];
    [CascadingParameter] public string? Theme { get; set; }
    private int count;
}`;

  it('reads a .razor component and its parameters, cascading ones left out', () => {
    expect(frameworkOf('src/Ui/Cards/ProductCard.razor', card)).toBe('blazor');
    expect(frameworkOf('src/Ui/_Imports.razor', '@using X')).toBeNull();
    const [component] = blazorComponents(card, 'src/Ui/Cards/ProductCard.razor');
    expect(component.name).toBe('ProductCard');
    expect(component.exportName).toBe('');
    expect(component.props).toEqual({
      Title: 'Title',
      Price: 0,
      InStock: false,
      OnBuy: 'action',
      ChildContent: 'Content',
      Tags: [],
    });
    expect(blazorComponents('@namespace Shop.Ui.Cards\n<p />', 'A.razor')[0].exportName).toBe(
      'Shop.Ui.Cards',
    );
  });

  it('writes a host project referencing the component’s project', () => {
    const files = blazorHarness({
      project: 'src/Shop.Ui/Shop.Ui.csproj',
      assemblyName: 'Shop.Ui',
      typeName: 'Shop.Ui.Cards.ProductCard',
      targetFramework: 'net10.0',
    });
    const text = (name: string) => files.find((f) => f.path.endsWith(name))!.text;
    expect(files.every((f) => f.path.startsWith(`${BLAZOR_HARNESS}/`))).toBe(true);
    expect(text('BakuPreview.csproj')).toContain(
      '<ProjectReference Include="../../../src/Shop.Ui/Shop.Ui.csproj" />',
    );
    expect(text('BakuPreview.csproj')).toContain('<TargetFramework>net10.0</TargetFramework>');
    // .NET 9 and later serve blazor.web.js as a static asset; shown in Baku's frame.
    expect(text('Program.cs')).toContain('app.MapStaticAssets();');
    expect(text('Program.cs')).toContain('SuppressXFrameOptionsHeader = true');
    expect(text('Program.cs')).toContain('DisableWebSocketCompression = true');
    expect(text('PreviewHost.razor')).toContain('@page "/"');
    expect(text('Target.cs')).toContain('"Shop.Ui.Cards.ProductCard"');
    const net8 = blazorHarness({
      project: 'A.csproj',
      assemblyName: 'A',
      typeName: 'A.B',
      targetFramework: 'net8.0',
    });
    expect(net8.find((f) => f.path.endsWith('Program.cs'))!.text).toContain(
      'app.UseStaticFiles();',
    );
    expect(relativeTo('.baku/preview/blazor', 'A.csproj')).toBe('../../../A.csproj');
  });

  it('reads the address of ASP.NET Core as of Vite', () => {
    expect(viteUrl('      Now listening on: http://localhost:5199')).toBe('http://localhost:5199/');
    expect(viteUrl('  ➜  Local:   http://localhost:5173/')).toBe('http://localhost:5173/');
  });
});
