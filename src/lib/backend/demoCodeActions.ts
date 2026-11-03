/*
 * Demo engine: code actions and formatting of the simulated language servers (issue #50), in
 * the shapes of the real ones (lib/fixtures/): Roslyn's actions come without their edit (`data`,
 * resolved by `codeAction/resolve`), nested ones under `roslyn.client.nestedCodeAction`;
 * typescript-language-server's refactorings are commands (`_typescript.applyRefactoring`)
 * whose edit comes back with the answer of `workspace/executeCommand`, as the engine gives it
 * (`edits`, then `rename`). Loaded by demoLsp.ts on the first such request. Only depends on
 * types and on the demo engine.
 */
import { offsetAt, positionAt } from './demoLsp';

interface Position {
  line: number;
  character: number;
}
interface Range {
  start: Position;
  end: Position;
}
interface Diagnostic {
  range: Range;
  code?: string | number;
  message: string;
}
interface TextEdit {
  range: Range;
  newText: string;
}

/** What a request is about: its document and the other sources of its server. */
export interface DemoActionContext {
  root: string;
  path: string;
  text: string;
  typescript: boolean;
  /** Source files of the server's root, with their current text. */
  sources(): Promise<{ path: string; text: string }[]>;
}

const rangeAt = (text: string, start: number, end: number): Range => ({
  start: positionAt(text, start),
  end: positionAt(text, end),
});
const edit = (text: string, start: number, end: number, newText: string): TextEdit => ({
  range: rangeAt(text, start, end),
  newText,
});
const uriOf = (root: string, path: string) => `file://${root}/${path}`;
const change = (root: string, path: string, edits: TextEdit[]) => ({
  textDocument: { uri: uriOf(root, path), path, version: null },
  edits,
});

/** What a demo action does once resolved (kept in its `data`, as Roslyn keeps its own). */
type Plan =
  | { do: 'retype'; line: number; name: string }
  | { do: 'pragma'; line: number; code: string }
  | { do: 'using'; namespace: string }
  | { do: 'qualify'; at: number; name: string; namespace: string }
  | { do: 'local'; start: number; end: number; all: boolean }
  | { do: 'extract'; start: number; end: number }
  | { do: 'parameter'; start: number; end: number };

/** A Roslyn-shaped action: `data` only (its edit is computed by `codeAction/resolve`). */
function roslynAction(
  title: string,
  kind: string,
  path: string[],
  plan: Plan,
  diagnostics: Diagnostic[] = [],
) {
  return {
    title,
    kind,
    diagnostics,
    data: { UniqueIdentifier: title, CustomTags: [], CodeActionPath: [...path, title], Demo: plan },
  };
}

/** A nested Roslyn action: its variants under `roslyn.client.nestedCodeAction`. */
function nested(title: string, kind: string, children: ReturnType<typeof roslynAction>[]) {
  const data = { UniqueIdentifier: title, CustomTags: [], CodeActionPath: [title] };
  return {
    title,
    kind,
    command: {
      title,
      command: 'roslyn.client.nestedCodeAction',
      arguments: [{ ...data, NestedCodeActions: children }],
    },
    data: { ...data, NestedCodeActions: children },
  };
}

const lineStart = (text: string, offset: number) => text.lastIndexOf('\n', offset - 1) + 1;
const indentAt = (text: string, offset: number) =>
  /^[ \t]*/.exec(text.slice(lineStart(text, offset)))![0];

/** Index of the bracket closing the one at `open` (`(` or `{`), or -1. */
function closing(text: string, open: number) {
  const pair: Record<string, string> = { '(': ')', '{': '}' };
  const close = pair[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === text[open]) depth++;
    else if (text[i] === close && --depth === 0) return i;
  }
  return -1;
}

/** The method declared around an offset: name, parameter list, end of its body. */
function memberAt(text: string, offset: number) {
  const header =
    /^([ \t]*)(?:(?:public|private|protected|internal|static|async|override|virtual|sealed)\s+)+[\w<>[\],.? ]+?\s(\w+)\s*\(/gm;
  let found: RegExpExecArray | null = null;
  for (const match of text.matchAll(header)) {
    if (match.index > offset) break;
    found = match;
  }
  if (!found) return null;
  const open = found.index + found[0].length - 1;
  const close = closing(text, open);
  if (close < 0) return null;
  const after = text.slice(close + 1).match(/^\s*(=>|\{)/);
  let end: number;
  if (after?.[1] === '{') end = closing(text, close + 1 + after[0].length - 1) + 1;
  else end = text.indexOf(';', close) + 1;
  if (end <= 0 || end < offset) return null;
  const owner = [
    ...text.slice(0, found.index).matchAll(/\b(?:class|record|struct)\s+(\w+)/g),
  ].pop();
  return {
    name: found[2],
    indent: found[1],
    open,
    close,
    end,
    isStatic: /\bstatic\b/.test(found[0]),
    owner: owner?.[1] ?? '',
  };
}

/** Type and name of a parameter or variable for an expression (`Guid.NewGuid()` → `newGuid`). */
function nameOf(expression: string): { type: string; name: string } {
  const types: Record<string, string> = {
    'Guid.NewGuid()': 'Guid',
    'DateTimeOffset.UtcNow': 'DateTimeOffset',
    'DateTime.UtcNow': 'DateTime',
  };
  const word = /(\w+)\W*$/.exec(expression)?.[1] ?? 'value';
  const name = /^\d/.test(word) || word === expression ? 'value' : word;
  return {
    type:
      types[expression] ??
      (/^".*"$/.test(expression) ? 'string' : /^\d+$/.test(expression) ? 'int' : 'object'),
    name: name[0].toLowerCase() + name.slice(1),
  };
}

// --- C# (Roslyn shapes) ----------------------------------------------------------------------

function csharpActions(
  ctx: DemoActionContext,
  range: Range,
  diagnostics: Diagnostic[],
  only?: string[],
) {
  const { text } = ctx;
  const out: unknown[] = [];
  const wants = (kind: string) => !only?.length || only.some((o) => kind.startsWith(o));
  for (const d of diagnostics) {
    const start = offsetAt(text, d.range.start);
    if (d.code === 'CS0029' && wants('quickfix')) {
      const line = text.slice(lineStart(text, start), start);
      const name = /\bint\s+(\w+)\s*=\s*$/.exec(line)?.[1];
      if (name)
        out.push(
          roslynAction(
            `Change type of '${name}' to 'string'`,
            'quickfix',
            [],
            {
              do: 'retype',
              line: d.range.start.line,
              name,
            },
            [d],
          ),
        );
    }
    if (d.code === 'CS0246' && wants('quickfix')) {
      const name = /'(\w+)'/.exec(d.message)?.[1] ?? '';
      out.push(
        roslynAction(
          `using System.Text;`,
          'quickfix',
          [],
          { do: 'using', namespace: 'System.Text' },
          [d],
        ),
        roslynAction(
          `System.Text.${name}`,
          'quickfix',
          [],
          {
            do: 'qualify',
            at: start,
            name,
            namespace: 'System.Text',
          },
          [d],
        ),
      );
    }
    if (d.code === 'CA1848' && wants('quickfix')) {
      const parent = 'Suppress or configure issues';
      out.push(
        nested(parent, 'quickfix', [
          roslynAction('in Source', 'quickfix', [parent, `Suppress ${d.code}`], {
            do: 'pragma',
            line: d.range.start.line,
            code: String(d.code),
          }),
        ]),
      );
    }
  }
  const start = offsetAt(text, range.start);
  const end = offsetAt(text, range.end);
  const selection = text.slice(start, end);
  if (selection.trim() && !selection.includes('\n') && wants('refactor')) {
    const expression = selection.trim();
    const local = 'Introduce local';
    out.push(
      nested(local, 'refactor', [
        roslynAction(`Introduce local for '${expression}'`, 'refactor', [local], {
          do: 'local',
          start,
          end,
          all: false,
        }),
        roslynAction(
          `Introduce local for all occurrences of '${expression}'`,
          'refactor',
          [local],
          {
            do: 'local',
            start,
            end,
            all: true,
          },
        ),
      ]),
      roslynAction('Extract method', 'refactor.extract', [], { do: 'extract', start, end }),
    );
    const member = memberAt(text, start);
    if (member) {
      const parent = `Introduce parameter for '${expression}'`;
      out.push(
        nested(parent, 'refactor', [
          roslynAction('and update call sites directly', 'refactor', [parent], {
            do: 'parameter',
            start,
            end,
          }),
        ]),
      );
    }
  }
  return out;
}

/** Edits of a resolved C# action, by file. */
async function csharpResolve(ctx: DemoActionContext, plan: Plan) {
  const { text, path, root } = ctx;
  const lineAt = (line: number) => offsetAt(text, { line, character: 0 });
  switch (plan.do) {
    case 'retype': {
      const at = lineAt(plan.line);
      const declaration = text.slice(at).search(new RegExp(`\\bint\\s+${plan.name}\\b`));
      if (declaration < 0) return null;
      return [change(root, path, [edit(text, at + declaration, at + declaration + 3, 'string')])];
    }
    case 'pragma': {
      const at = lineAt(plan.line);
      const next = lineAt(plan.line + 1);
      return [
        change(root, path, [
          edit(text, at, at, `#pragma warning disable ${plan.code}\n`),
          edit(text, next, next, `#pragma warning restore ${plan.code}\n`),
        ]),
      ];
    }
    case 'using': {
      const usings = [...text.matchAll(/^using ([\w.]+);\n/gm)];
      const after = usings.find((u) => u[1].localeCompare(plan.namespace) > 0);
      const at = after
        ? after.index
        : usings.length
          ? usings.at(-1)!.index + usings.at(-1)![0].length
          : 0;
      return [change(root, path, [edit(text, at, at, `using ${plan.namespace};\n`)])];
    }
    case 'qualify':
      return [change(root, path, [edit(text, plan.at, plan.at, `${plan.namespace}.`)])];
    case 'local': {
      const expression = text.slice(plan.start, plan.end).trim();
      const { name } = nameOf(expression);
      const at = lineStart(text, plan.start);
      const edits = [
        edit(text, at, at, `${indentAt(text, plan.start)}var ${name} = ${expression};\n`),
      ];
      if (plan.all) {
        const member = memberAt(text, plan.start);
        const from = member ? member.close : 0;
        const to = member ? member.end : text.length;
        let i = text.indexOf(expression, from);
        while (i >= 0 && i < to) {
          edits.push(edit(text, i, i + expression.length, name));
          i = text.indexOf(expression, i + expression.length);
        }
      } else edits.push(edit(text, plan.start, plan.end, name));
      return [change(root, path, edits)];
    }
    case 'extract': {
      const expression = text.slice(plan.start, plan.end).trim();
      const member = memberAt(text, plan.start);
      const { type } = nameOf(expression);
      const at = member ? member.end : plan.end;
      const indent = member ? member.indent : indentAt(text, plan.start);
      const method = `\n\n${indent}private static ${type} NewMethod() => ${expression};`;
      return [
        change(root, path, [
          edit(text, plan.start, plan.end, 'NewMethod()'),
          edit(text, at, at, method),
        ]),
      ];
    }
    case 'parameter': {
      const member = memberAt(text, plan.start);
      if (!member) return null;
      const expression = text.slice(plan.start, plan.end).trim();
      const { type, name } = nameOf(expression);
      const empty = !text.slice(member.open + 1, member.close).trim();
      const own: TextEdit[] = [
        edit(text, member.close, member.close, `${empty ? '' : ', '}${type} ${name}`),
        edit(text, plan.start, plan.end, name),
      ];
      // Call sites: `Owner.Name(…)` for a static method, `.Name(…)` otherwise.
      const call = new RegExp(
        `${member.isStatic ? `\\b${member.owner}` : ''}\\.${member.name}\\s*\\(`,
        'g',
      );
      const changes = [];
      for (const source of await ctx.sources()) {
        const body = source.path === path ? text : source.text;
        const edits: TextEdit[] = source.path === path ? [...own] : [];
        for (const m of body.matchAll(call)) {
          const open = m.index + m[0].length - 1;
          const close = closing(body, open);
          if (close < 0) continue;
          const args = !body.slice(open + 1, close).trim();
          edits.push(edit(body, close, close, `${args ? '' : ', '}${expression}`));
        }
        if (edits.length) changes.push(change(root, source.path, edits));
      }
      return changes;
    }
  }
}

// --- TypeScript (typescript-language-server shapes) -----------------------------------------

function typescriptActions(ctx: DemoActionContext, range: Range, only?: string[]) {
  const { text, root, path } = ctx;
  const out: unknown[] = [];
  if (only?.some((o) => 'source.organizeImports.ts'.startsWith(o))) {
    const edits = organizeImports(text);
    if (edits.length)
      out.push({
        title: 'Organize Imports',
        kind: 'source.organizeImports.ts',
        edit: { documentChanges: [change(root, path, edits)] },
      });
  }
  const start = offsetAt(text, range.start);
  const end = offsetAt(text, range.end);
  const selection = text.slice(start, end);
  if (
    (!only?.length || only.some((o) => o.startsWith('refactor'))) &&
    selection.trim() &&
    !selection.includes('\n')
  )
    out.push({
      title: 'Extract to constant in enclosing scope',
      kind: 'refactor.extract.constant',
      command: {
        title: 'Extract to constant in enclosing scope',
        command: '_typescript.applyRefactoring',
        arguments: [
          {
            file: `${root}/${path}`,
            startLine: range.start.line + 1,
            startOffset: range.start.character + 1,
            endLine: range.end.line + 1,
            endOffset: range.end.character + 1,
            refactor: 'Extract Symbol',
            action: 'constant_scope_0',
          },
        ],
      },
    });
  return out;
}

/** Named imports sorted, then the import lines (a run at the top of the file). */
function organizeImports(text: string): TextEdit[] {
  const run = /^(?:import [^\n]*\n)+/m.exec(text);
  if (!run) return [];
  const lines = run[0]
    .trimEnd()
    .split('\n')
    .map((line) =>
      line.replace(/\{([^}]*)\}/, (_, names: string) => {
        const sorted = names
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b));
        return `{ ${sorted.join(', ')} }`;
      }),
    );
  const from = (line: string) => /from\s+['"]([^'"]+)['"]/.exec(line)?.[1] ?? line;
  lines.sort((a, b) => from(a).localeCompare(from(b)));
  const organized = `${lines.join('\n')}\n`;
  return organized === run[0] ? [] : [edit(text, run.index, run.index + run[0].length, organized)];
}

/** `_typescript.applyRefactoring`: the constant extracted, then the rename of its name. */
function extractConstant(
  ctx: DemoActionContext,
  args: { startLine: number; startOffset: number; endLine: number; endOffset: number },
) {
  const { text, root, path } = ctx;
  const range: Range = {
    start: { line: args.startLine - 1, character: args.startOffset - 1 },
    end: { line: args.endLine - 1, character: args.endOffset - 1 },
  };
  const start = offsetAt(text, range.start);
  const end = offsetAt(text, range.end);
  const at = lineStart(text, start);
  return {
    result: null,
    edits: [
      {
        documentChanges: [
          change(root, path, [
            edit(
              text,
              at,
              at,
              `${indentAt(text, start)}const newLocal = ${text.slice(start, end).trim()};\n`,
            ),
            edit(text, start, end, 'newLocal'),
          ]),
        ],
      },
    ],
    rename: {
      textDocument: { uri: uriOf(root, path), path },
      position: { line: range.start.line + 1, character: range.start.character },
    },
  };
}

// --- Formatting (both) -------------------------------------------------------------------------

/**
 * A simple formatter: trailing spaces removed, runs of spaces inside a line of code made one,
 * empty parentheses closed. Lines with strings or comments are left alone.
 */
export function demoFormat(text: string, first = 0, last = Infinity): TextEdit[] {
  const edits: TextEdit[] = [];
  const lines = text.split('\n');
  for (let line = first; line < Math.min(lines.length, last + 1); line++) {
    const original = lines[line].replace(/\r$/, '');
    if (/["'`]|\/\/|\/\*/.test(original)) {
      const trimmed = original.trimEnd();
      if (trimmed !== original)
        edits.push({
          range: {
            start: { line, character: trimmed.length },
            end: { line, character: original.length },
          },
          newText: '',
        });
      continue;
    }
    const indent = /^\s*/.exec(original)![0];
    const body = original
      .slice(indent.length)
      .trimEnd()
      .replace(/ {2,}/g, ' ')
      .replace(/\(\s+\)/g, '()')
      .replace(/\s*=>\s*/g, ' => ')
      .replace(/\s+;$/, ';');
    const formatted = indent + body;
    if (formatted !== original)
      edits.push({
        range: { start: { line, character: 0 }, end: { line, character: original.length } },
        newText: formatted,
      });
  }
  return edits;
}

/**
 * Answers a code action or formatting request of the demo servers; `undefined` for any other
 * method.
 */
export async function demoCodeActions(ctx: DemoActionContext, method: string, params: unknown) {
  const p = (params ?? {}) as {
    range?: Range;
    context?: { diagnostics?: Diagnostic[]; only?: string[] };
    data?: { Demo?: Plan };
    command?: string;
    arguments?: unknown[];
  };
  switch (method) {
    case 'textDocument/codeAction': {
      const range = p.range ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
      return ctx.typescript
        ? typescriptActions(ctx, range, p.context?.only)
        : csharpActions(ctx, range, p.context?.diagnostics ?? [], p.context?.only);
    }
    case 'codeAction/resolve': {
      const plan = p.data?.Demo;
      if (!plan) return params;
      const documentChanges = await csharpResolve(ctx, plan);
      return documentChanges ? { ...(params as object), edit: { documentChanges } } : params;
    }
    case 'workspace/executeCommand':
      if (p.command === '_typescript.applyRefactoring' && p.arguments?.[0])
        return extractConstant(ctx, p.arguments[0] as Parameters<typeof extractConstant>[1]);
      return { result: null, edits: [], rename: null };
    case 'textDocument/formatting':
      return demoFormat(ctx.text);
    case 'textDocument/rangeFormatting':
      return demoFormat(ctx.text, p.range?.start.line ?? 0, p.range?.end.line ?? Infinity);
    default:
      return undefined;
  }
}
