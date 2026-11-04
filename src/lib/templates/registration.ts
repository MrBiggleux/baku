// Dependency injection registration of a generated pattern (issue #55): where services are
// registered (an `IServiceCollection` extension method, a `Startup.ConfigureServices`, or the
// `builder.Services` calls of a `Program.cs`), and the edit adding the template's lines there,
// with a `using` of the new namespace when the file lacks it. The edit is previewed in the dialog
// and applied only when ticked. Pure, tested.
import type { LspTextEdit } from '../rename';

/** A place that registers services. */
export interface RegistrationSite {
  path: string;
  kind: 'extension' | 'configure' | 'program';
  /** Method name (`AddDomain`), or `Program`. */
  name: string;
  /** Receiver of the registrations: `services`, `builder.Services`. */
  receiver: string;
  /** 0-based line before which the lines go, and their indentation. */
  line: number;
  indent: string;
}

/** Text with comments and strings blanked (same length), for the brace matching. */
function masked(text: string): string {
  return text.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|@"(?:[^"]|"")*"|\$?"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)+'/g,
    (m) => m.replace(/[^\n]/g, ' '),
  );
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length - 1;
const indentOf = (line: string) => /^[ \t]*/.exec(line)![0];

/** Offset of the `}` matching the `{` at `open` (in the masked text), or -1. */
function closing(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/** Indentation unit of a file (the smallest indentation of a line), 4 spaces by default. */
function unitOf(lines: readonly string[]): string {
  let best: string | null = null;
  for (const line of lines) {
    const indent = indentOf(line);
    if (!line.trim() || !indent) continue;
    if (indent.startsWith('\t')) return '\t';
    if (best === null || indent.length < best.length) best = indent;
  }
  return best ?? '    ';
}

/** Registration sites of one C# file (methods with an `IServiceCollection`, `Program.cs` calls). */
export function sitesIn(path: string, text: string): RegistrationSite[] {
  const code = masked(text.replace(/\r\n?/g, '\n'));
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const sites: RegistrationSite[] = [];
  // `Name(this IServiceCollection services, …) {` (the name read just before the parenthesis).
  const method = /(\w+)\s*\(\s*(this\s+)?IServiceCollection\s+(\w+)[^)]*\)\s*\{/g;
  for (const m of code.matchAll(method)) {
    const open = m.index + m[0].length - 1;
    const end = closing(code, open);
    if (end < 0) continue;
    const name = m[1];
    const receiver = m[3];
    const body = code.slice(open, end);
    // Before the last `return services;`, else before the closing brace.
    const returns = [...body.matchAll(new RegExp(`\\breturn\\s+${receiver}\\s*;`, 'g'))].at(-1);
    const line = returns ? lineAt(code, open + returns.index) : lineAt(code, end);
    const indent = returns
      ? indentOf(lines[line])
      : indentOf(lines[lineAt(code, end)]) + unitOf(lines);
    sites.push({
      path,
      kind: m[2] ? 'extension' : 'configure',
      name,
      receiver,
      line,
      indent,
    });
  }
  // Top-level statements: after the last `builder.Services…;` (or after the builder).
  const builder =
    /^([ \t]*)(?:var|WebApplicationBuilder|HostApplicationBuilder)\s+(\w+)\s*=\s*(?:WebApplication|Host)\.Create(?:Slim)?(?:Application)?Builder\([^;]*;/m.exec(
      code,
    );
  if (builder) {
    const name = builder[2];
    let after = lineAt(code, builder.index + builder[0].length - 1);
    let indent = builder[1];
    for (const call of code.matchAll(new RegExp(`^([ \\t]*)${name}\\.Services\\b`, 'gm'))) {
      // The end of the statement: the `;` at depth 0 after the call.
      let depth = 0;
      let i = call.index;
      for (; i < code.length; i++) {
        const c = code[i];
        if ('({['.includes(c)) depth++;
        else if (')}]'.includes(c)) depth--;
        else if (c === ';' && depth <= 0) break;
      }
      after = lineAt(code, i);
      indent = call[1];
    }
    sites.push({
      path,
      kind: 'program',
      name: 'Program',
      receiver: `${name}.Services`,
      line: after + 1,
      indent,
    });
  }
  return sites;
}

/**
 * Sites of the candidate files, best first: an extension method of the project of the new files,
 * its `Program.cs`, then those of the other projects (`projectDir`: folder of that project).
 */
export function registrationSites(
  files: readonly { path: string; text: string }[],
  projectDir: string,
): RegistrationSite[] {
  const inside = (path: string) => !projectDir || path.startsWith(`${projectDir}/`);
  const rank = (site: RegistrationSite) =>
    (inside(site.path) ? 0 : 3) + (site.kind === 'extension' ? 0 : site.kind === 'program' ? 1 : 2);
  return files
    .flatMap((f) => sitesIn(f.path, f.text))
    .sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

/** Namespace a C# file declares (file-scoped or the first block), '' if none. */
export function declaredNamespace(text: string): string {
  return /^\s*namespace\s+([\w.]+)/m.exec(masked(text))?.[1] ?? '';
}

/** A line of the registration preview: the file's lines around the change, the new ones marked. */
export interface PreviewLine {
  /** 1-based line in the changed file. */
  line: number;
  text: string;
  added: boolean;
}

export interface RegistrationEdit {
  edits: LspTextEdit[];
  preview: PreviewLine[];
}

/**
 * The edit registering `lines` at `site` of `text`: the lines with the site's indentation, and
 * `using` directives for `usings` the file has not (its own namespace and its parents need none).
 */
export function registrationEdit(
  text: string,
  site: RegistrationSite,
  lines: readonly string[],
  usings: readonly string[],
): RegistrationEdit {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const source = text.replace(/\r\n?/g, '\n').split('\n');
  const own = declaredNamespace(text);
  const present = new Set(
    source.map((l) => /^\s*(?:global\s+)?using\s+([\w.]+)\s*;/.exec(l)?.[1]).filter(Boolean),
  );
  const missing = [...new Set(usings)].filter(
    (u) => u && !present.has(u) && own !== u && !own.startsWith(`${u}.`),
  );
  const edits: LspTextEdit[] = [];
  const preview: PreviewLine[] = [];
  const at = (line: number) => ({ line, character: 0 });
  // `using` lines after the last one at the top (or first in the file).
  let usingLine = 0;
  for (const [i, l] of source.entries()) {
    if (/^\s*(global\s+)?using\s+[\w.=\s]+;/.test(l)) usingLine = i + 1;
    else if (l.trim() && !l.trim().startsWith('//')) break;
  }
  const added = lines.map((l) => site.indent + l.trim());
  // Contexts: one line before and after each insertion.
  const context = (line: number) => {
    const out: PreviewLine[] = [];
    if (line > 0) out.push({ line, text: source[line - 1], added: false });
    return out;
  };
  let shift = 0;
  if (missing.length) {
    const block = missing.map((u) => `using ${u};`);
    const blankAfter = usingLine === 0 && source[0]?.trim() ? [''] : [];
    edits.push({
      range: { start: at(usingLine), end: at(usingLine) },
      newText: [...block, ...blankAfter].map((l) => l + eol).join(''),
    });
    preview.push(...context(usingLine));
    block.forEach((l, i) => preview.push({ line: usingLine + i + 1, text: l, added: true }));
    shift = block.length + blankAfter.length;
  }
  const insertAt = Math.min(site.line, source.length);
  // A blank line before the block when the site is the end of the builder's statements.
  edits.push({
    range: { start: at(insertAt), end: at(insertAt) },
    newText: added.map((l) => l + eol).join(''),
  });
  preview.push(...context(insertAt).map((p) => ({ ...p, line: p.line + shift })));
  added.forEach((l, i) => preview.push({ line: insertAt + shift + i + 1, text: l, added: true }));
  if (insertAt < source.length)
    preview.push({
      line: insertAt + shift + added.length + 1,
      text: source[insertAt],
      added: false,
    });
  return { edits, preview };
}
