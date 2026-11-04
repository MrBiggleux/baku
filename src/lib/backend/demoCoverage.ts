/*
 * Demo engine: code coverage (issue #77). A run with coverage of Contoso.Shop.Tests covers the
 * domain (Order.cs by hand: a partly covered condition, a throw never reached, `Cancel` never
 * called) and a little of the API; shop-web's Vitest run covers its orders service. Lines and
 * hits follow the demo files (a light reading of their statements), the same at each run. The
 * branch has changed a few lines of Order.cs and OrderService.cs (diff coverage). Nothing is
 * ever run.
 */
import type { CoverageReport, FileCoverage, LineCoverage } from '@bestiaire/coverage';
import type { BranchChanges } from '../types';
import { demoContent } from './demoFs';

const SHOP = '/demo/contoso-shop';

/** Order.cs, as coverlet reports it: line → [hits, branches, covered branches]. */
const ORDER_CS: Record<number, [number, number?, number?]> = {
  17: [6],
  18: [6],
  19: [6],
  20: [6],
  21: [6],
  28: [2],
  29: [3],
  31: [6],
  34: [7],
  35: [7],
  36: [5, 2, 1],
  37: [0],
  39: [5],
  40: [5, 2, 2],
  41: [1],
  43: [4],
  44: [5],
  46: [2, 2, 1],
  48: [0],
  51: [0],
  52: [0],
  53: [0],
  54: [0],
};

/** Covered files of each test project: path in the workspace, package, share never run. */
const COVERED: Record<string, { path: string; package?: string; missed: number }[]> = {
  'dotnet:tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj': [
    {
      path: 'src/Contoso.Shop.Domain/Orders/OrderLine.cs',
      package: 'Contoso.Shop.Domain',
      missed: 0,
    },
    {
      path: 'src/Contoso.Shop.Domain/Orders/OrderService.cs',
      package: 'Contoso.Shop.Domain',
      missed: 0.35,
    },
    {
      path: 'src/Contoso.Shop.Domain/Products/Product.cs',
      package: 'Contoso.Shop.Domain',
      missed: 0.2,
    },
    {
      path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      package: 'Contoso.Shop.Api',
      missed: 0.8,
    },
    {
      path: 'src/Contoso.Shop.Api/Controllers/ProductsController.cs',
      package: 'Contoso.Shop.Api',
      missed: 1,
    },
  ],
  'vitest:src/shop-web/package.json': [
    { path: 'src/shop-web/src/app/orders/orders.service.ts', missed: 0.15 },
    { path: 'src/shop-web/src/app/orders/orders.component.ts', missed: 0.6 },
  ],
};

/** A line the demo counts as a statement (not a declaration, comment, brace or blank). */
function isStatement(text: string): boolean {
  const line = text.trim();
  if (!line || line === '{' || line === '}' || line === '};' || line === '});') return false;
  if (
    /^(\/\/|\/\*|\*|#|\[|@|using |namespace |import |export \{|public (sealed |static |abstract )?(class|interface|record|enum) )/.test(
      line,
    )
  )
    return false;
  // Signatures without a body on the line (`public void Cancel(string reason)`).
  if (/^(public|private|protected|internal|export)\b.*\)\s*$/.test(line)) return false;
  return /[;{=]|=>|\breturn\b|\bif\b/.test(line);
}

/** A stable number in [0, 1) for a text. */
function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

function linesOf(path: string, text: string, missed: number): LineCoverage[] {
  return text.split('\n').flatMap((content, index): LineCoverage[] => {
    if (!isStatement(content)) return [];
    const line = index + 1;
    const hits = hash(`${path}:${line}`) < missed ? 0 : 1 + Math.floor(hash(`${line}:${path}`) * 9);
    const conditional = /\bif\b|\?|&&|\|\|/.test(content);
    if (!conditional) return [{ line, hits }];
    const covered = hits === 0 ? 0 : hash(`b${path}${line}`) < 0.4 ? 1 : 2;
    return [{ line, hits, branches: 2, coveredBranches: covered }];
  });
}

/** Coverage of a run of a demo test project (`null`: the project has none). */
export async function demoCoverage(projectId: string): Promise<CoverageReport | null> {
  const covered = COVERED[projectId];
  if (!covered) return null;
  const files: FileCoverage[] = [];
  if (projectId.startsWith('dotnet:'))
    files.push({
      path: `${SHOP}/src/Contoso.Shop.Domain/Orders/Order.cs`,
      package: 'Contoso.Shop.Domain',
      lines: Object.entries(ORDER_CS).map(([line, [hits, branches, coveredBranches]]) => ({
        line: Number(line),
        hits,
        ...(branches ? { branches, coveredBranches } : {}),
      })),
    });
  for (const file of covered) {
    const text = await demoContent(SHOP, file.path);
    if (text === undefined) continue;
    files.push({
      path: `${SHOP}/${file.path}`,
      ...(file.package ? { package: file.package } : {}),
      lines: linesOf(file.path, text, file.missed),
    });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files };
}

/** Lines changed on the demo branch (`feature/order-cancellation` against `origin/main`). */
export function demoBranchChanges(root: string): BranchChanges | null {
  if (root !== SHOP) return null;
  return {
    base: 'origin/main',
    files: [
      {
        path: 'src/Contoso.Shop.Domain/Orders/Order.cs',
        lines: [36, 37, 46, 47, 48, 50, 51, 52, 53, 54],
      },
      { path: 'src/Contoso.Shop.Domain/Orders/OrderService.cs', lines: [19, 20, 21, 22, 23] },
      { path: 'README.md', lines: [3, 4] },
    ],
  };
}
