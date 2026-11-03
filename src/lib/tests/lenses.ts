// "Run | Debug" over the tests in the editor (issue #45): where each test of a file is now. The
// discovery gave each test a line; edits since may have moved it, so the line is checked and,
// if the test is not there any more, searched nearby. Cheap (a few line reads per test) and
// called by Monaco's CodeLens controller after its own debounce, never on a keystroke. Pure,
// tested (lenses.test.ts).
import type { TestCase } from '../types';

/** How far from its discovered line a moved test is looked for. */
const WINDOW = 400;

/** Does `line` declare `test`? A method name before `(` or `<`, an F# ``name``, a JS title. */
export function declares(line: string, test: TestCase, dotnet: boolean): boolean {
  if (dotnet) {
    const index = line.indexOf(test.name);
    if (index < 0) return false;
    if (line.includes(`\`\`${test.name}\`\``)) return true;
    const before = line[index - 1];
    const after = line.slice(index + test.name.length).trimStart()[0];
    return (before === undefined || !/[\w.]/.test(before)) && (after === '(' || after === '<');
  }
  return [`'${test.name}'`, `"${test.name}"`, `\`${test.name}\``].some((quoted) =>
    line.includes(quoted),
  );
}

/**
 * Line of the lens of each test, 1-based (`lineAt(n)`: text of line n, `count` lines): its
 * declaration, or its first attribute for .NET. A test that cannot be found is left out.
 */
export function locateTests(
  tests: readonly TestCase[],
  count: number,
  lineAt: (line: number) => string,
  dotnet: boolean,
): { test: TestCase; line: number }[] {
  const found: { test: TestCase; line: number }[] = [];
  const taken = new Set<number>();
  for (const test of tests) {
    const start = Math.min(Math.max(test.line, 1), count);
    let line = 0;
    for (let distance = 0; distance <= WINDOW && !line; distance++) {
      for (const candidate of distance ? [start - distance, start + distance] : [start]) {
        if (candidate < 1 || candidate > count || taken.has(candidate)) continue;
        if (declares(lineAt(candidate), test, dotnet)) {
          line = candidate;
          break;
        }
      }
    }
    if (line) {
      taken.add(line);
      // Above the attributes of a .NET test (`[Fact]`, `[<Test>]`), as Visual Studio does.
      let anchor = line;
      while (
        dotnet &&
        anchor > 1 &&
        lineAt(anchor - 1)
          .trimStart()
          .startsWith('[')
      )
        anchor--;
      found.push({ test, line: anchor });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}
