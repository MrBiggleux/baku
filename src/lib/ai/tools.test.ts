import { describe, expect, it } from 'vitest';
import { createRedactor, type ToolCall } from '@bestiaire/ai';
import { cleanPath, columnOf, numbered, runTool, TOOLS, type ToolEnv } from './tools';

const FILES: Record<string, string> = {
  'src/Order.cs': 'class Order\n{\n    public void Cancel() { }\n}\n',
  'appsettings.json': '{ "Password": "hunter2" }',
};

function env(overrides: Partial<ToolEnv> = {}): ToolEnv & { confirmed: string[] } {
  const confirmed: string[] = [];
  return {
    confirmed,
    readFile: async (path) => {
      if (!(path in FILES)) throw { code: 'not-found', subject: path };
      return FILES[path];
    },
    exists: async (path) => path in FILES,
    findFiles: async (query) => Object.keys(FILES).filter((p) => p.includes(query)),
    search: async (query) =>
      Object.entries(FILES).flatMap(([path, text]) =>
        text
          .split('\n')
          .flatMap((line, i) =>
            line.includes(query) ? [{ path, line: i + 1, text: line.trim() }] : [],
          ),
      ),
    locate: async (_kind, place) => [
      { path: 'src/Order.cs', line: 1, column: 7, text: `from ${place.line}:${place.column}` },
    ],
    diagnostics: async () => [
      {
        severity: 'error',
        code: 'CS0103',
        message: 'The name x does not exist',
        path: 'src/Order.cs',
        line: 3,
      },
    ],
    confirm: async (call) => {
      confirmed.push(call.name);
      return true;
    },
    build: async () => 'Build succeeded: 0 error(s).',
    tests: async (path) => `Tests of ${path ?? 'all'}: 3 passed.`,
    redact: createRedactor([]),
    ...overrides,
  };
}

const call = (name: string, args: unknown): ToolCall => ({
  id: `id-${name}`,
  name,
  arguments: args,
});

describe('AI tools', () => {
  it('declares a schema for every tool', () => {
    for (const tool of TOOLS) expect(tool.inputSchema.type, tool.name).toBe('object');
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
  });

  it('never reads nor lists a file excluded from AI (issue #72)', async () => {
    const files = { ...FILES, '.env': 'TOKEN=abc', 'src/.env.local': 'Order=1' };
    const excludedEnv = env({
      readFile: async (path) => files[path as keyof typeof files],
      findFiles: async () => Object.keys(files),
      search: async () => [
        { path: 'src/.env.local', line: 1, text: 'Order=1' },
        { path: 'src/Order.cs', line: 1, text: 'class Order' },
        { path: 'appsettings.json', line: 1, text: '"ConnectionString": "Password=x"' },
      ],
      locate: async () => [
        { path: '.env', line: 1, column: 1 },
        { path: 'src/Order.cs', line: 1, column: 7 },
      ],
      redact: (t) => t,
      excluded: (path) => /(^|\/)\.env/.test(path),
    });
    const read = await runTool(call('read_file', { path: '.env' }), excludedEnv);
    expect(read.result.isError).toBe(true);
    expect(read.result.content).toContain('excluded from AI');
    const edit = await runTool(
      call('propose_edit', { files: [{ path: './.env', content: 'x' }] }),
      excludedEnv,
    );
    expect(edit.result.isError).toBe(true);
    const found = await runTool(call('find_files', { query: '' }), excludedEnv);
    expect(found.result.content).not.toContain('.env');
    const search = await runTool(call('search', { query: 'Order' }), excludedEnv);
    expect(search.result.content).toBe(
      'src/Order.cs:1: class Order\nappsettings.json:1: "ConnectionString": "***"',
    );
    const places = await runTool(
      call('find_references', { path: 'src/Order.cs', line: 1, symbol: 'Order' }),
      excludedEnv,
    );
    expect(places.result.content).toBe('src/Order.cs:1:7');
    // Secret values of appsettings files are masked by their key, even without redaction.
    const settings = await runTool(call('read_file', { path: 'appsettings.json' }), excludedEnv);
    expect(settings.result.content).toBe('1│{ "Password": "***" }');
  });

  it('reads numbered lines, redacted, and says when more follow', async () => {
    const out = await runTool(
      call('read_file', { path: './src/Order.cs', startLine: 2, endLine: 3 }),
      env(),
    );
    expect(out.result.content).toBe(
      '2│{\n3│    public void Cancel() { }\n[… 2 more lines: read them with startLine 4]',
    );
    expect(out.summary).toEqual({ kind: 'lines', count: 2, path: 'src/Order.cs' });
    const secret = await runTool(call('read_file', { path: 'appsettings.json' }), env());
    expect(secret.result.content).not.toContain('hunter2');
    const missing = await runTool(call('read_file', { path: 'nope.cs' }), env());
    expect(missing.result).toMatchObject({ isError: true, content: 'not-found: nope.cs' });
    expect(numbered('a\nb', 1).text).toBe('1│a\n2│b');
  });

  it('searches, finds files and lists diagnostics', async () => {
    expect((await runTool(call('search', { query: 'Cancel' }), env())).result.content).toBe(
      'src/Order.cs:3: public void Cancel() { }',
    );
    expect((await runTool(call('find_files', { query: 'Order' }), env())).summary).toEqual({
      kind: 'files',
      count: 1,
    });
    expect((await runTool(call('list_diagnostics', {}), env())).result.content).toBe(
      'error CS0103 src/Order.cs:3: The name x does not exist',
    );
    expect((await runTool(call('search', {}), env())).result.isError).toBe(true);
  });

  it('finds definitions at the symbol of the line, or says there is no server', async () => {
    const out = await runTool(
      call('go_to_definition', { path: 'src/Order.cs', line: 3, symbol: 'Cancel' }),
      env(),
    );
    expect(out.result.content).toBe('src/Order.cs:1:7: from 3:17');
    const none = await runTool(
      call('find_references', { path: 'src/Order.cs', line: 3, symbol: 'Cancel' }),
      env({ locate: async () => null }),
    );
    expect(none.result).toMatchObject({ isError: true });
    expect(columnOf('    var total = order.Total;', 'Total')).toBe(23);
    expect(columnOf('  x', '')).toBe(3);
  });

  it('asks before building or running tests, and reports a refusal', async () => {
    const allowed = env();
    const built = await runTool(call('run_build', {}), allowed);
    expect(allowed.confirmed).toEqual(['run_build']);
    expect(built.result.content).toBe('Build succeeded: 0 error(s).');
    const refused = await runTool(
      call('run_tests', { path: 'tests/A.cs' }),
      env({ confirm: async () => false }),
    );
    expect(refused).toMatchObject({ summary: { kind: 'declined' }, result: { isError: true } });
    expect((await runTool(call('run_tests', { path: 'tests/A.cs' }), env())).result.content).toBe(
      'Tests of tests/A.cs: 3 passed.',
    );
  });

  it('turns propose_edit into a proposal and writes nothing', async () => {
    const out = await runTool(
      call('propose_edit', {
        explanation: 'Guard',
        files: [
          {
            path: 'src/Order.cs',
            edits: [{ oldText: 'Cancel() { }', newText: 'Cancel() { Guard(); }' }],
          },
          { path: 'src/New.cs', content: 'class New { }\n' },
        ],
      }),
      env(),
    );
    expect(out.result.isError).toBeFalsy();
    expect(out.proposal?.files.map((f) => [f.path, f.created, f.hunks.length])).toEqual([
      ['src/Order.cs', false, 1],
      ['src/New.cs', true, 1],
    ]);
    expect(FILES['src/Order.cs']).toContain('Cancel() { }');
    const wrong = await runTool(
      call('propose_edit', {
        explanation: '',
        files: [{ path: 'src/Order.cs', edits: [{ oldText: 'nope', newText: '' }] }],
      }),
      env(),
    );
    expect(wrong.result).toMatchObject({ isError: true });
    expect(wrong.result.content).toContain('is not in the file');
    const nothing = await runTool(
      call('propose_edit', {
        explanation: '',
        files: [{ path: 'src/Order.cs', content: FILES['src/Order.cs'] }],
      }),
      env(),
    );
    expect(nothing.result.content).toBe('These edits change nothing.');
  });

  it('cleans the paths a model writes, and reads string arguments', async () => {
    expect(cleanPath(' .\\src\\A.cs ')).toBe('src/A.cs');
    expect(cleanPath('/src/A.cs')).toBe('src/A.cs');
    const out = await runTool(
      call('read_file', JSON.stringify({ path: 'src/Order.cs', endLine: 1 })),
      env(),
    );
    expect(out.result.content).toContain('1│class Order');
    expect((await runTool(call('unknown_tool', {}), env())).result.isError).toBe(true);
  });
});
