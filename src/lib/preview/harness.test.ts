import { describe, expect, it } from 'vitest';
import {
  angularComponents,
  angularHarness,
  angularJsComponents,
  angularJsHarness,
  frameworkOf,
  importPath,
  reactComponents,
  reactHarness,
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
