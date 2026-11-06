import { describe, expect, it } from 'vitest';
import type { OutputEntry } from '../types';
import { outputDigest, outputKind, type OutputSource } from './outputDigest';
import { outputPrompt } from './prompts';

const line = (text: string, extra: Partial<OutputEntry> = {}): OutputEntry => ({ text, ...extra });

const source = (lines: OutputEntry[], extra: Partial<OutputSource> = {}): OutputSource => ({
  label: 'Build: Shop',
  channel: 'build',
  status: 'failed',
  exitCode: 1,
  durationMs: 14_460,
  cwd: '/work/shop',
  lines,
  ...extra,
});

const vulnerability = (project: string): OutputEntry =>
  line(
    `${project} : warning NU1903: Package 'System.Security.Cryptography.Pkcs' 9.0.4 has a known high severity vulnerability`,
    {
      level: 'WARN',
      code: 'NU1903',
      project: `/work/shop/${project}/${project}.csproj`,
      message:
        "Package 'System.Security.Cryptography.Pkcs' 9.0.4 has a known high severity vulnerability",
    },
  );

describe('outputDigest', () => {
  it('keeps each error once and groups the warnings by code', () => {
    const error = line('Order.cs(12,5): error CS0103: The name x does not exist', {
      level: 'ERROR',
      code: 'CS0103',
      file: 'Data/Order.cs',
      line: 12,
      column: 5,
      message: 'The name x does not exist',
      project: '/work/shop/Data/Shop.Data.csproj',
    });
    const digest = outputDigest(
      source([
        line('Restore complete'),
        ...['Core', 'Data', 'Api', 'Web', 'Models'].map(vulnerability),
        error,
        error,
        line('Build FAILED.'),
        line('    1 Error(s)'),
      ]),
    );
    expect(digest).toMatchObject({ kind: 'build', failed: true, errors: 2, warnings: 5 });
    expect(digest.text).toContain('Status: failed (exit code 1), after 14.5 s');
    expect(digest.text).toContain(
      'Data/Order.cs(12,5): error CS0103: The name x does not exist  [Shop.Data]  (×2)',
    );
    // Five projects, one line.
    expect(digest.text.match(/NU1903/g)?.length).toBeGreaterThanOrEqual(1);
    expect(digest.text).toContain('(×5 in 5 projects (Core, Data, Api…))');
    expect(digest.text).toContain('## Last lines\n');
    expect(digest.text.trimEnd().endsWith('1 Error(s)')).toBe(true);
  });

  it('stays within the budget', () => {
    const lines = Array.from({ length: 2000 }, (_, i) =>
      line(`src/f${i}.cs(1,1): error CS1002: ; expected`, {
        level: 'ERROR',
        code: 'CS1002',
        file: `src/f${i}.cs`,
        line: 1,
        message: '; expected',
      }),
    );
    const digest = outputDigest(source(lines), 1000);
    expect(digest.text.length).toBeLessThan(1100);
    expect(digest.text).toContain('characters not sent');
  });

  it('tells the kinds of runs apart', () => {
    const restore = [
      line('error NU1101: Unable to find package Contoso.Missing.', {
        level: 'ERROR',
        code: 'NU1101',
      }),
    ];
    expect(outputKind({ channel: 'task', lines: restore })).toBe('restore');
    expect(outputKind({ channel: 'task', lines: [line('npm ERR! code ELIFECYCLE')] })).toBe('npm');
    expect(outputKind({ channel: 'task', lines: [line('Total tests: 3')] })).toBe('tests');
    expect(outputKind({ channel: 'build', lines: [line('Time Elapsed 00:00:01')] })).toBe('build');
    expect(outputKind({ channel: 'task', lines: [line('done')] })).toBe('generic');
  });

  it('lists the failing tests with their message', () => {
    const digest = outputDigest(
      source(
        [
          line('  Passed Shop.Tests.OrderTests.Empty [2 ms]'),
          line('  Failed Shop.Tests.OrderTests.Total [12 ms]'),
          line('  Error Message:'),
          line('   Assert.Equal() Failure: Expected: 30, Actual: 25'),
          line('  Stack Trace:'),
          line('     at Shop.Tests.OrderTests.Total() in /work/shop/Tests/OrderTests.cs:line 21'),
          line('  Passed Shop.Tests.OrderTests.Other [1 ms]'),
          line('Failed!  - Failed:     1, Passed:     2, Skipped:     0, Total:     3'),
        ],
        { channel: 'task', label: 'Tests: Shop.Tests' },
      ),
    );
    expect(digest.kind).toBe('tests');
    expect(digest.text).toContain('## Failing tests\n- Shop.Tests.OrderTests.Total\n');
    expect(digest.text).toContain('Expected: 30, Actual: 25');
    expect(digest.text).not.toContain('- Shop.Tests.OrderTests.Other');
  });

  it('asks for the cause of a failure, or what matters in a success', () => {
    const failed = outputPrompt(outputDigest(source([line('Build FAILED.')])), 'Windows');
    expect(failed).toMatch(/root cause/);
    expect(failed).toContain('for Windows');
    expect(failed).toMatch(/<output>\n[\s\S]*\n<\/output>$/);
    const passed = outputPrompt(
      outputDigest(source([vulnerability('Core')], { status: 'succeeded', exitCode: 0 })),
      'Linux',
    );
    expect(passed).toMatch(/warnings worth fixing/);
    expect(passed).not.toMatch(/root cause/);
  });
});
