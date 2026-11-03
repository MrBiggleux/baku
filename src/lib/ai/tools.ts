// Tools of the AI chat (issue #58): what the model may ask Baku to do, declared in JSON Schema
// (the kit's `Tool`), and run by `runTool` with the IDE behind an interface (`ToolEnv`), so that
// the runner is pure and tested with fakes (tools.test.ts); the real environment is built by
// store/aiChat.ts (backend, language servers, Error List, build and tests stores).
//
// Rules (docs/AI.md):
// - read tools (files, search, definitions, references, diagnostics) only see the workspace and
//   its attached folders, and their results are redacted before they go to the model;
// - tools that change something or run code (build, tests) ask the user first; a refusal is
//   given back to the model as the tool's error;
// - `propose_edit` writes nothing: it becomes a proposal the user reviews as a diff, then
//   applies per file or per hunk;
// - the AI exclusions (issue #72, exclusions.ts): an excluded file is never read nor listed,
//   and the secret values of `appsettings*.json` files are masked.
import type { Tool, ToolCall, ToolResult } from '@bestiaire/ai';
import { EXCLUDED_MESSAGE, redactSecretLine, redactSecretValues } from './exclusions';
import {
  applySnippets,
  proposedFile,
  withLineEnds,
  type ProposedFile,
  type SnippetEdit,
} from './edits';

export type ToolName =
  | 'read_file'
  | 'find_files'
  | 'search'
  | 'go_to_definition'
  | 'find_references'
  | 'list_diagnostics'
  | 'run_build'
  | 'run_tests'
  | 'propose_edit';

/** Tools that run something or change the workspace: confirmed by the user each time. */
export const CONFIRMED_TOOLS: ReadonlySet<ToolName> = new Set(['run_build', 'run_tests']);

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const str = (description: string) => ({ type: 'string', description });
const int = (description: string) => ({ type: 'integer', description });

/** Tools offered to the model (English: the model's language, not the UI's). */
export const TOOLS: readonly Tool[] = [
  {
    name: 'read_file',
    description:
      'Reads a text file of the workspace. Lines are prefixed with their number and "│" (not part of the file). Read only the lines you need for a large file.',
    inputSchema: object(
      {
        path: str('Path relative to the workspace root, with "/" separators.'),
        startLine: int('First line to read (1-based, optional).'),
        endLine: int('Last line to read (optional).'),
      },
      ['path'],
    ),
  },
  {
    name: 'find_files',
    description: 'Finds files of the workspace by name (fuzzy, like "Go to file").',
    inputSchema: object({ query: str('Part of a file name or path.') }, ['query']),
  },
  {
    name: 'search',
    description:
      'Searches the text of the workspace files (like "Find in files"). Returns matching lines with their file and line number.',
    inputSchema: object(
      {
        query: str('Text, or regular expression when "regex" is true.'),
        regex: { type: 'boolean', description: 'The query is a regular expression.' },
        include: str('Glob of the files to search (optional), e.g. "**/*.cs".'),
      },
      ['query'],
    ),
  },
  {
    name: 'go_to_definition',
    description:
      'Finds where a symbol is defined, with the language server of the file (C#, TypeScript…).',
    inputSchema: object(
      {
        path: str('File where the symbol is used.'),
        line: int('1-based line where the symbol appears.'),
        symbol: str('The symbol as written on that line.'),
      },
      ['path', 'line', 'symbol'],
    ),
  },
  {
    name: 'find_references',
    description: 'Lists the places that use a symbol, with the language server of the file.',
    inputSchema: object(
      {
        path: str('File where the symbol appears.'),
        line: int('1-based line where the symbol appears.'),
        symbol: str('The symbol as written on that line.'),
      },
      ['path', 'line', 'symbol'],
    ),
  },
  {
    name: 'list_diagnostics',
    description:
      'Errors and warnings of the Error List (last build) and of the language servers, for one file or the whole workspace.',
    inputSchema: object({ path: str('A file (optional; all files when absent).') }),
  },
  {
    name: 'run_build',
    description:
      'Builds the solution (dotnet build) after the user agrees. Returns the result and the first errors and warnings.',
    inputSchema: object({}),
  },
  {
    name: 'run_tests',
    description:
      'Runs the unit tests after the user agrees: those of one file, or all of them. Returns the counts and the failures.',
    inputSchema: object({ path: str('A test file (optional; all tests when absent).') }),
  },
  {
    name: 'propose_edit',
    description:
      'Proposes changes to one or more files. Nothing is written: the user reviews a diff and applies what they keep. For each file give either "edits" (each "oldText" copied exactly from the file, appearing once, with enough lines around it) or "content" (the whole new text, for a new or short file).',
    inputSchema: object(
      {
        explanation: str('One or two sentences: what the change does and why.'),
        files: {
          type: 'array',
          items: object(
            {
              path: str('Path relative to the workspace root.'),
              edits: {
                type: 'array',
                items: object({ oldText: { type: 'string' }, newText: { type: 'string' } }, [
                  'oldText',
                  'newText',
                ]),
              },
              content: str('Whole new content of the file.'),
            },
            ['path'],
          ),
        },
      },
      ['explanation', 'files'],
    ),
  },
];

export const isToolName = (name: string): name is ToolName => TOOLS.some((t) => t.name === name);

/* ── Environment ─────────────────────────────────────────────────────────── */

/** A place in a file (1-based line and column). */
export interface Place {
  path: string;
  line: number;
  column: number;
  /** The line's text (trimmed), for the model. */
  text?: string;
}

/** A diagnostic for the model. */
export interface ToolDiagnostic {
  severity: 'error' | 'warning' | 'message';
  code: string;
  message: string;
  path: string | null;
  line: number;
}

/** What the tools reach of the IDE. Every failure is thrown (an engine error or a text). */
export interface ToolEnv {
  /** Text of a file: its open editor's (unsaved edits included), else the disk's. */
  readFile(path: string): Promise<string>;
  /** Whether a file exists (new files of a proposal). */
  exists(path: string): Promise<boolean>;
  findFiles(query: string, limit: number): Promise<string[]>;
  search(
    query: string,
    options: { regex: boolean; include: string[]; limit: number },
  ): Promise<{ path: string; line: number; text: string }[]>;
  /** `textDocument/definition` or `references` at a place; `null`: no language server. */
  locate(kind: 'definition' | 'references', place: Place): Promise<Place[] | null>;
  diagnostics(path: string | null): Promise<ToolDiagnostic[]>;
  /** Asks the user (a write or a run); false: refused. */
  confirm(call: ToolCall): Promise<boolean>;
  /** Builds and waits for the end: a short summary. */
  build(): Promise<string>;
  /** Runs tests (of a file, or all) and waits for the end: a short summary. */
  tests(path: string | null): Promise<string>;
  /** Masks the secrets of a text before it goes to the model. */
  redact(text: string): string;
  /** The location is excluded from AI (issue #72): never read, never listed. */
  excluded?(path: string): boolean;
}

/** What a tool gives back: its result for the model, and a proposal for `propose_edit`. */
export interface ToolOutcome {
  result: ToolResult;
  /** One-line summary for the tool card (`12 lines of src/A.cs`), in English; the UI words it. */
  summary: ToolSummary;
  proposal?: { explanation: string; files: ProposedFile[] };
}

/** What the tool card says, translated by the UI (`ai.tools.summary.<kind>`). */
export type ToolSummary =
  | { kind: 'lines'; count: number; path: string }
  | { kind: 'files'; count: number }
  | { kind: 'matches'; count: number }
  | { kind: 'places'; count: number }
  | { kind: 'diagnostics'; count: number }
  | { kind: 'done'; text: string }
  | { kind: 'proposal'; count: number }
  | { kind: 'declined' }
  | { kind: 'failed'; text: string };

/** Lines read at most by one `read_file`, matches given back by `search`. */
export const READ_LIMIT = 400;
export const MATCH_LIMIT = 60;
const FILE_LIMIT = 40;
const PLACE_LIMIT = 50;
const DIAGNOSTIC_LIMIT = 80;

/** Arguments of a call as an object (a model may send a JSON string). */
function argsOf(call: ToolCall): Record<string, unknown> {
  let value = call.arguments;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

const text = (args: Record<string, unknown>, key: string) =>
  typeof args[key] === 'string' ? (args[key] as string) : '';
const number = (args: Record<string, unknown>, key: string) => {
  const value = Number(args[key]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
};

/** A path asked by the model as a workspace location: `/` separators, no leading `./` or `/`. */
export function cleanPath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

/** Lines `[from, to]` (1-based) of a text, numbered, at most `READ_LIMIT`. */
export function numbered(content: string, from = 1, to?: number) {
  const lines = content.split(/\r\n|\n|\r/);
  const first = Math.min(Math.max(1, from), Math.max(1, lines.length));
  const last = Math.min(to ?? lines.length, lines.length, first + READ_LIMIT - 1);
  const width = String(last).length;
  const body = lines
    .slice(first - 1, last)
    .map((line, i) => `${String(first + i).padStart(width)}│${line}`)
    .join('\n');
  const rest = lines.length - last;
  return {
    count: last - first + 1,
    text: rest > 0 ? `${body}\n[… ${rest} more lines: read them with startLine ${last + 1}]` : body,
  };
}

/** Column (1-based) of `symbol` on a line, or the first non-blank one. */
export function columnOf(line: string, symbol: string): number {
  const exact = symbol
    ? new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).exec(line)
    : null;
  const at = exact ? exact.index : symbol ? line.indexOf(symbol) : -1;
  if (at >= 0) return at + 1;
  return line.search(/\S|$/) + 1;
}

const ok = (
  call: ToolCall,
  content: string,
  summary: ToolSummary,
  redact: (t: string) => string,
): ToolOutcome => ({
  result: { id: call.id, name: call.name, content: redact(content) },
  summary,
});

const failure = (call: ToolCall, message: string): ToolOutcome => ({
  result: { id: call.id, name: call.name, content: message, isError: true },
  summary: { kind: 'failed', text: message },
});

/** Text of a thrown error for the model (engine errors keep their code). */
function reason(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'code' in error) {
    const e = error as { code: string; subject?: string; detail?: string };
    return [e.code, e.subject, e.detail].filter(Boolean).join(': ');
  }
  return error instanceof Error ? error.message : String(error);
}

/** Runs a tool call; never throws (a failure is the tool's error, for the model). */
export async function runTool(call: ToolCall, env: ToolEnv): Promise<ToolOutcome> {
  const args = argsOf(call);
  const redact = env.redact;
  const excluded = (path: string | null) => !!path && !!env.excluded?.(path);
  try {
    // A file the user excluded from AI: refused before anything is read.
    const asked = cleanPath(text(args, 'path'));
    const proposed = Array.isArray(args.files)
      ? (args.files as FileSpec[]).map((f) => cleanPath(typeof f?.path === 'string' ? f.path : ''))
      : [];
    if ([asked, ...proposed].some(excluded)) return failure(call, EXCLUDED_MESSAGE);
    switch (call.name as ToolName) {
      case 'read_file': {
        const path = cleanPath(text(args, 'path'));
        if (!path) return failure(call, 'Missing "path".');
        const content = redactSecretValues(path, await env.readFile(path));
        const read = numbered(
          content,
          number(args, 'startLine') ?? 1,
          number(args, 'endLine') ?? undefined,
        );
        return ok(call, read.text, { kind: 'lines', count: read.count, path }, redact);
      }
      case 'find_files': {
        const files = (await env.findFiles(text(args, 'query'), FILE_LIMIT)).filter(
          (f) => !excluded(f),
        );
        return ok(
          call,
          files.join('\n') || 'No file found.',
          { kind: 'files', count: files.length },
          redact,
        );
      }
      case 'search': {
        const query = text(args, 'query');
        if (!query) return failure(call, 'Missing "query".');
        const include = text(args, 'include');
        const matches = (
          await env.search(query, {
            regex: args.regex === true,
            include: include ? [include] : [],
            limit: MATCH_LIMIT,
          })
        ).filter((m) => !excluded(m.path));
        const lines = matches.map(
          (m) => `${m.path}:${m.line}: ${redactSecretLine(m.path, m.text)}`,
        );
        return ok(
          call,
          lines.join('\n') || 'No match.',
          { kind: 'matches', count: matches.length },
          redact,
        );
      }
      case 'go_to_definition':
      case 'find_references': {
        const path = cleanPath(text(args, 'path'));
        const line = number(args, 'line');
        if (!path || !line) return failure(call, 'Missing "path" or "line".');
        const content = (await env.readFile(path)).split(/\r\n|\n|\r/);
        const lineText = content[line - 1];
        if (lineText === undefined)
          return failure(call, `Line ${line} is past the end of ${path}.`);
        const place = { path, line, column: columnOf(lineText, text(args, 'symbol')) };
        const kind = call.name === 'go_to_definition' ? 'definition' : 'references';
        const found = await env.locate(kind, place);
        if (found === null)
          return failure(call, `No language server answers for ${path}: use search instead.`);
        const places = found.filter((p) => !excluded(p.path));
        const shown = places.slice(0, PLACE_LIMIT);
        const body = shown.map(
          (p) =>
            `${p.path}:${p.line}:${p.column}${p.text ? `: ${redactSecretLine(p.path, p.text)}` : ''}`,
        );
        if (places.length > shown.length) body.push(`[… ${places.length - shown.length} more]`);
        return ok(
          call,
          body.join('\n') || 'Nothing found.',
          { kind: 'places', count: places.length },
          redact,
        );
      }
      case 'list_diagnostics': {
        const path = cleanPath(text(args, 'path')) || null;
        const list = (await env.diagnostics(path)).filter((d) => !excluded(d.path));
        const body = list
          .slice(0, DIAGNOSTIC_LIMIT)
          .map(
            (d) =>
              `${d.severity} ${d.code ? `${d.code} ` : ''}${d.path ?? '?'}:${d.line}: ${d.message}`,
          );
        if (list.length > DIAGNOSTIC_LIMIT) body.push(`[… ${list.length - DIAGNOSTIC_LIMIT} more]`);
        return ok(
          call,
          body.join('\n') || 'No diagnostic.',
          { kind: 'diagnostics', count: list.length },
          redact,
        );
      }
      case 'run_build':
      case 'run_tests': {
        if (!(await env.confirm(call)))
          return {
            result: { id: call.id, name: call.name, content: 'The user declined.', isError: true },
            summary: { kind: 'declined' },
          };
        const summary =
          call.name === 'run_build'
            ? await env.build()
            : await env.tests(cleanPath(text(args, 'path')) || null);
        return ok(call, summary, { kind: 'done', text: summary.split('\n')[0] }, redact);
      }
      case 'propose_edit':
        return await propose(call, args, env);
      default:
        return failure(call, `Unknown tool: ${call.name}.`);
    }
  } catch (error) {
    return failure(call, reason(error));
  }
}

interface FileSpec {
  path?: unknown;
  edits?: unknown;
  content?: unknown;
}

/** `propose_edit`: the files' new texts, checked; nothing is written. */
async function propose(
  call: ToolCall,
  args: Record<string, unknown>,
  env: ToolEnv,
): Promise<ToolOutcome> {
  const specs = Array.isArray(args.files) ? (args.files as FileSpec[]) : [];
  if (!specs.length) return failure(call, 'No file in "files".');
  const files: ProposedFile[] = [];
  for (const spec of specs) {
    const path = cleanPath(typeof spec.path === 'string' ? spec.path : '');
    if (!path) return failure(call, 'A file has no "path".');
    if (files.some((f) => f.path === path))
      return failure(call, `${path} is given twice: put all its edits together.`);
    const exists = await env.exists(path);
    const original = exists ? await env.readFile(path) : '';
    let modified: string;
    if (typeof spec.content === 'string') modified = withLineEnds(spec.content, original);
    else if (Array.isArray(spec.edits)) {
      const edits = (spec.edits as SnippetEdit[]).filter(
        (e) => e && typeof e.oldText === 'string' && typeof e.newText === 'string',
      );
      const applied = applySnippets(original, edits);
      if ('problem' in applied) {
        const { problem } = applied;
        return failure(
          call,
          problem.kind === 'not-found'
            ? `${path}: edit ${problem.index + 1}: "oldText" is not in the file (copy it exactly, read the file first).`
            : `${path}: edit ${problem.index + 1}: "oldText" appears ${problem.count} times: give more lines around it.`,
        );
      }
      modified = applied.text;
    } else return failure(call, `${path}: give "edits" or "content".`);
    const file = proposedFile(path, original, modified, !exists);
    if (file.hunks.length) files.push(file);
  }
  if (!files.length) return failure(call, 'These edits change nothing.');
  const explanation = text(args, 'explanation');
  return {
    result: {
      id: call.id,
      name: call.name,
      content: `Proposed to the user (${files.map((f) => f.path).join(', ')}): they review the diff and apply what they keep. Do not repeat the change.`,
    },
    summary: { kind: 'proposal', count: files.length },
    proposal: { explanation, files },
  };
}
