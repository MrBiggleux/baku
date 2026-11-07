import { describe, expect, it } from 'vitest';
import {
  angularNames,
  reactNames,
  baseNameOf,
  csharpIdentifier,
  namespaceFor,
  planFiles,
  projectOf,
  usesFileScopedNamespace,
} from './fileTemplates';
import type { SolutionNode } from './types';

const fileScoped = { namespace: 'Contoso.Shop.Domain.Orders', fileScoped: true };

describe('file templates', () => {
  it('computes namespaces from the root namespace and the folders', () => {
    expect(namespaceFor('Contoso.Shop.Api', 'Controllers/V2')).toBe(
      'Contoso.Shop.Api.Controllers.V2',
    );
    expect(namespaceFor('Contoso.Shop.Api', '')).toBe('Contoso.Shop.Api');
    expect(namespaceFor('App', '2026/my-folder')).toBe('App._2026.my_folder');
    expect(csharpIdentifier('Order Line')).toBe('Order_Line');
    expect(csharpIdentifier('')).toBe('_');
  });

  it('uses file-scoped namespaces from C# 10', () => {
    expect(usesFileScopedNamespace(undefined, ['net9.0'])).toBe(true);
    expect(usesFileScopedNamespace(undefined, [])).toBe(true);
    expect(usesFileScopedNamespace('default', ['net8.0', 'net6.0'])).toBe(true);
    expect(usesFileScopedNamespace(undefined, ['net5.0'])).toBe(false);
    expect(usesFileScopedNamespace(undefined, ['net8.0', 'netstandard2.0'])).toBe(false);
    expect(usesFileScopedNamespace(undefined, ['net48'])).toBe(false);
    expect(usesFileScopedNamespace('9.0', ['net9.0'])).toBe(false);
    expect(usesFileScopedNamespace('12', ['net48'])).toBe(true);
    expect(usesFileScopedNamespace('latest', ['net48'])).toBe(true);
    expect(usesFileScopedNamespace('Preview')).toBe(true);
  });

  it('writes C# types with a file-scoped or block namespace', () => {
    expect(planFiles('class', 'Order', fileScoped)).toEqual([
      {
        path: 'Order.cs',
        text: 'namespace Contoso.Shop.Domain.Orders;\n\npublic class Order\n{\n}\n',
      },
    ]);
    expect(planFiles('interface', 'IOrderRepository.cs', fileScoped)[0].path).toBe(
      'IOrderRepository.cs',
    );
    expect(planFiles('record', 'OrderPlaced', fileScoped)[0].text).toContain(
      'public record OrderPlaced\n{\n}',
    );
    expect(planFiles('enum', 'Status', { namespace: 'A.B', fileScoped: false })[0].text).toBe(
      'namespace A.B\n{\n    public enum Status\n    {\n    }\n}\n',
    );
    expect(planFiles('struct', 'Point', { namespace: '', fileScoped: true })[0].text).toBe(
      'public struct Point\n{\n}\n',
    );
  });

  it('writes a standalone Angular component in its own folder', () => {
    expect(angularNames('OrderList')).toEqual({
      kebab: 'order-list',
      className: 'OrderListComponent',
      selector: 'app-order-list',
    });
    expect(angularNames('order list').kebab).toBe('order-list');
    const files = planFiles('angular', 'order-list.component.ts', fileScoped);
    expect(files.map((f) => f.path)).toEqual([
      'order-list/order-list.component.ts',
      'order-list/order-list.component.html',
      'order-list/order-list.component.scss',
    ]);
    expect(files[0].text).toContain("selector: 'app-order-list'");
    expect(files[0].text).toContain('standalone: true');
    expect(files[0].text).toContain('export class OrderListComponent {}');
    expect(files[0].text).toContain("templateUrl: './order-list.component.html'");
  });

  it('writes the other templates', () => {
    expect(planFiles('razor', 'Index', fileScoped)[0]).toEqual({
      path: 'Index.cshtml',
      text: '@{\n    ViewData["Title"] = "Index";\n}\n\n<h1>Index</h1>\n',
    });
    expect(planFiles('typescript', 'orders.service', fileScoped)[0]).toEqual({
      path: 'orders.service.ts',
      text: '',
    });
    expect(planFiles('json', 'appsettings.Test.json', fileScoped)[0]).toEqual({
      path: 'appsettings.Test.json',
      text: '{}\n',
    });
    expect(planFiles('markdown', 'Notes', fileScoped)[0].text).toBe('# Notes\n');
    expect(planFiles('empty', '.editorconfig', fileScoped)[0]).toEqual({
      path: '.editorconfig',
      text: '',
    });
    expect(baseNameOf('class', 'Order.CS')).toBe('Order');
  });

  it('finds the project of a folder', () => {
    const nodes: SolutionNode[] = [
      {
        type: 'folder',
        name: 'src',
        children: [
          { type: 'project', name: 'Api', path: 'src/Api/Api.csproj', kind: 'c-sharp' },
          { type: 'project', name: 'web', path: 'src/Api/web/web.esproj', kind: 'other' },
        ],
      },
    ];
    expect(projectOf(nodes, 'src/Api/Controllers')).toMatchObject({
      path: 'src/Api/Api.csproj',
      folders: 'Controllers',
    });
    expect(projectOf(nodes, 'src/Api')).toMatchObject({ folders: '' });
    expect(projectOf(nodes, 'src/Api/web/src')?.path).toBe('src/Api/web/web.esproj');
    expect(projectOf(nodes, 'src/ApiX')).toBeUndefined();
    expect(projectOf(nodes, 'docs')).toBeUndefined();
  });

  it('plans a sketch folder with its .ino and sketch.yaml', () => {
    const files = planFiles('sketch', 'Weather station.ino', fileScoped);
    expect(files.map((f) => f.path)).toEqual([
      'Weather_station/Weather_station.ino',
      'Weather_station/sketch.yaml',
    ]);
    expect(files[0].text).toContain('void setup()');
    expect(planFiles('sketch', '', fileScoped)[0].path).toBe('Sketch/Sketch.ino');
  });

  it('plans React and AngularJS files', () => {
    const csharp = { namespace: '', fileScoped: true };
    expect(reactNames('order-list')).toEqual({
      kebab: 'order-list',
      component: 'OrderList',
      camel: 'orderList',
    });
    expect(planFiles('react', 'order list', csharp).map((f) => f.path)).toEqual([
      'OrderList/OrderList.tsx',
      'OrderList/OrderList.module.css',
      'OrderList/OrderList.test.tsx',
    ]);
    expect(planFiles('react', 'OrderList', csharp)[0].text).toContain(
      "export function OrderList({ title = 'OrderList' }: OrderListProps)",
    );
    expect(planFiles('reactHook', 'useCart', csharp)[0].path).toBe('useCart.ts');
    expect(planFiles('reactContext', 'CartContext', csharp)[0].text).toContain(
      'export function CartProvider',
    );
    const angularjs = planFiles('angularjs', 'report-list', csharp);
    expect(angularjs.map((f) => f.path)).toEqual(['report-list.component.js', 'report-list.html']);
    expect(angularjs[0].text).toContain(".component('reportList', {");
  });
});
