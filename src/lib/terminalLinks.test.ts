import { describe, expect, it } from 'vitest';
import { findFileLinks } from './terminalLinks';

describe('file links of the terminal', () => {
  it('finds the locations printed by compilers, linters and stack traces', () => {
    expect(findFileLinks('src/app/app.ts:12:5 - error TS2322')).toEqual([
      { start: 0, end: 19, path: 'src/app/app.ts', line: 12, column: 5 },
    ]);
    expect(findFileLinks('/w/Api/Program.cs(12,5): error CS1002: ; expected')[0]).toEqual({
      start: 0,
      end: 23,
      path: '/w/Api/Program.cs',
      line: 12,
      column: 5,
    });
    expect(
      findFileLinks('   at Api.OrdersController.Create() in /w/Api/OrdersController.cs:line 42'),
    ).toMatchObject([{ path: '/w/Api/OrdersController.cs', line: 42 }]);
    expect(findFileLinks('C:\\w\\Api\\Program.cs(3)')).toMatchObject([
      { path: 'C:\\w\\Api\\Program.cs', line: 3 },
    ]);
    expect(findFileLinks('see Program.cs:7')).toMatchObject([{ path: 'Program.cs', line: 7 }]);
  });

  it('takes a path with a folder, not a bare name, a version nor a URL', () => {
    expect(findFileLinks('cat ./README.md')).toMatchObject([{ path: './README.md' }]);
    expect(findFileLinks('wrote package.json')).toEqual([]);
    expect(findFileLinks('node v20.11.1')).toEqual([]);
    expect(findFileLinks('open http://localhost:4200/main.js')).toEqual([]);
    expect(findFileLinks('user@example.com')).toEqual([]);
  });
});
