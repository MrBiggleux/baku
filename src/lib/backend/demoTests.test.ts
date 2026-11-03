import { describe, expect, it } from 'vitest';
import { demoTests } from './demoTests';

const SHOP = '/demo/contoso-shop';
const TESTS_PROJECT = 'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj';

describe('demo tests', () => {
  it('finds the xUnit and Vitest tests of Contoso.Shop at their lines', async () => {
    const projects = await demoTests.discover(SHOP, {
      dotnet: [{ path: TESTS_PROJECT, packages: [] }],
      js: true,
    });
    expect(projects.map((p) => [p.name, p.framework])).toEqual([
      ['Contoso.Shop.Tests', 'xunit'],
      ['shop-web', 'vitest'],
    ]);
    const [xunit, vitest] = projects;
    expect(xunit.tests.map((t) => [t.id, t.line, !!t.skip])).toEqual([
      ['Contoso.Shop.Tests.OrderTests.Total_sums_the_lines', 9, false],
      ['Contoso.Shop.Tests.OrderTests.AddLine_refuses_a_quantity_below_one', 21, false],
      ['Contoso.Shop.Tests.OrderTests.An_empty_order_cannot_be_placed', 28, false],
      ['Contoso.Shop.Tests.Products.ProductTests.Price_cannot_be_negative', 9, false],
      ['Contoso.Shop.Tests.Products.ProductTests.Rename_keeps_the_sku', 13, false],
      ['Contoso.Shop.Tests.Products.ProductTests.Imports_the_catalogue', 21, true],
    ]);
    expect(vitest.tests.map((t) => t.suite.concat(t.name).join(' > '))).toEqual([
      'src/app/orders/orders.service.spec.ts > OrdersService > lists the placed orders',
      'src/app/orders/orders.service.spec.ts > OrdersService > sends the page size',
      'src/app/orders/orders.service.spec.ts > OrdersService > cancel > posts to the order',
      'src/app/orders/orders.service.spec.ts > OrdersService > cancel > retries when offline',
    ]);
    expect(vitest.tests.filter((t) => t.skip).map((t) => t.name)).toEqual(['retries when offline']);
    // Without the project in the request (not a solution project), no .NET tests.
    expect(await demoTests.discover(SHOP, { dotnet: [], js: false })).toEqual([]);
  });

  it('a run prints like dotnet test and reports a failure with its stack', async () => {
    const [project] = await demoTests.discover(SHOP, {
      dotnet: [{ path: TESTS_PROJECT, packages: [] }],
      js: false,
    });
    const command = await demoTests.command(SHOP, {
      project: { ...project, tests: [] },
      tests: [],
      noBuild: true,
      debug: false,
    });
    expect(command.spec.program).toBe('dotnet');
    expect(command.spec.cwd).toBe(`${SHOP}/tests/Contoso.Shop.Tests`);
    const report = await demoTests.results(command.resultsDir);
    expect(report.found).toBe(true);
    const failed = report.results.filter((r) => r.outcome === 'failed');
    expect(failed.map((r) => r.id)).toEqual(['Contoso.Shop.Tests.OrderTests.Total_sums_the_lines']);
    expect(failed[0].stack).toContain('OrderTests.cs:line 15');
    expect(report.results.filter((r) => r.outcome === 'skipped')).toHaveLength(1);
    // The theory has two cases.
    expect(
      report.results.filter((r) => r.id.endsWith('AddLine_refuses_a_quantity_below_one')),
    ).toHaveLength(2);
  });

  it('a debug run of the Vitest specs is launched as the engine builds it', async () => {
    const projects = await demoTests.discover(SHOP, { dotnet: [], js: true });
    const web = projects.find((p) => p.framework === 'vitest')!;
    const command = await demoTests.command(SHOP, {
      project: { ...web, tests: [] },
      tests: [],
      noBuild: false,
      debug: true,
    });
    expect(command.spec.program).toBe(`${SHOP}/src/shop-web/node_modules/.bin/vitest`);
    expect(command.spec.args.slice(0, 1)).toEqual(['run']);
    expect(command.spec.args).toContain('--no-file-parallelism');
    expect(command.spec.env?.VSTEST_HOST_DEBUG).toBeUndefined();
    const report = await demoTests.results(command.resultsDir);
    expect(report.results.map((r) => r.outcome)).toEqual(['passed', 'passed', 'passed', 'skipped']);
  });
});
