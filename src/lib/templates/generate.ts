// Generation of a pattern template (issue #55): the parameters checked and completed, the files
// rendered (`each`, `when`), a C# file wrapped in the namespace of its folder (file-scoped or a
// block, `using` lines kept above), then written in the style of the project (`.editorconfig`
// indentation, line ends, final newline) with the blank lines tidied. Pure, tested.
import { renderTemplate, testCondition, type TemplateValues } from './engine';
import { identifierProblem, listItems } from './names';
import type { TemplateManifest, TemplateParameter } from './manifest';
import type { TextStyle } from '../editorconfig';

/** A template ready to use: its manifest and the texts of its files (by name in its folder). */
export interface TemplateSourceFiles {
  manifest: TemplateManifest;
  files: Readonly<Record<string, string>>;
}

/** Values typed in the dialog: text for identifiers, texts and lists, booleans, choices. */
export type ParameterInput = Readonly<Record<string, string | boolean>>;

/** Default inputs of the parameters (lists joined with commas, as the dialog edits them). */
export function defaultInputs(manifest: TemplateManifest): Record<string, string | boolean> {
  return Object.fromEntries(
    manifest.parameters.map((p) => [
      p.id,
      p.type === 'boolean'
        ? p.default === true
        : Array.isArray(p.default)
          ? p.default.join(', ')
          : ((p.default as string | undefined) ?? (p.type === 'choice' ? p.options![0].value : '')),
    ]),
  );
}

/** A parameter whose value cannot be used: its id and why. */
export interface ParameterProblem {
  id: string;
  problem: 'empty' | 'invalid' | 'reserved' | 'tooFew' | 'tooMany' | 'duplicate';
}

/** Parameters shown with these inputs (their `when` holds). */
export function visibleParameters(
  manifest: TemplateManifest,
  inputs: ParameterInput,
  context: TemplateValues,
): TemplateParameter[] {
  const values = { ...context, ...parameterValues(manifest, inputs) };
  return manifest.parameters.filter((p) => {
    try {
      return testCondition(p.when, values);
    } catch {
      return true;
    }
  });
}

/** Values of the parameters for the engine (lists as arrays). */
export function parameterValues(
  manifest: TemplateManifest,
  inputs: ParameterInput,
): TemplateValues {
  return Object.fromEntries(
    manifest.parameters.map((p) => {
      const input = inputs[p.id];
      if (p.type === 'boolean') return [p.id, input === true];
      if (p.type === 'list') return [p.id, listItems(String(input ?? ''))];
      return [p.id, String(input ?? '').trim()];
    }),
  );
}

/** Problems of the visible parameters (an empty list: ready). */
export function checkParameters(
  manifest: TemplateManifest,
  inputs: ParameterInput,
  context: TemplateValues,
): ParameterProblem[] {
  const problems: ParameterProblem[] = [];
  for (const p of visibleParameters(manifest, inputs, context)) {
    const text = String(inputs[p.id] ?? '').trim();
    if (p.type === 'identifier') {
      const problem = identifierProblem(text);
      if (problem) problems.push({ id: p.id, problem });
    } else if (p.type === 'list') {
      const items = listItems(text);
      const bad = items.find((item) => identifierProblem(item));
      if (bad) problems.push({ id: p.id, problem: identifierProblem(bad)! });
      else if (items.length < (p.min ?? 1)) problems.push({ id: p.id, problem: 'tooFew' });
      else if (p.max !== undefined && items.length > p.max)
        problems.push({ id: p.id, problem: 'tooMany' });
      else if (new Set(items).size !== items.length)
        problems.push({ id: p.id, problem: 'duplicate' });
    } else if (p.type === 'text' && !text) problems.push({ id: p.id, problem: 'empty' });
  }
  return problems;
}

/** A generated file, relative to the folder of creation. */
export interface GeneratedFile {
  path: string;
  text: string;
}

export interface Generation {
  files: GeneratedFile[];
  /** Lines for the dependency injection setup (`services` is the receiver of the site). */
  registration: { lines: string[]; usings: string[] } | null;
  /** Packages the code needs. */
  packages: { id: string; version?: string }[];
  /** Mermaid source of the structure with the names typed. */
  diagram: string;
}

/** Splits the `using` directives (and the blank lines and comments between them) off a C# text. */
function splitUsings(text: string): { usings: string[]; body: string } {
  const lines = text.split('\n');
  let i = 0;
  const usings: string[] = [];
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^(global\s+)?using\s+[^(=]*[=\w.<>\s,]*;$/.test(line) && !/^using\s+var\b/.test(line))
      usings.push(line);
    else if (line && !line.startsWith('//')) break;
  }
  return { usings: [...new Set(usings)], body: lines.slice(i).join('\n') };
}

/** Wraps a C# text in its namespace: `namespace X;` or a block (the body indented one level). */
export function wrapNamespace(text: string, namespace: string, fileScoped: boolean, unit: number) {
  if (!namespace) return text;
  const { usings, body } = splitUsings(text);
  const head = usings.length ? `${usings.join('\n')}\n\n` : '';
  const trimmed = body.replace(/^\n+/, '').replace(/\s+$/, '');
  if (fileScoped) return `${head}namespace ${namespace};\n\n${trimmed}\n`;
  const pad = ' '.repeat(unit);
  const indented = trimmed
    .split('\n')
    .map((line) => (line.trim() ? pad + line : ''))
    .join('\n');
  return `${head}namespace ${namespace}\n{\n${indented}\n}\n`;
}

/**
 * Writes a text in a style: each level of `unit` leading spaces becomes the style's indentation,
 * trailing spaces go, blank lines are never doubled nor right after `{` / before `}`, and the
 * line ends and final newline follow the style.
 */
export function applyStyle(text: string, unit: number, style: TextStyle): string {
  const level = style.indent === 'tab' ? '\t' : ' '.repeat(style.size);
  const lines = text.split(/\r?\n/).map((line) => {
    const trimmed = line.replace(/\s+$/, '');
    const spaces = /^ */.exec(trimmed)![0].length;
    if (!trimmed) return '';
    const levels = Math.floor(spaces / unit);
    return level.repeat(levels) + ' '.repeat(spaces % unit) + trimmed.slice(spaces);
  });
  const out: string[] = [];
  for (const [i, line] of lines.entries()) {
    if (!line) {
      const previous = out.at(-1);
      const next = lines.slice(i + 1).find((l) => l);
      if (previous === undefined || previous === '' || /[{([]$/.test(previous)) continue;
      if (next === undefined || /^\s*[})\]]/.test(next)) continue;
    }
    out.push(line);
  }
  const joined = out.join(style.eol);
  return style.finalNewline ? joined + style.eol : joined;
}

/**
 * Renders a template: `inputs` from the dialog, `context` the facts of the project
 * (csharpValues, typescriptValues), `styleOf` the style of each generated path (relative to
 * the folder of creation). Throws a `TemplateError` on a mistake of the template.
 */
export function generate(
  template: TemplateSourceFiles,
  inputs: ParameterInput,
  context: TemplateValues,
  styleOf: (path: string) => TextStyle,
): Generation {
  const { manifest } = template;
  const values: TemplateValues = { ...context, ...parameterValues(manifest, inputs) };
  const unit = manifest.indent ?? (manifest.language === 'csharp' ? 4 : 2);
  const files: GeneratedFile[] = [];
  for (const file of manifest.files) {
    const list = file.each ? ((values[file.each] as readonly string[]) ?? []) : null;
    for (let index = 0; index < (list ? list.length : 1); index++) {
      // A file per item: `item` (and `this`, `@index`, `@next`…) name it.
      const loop = list ? { items: list, index } : undefined;
      const scoped: TemplateValues = list ? { ...values, item: list[index] } : values;
      if (!testCondition(file.when, scoped, loop)) continue;
      const path = renderTemplate(file.path, scoped, loop).trim();
      let text = renderTemplate(template.files[file.template], scoped, loop);
      if (manifest.language === 'csharp' && path.endsWith('.cs') && !file.raw)
        text = wrapNamespace(
          text,
          String(values.namespace ?? ''),
          values.fileScoped === true,
          unit,
        );
      files.push({ path, text: applyStyle(text, unit, styleOf(path)) });
    }
  }
  const registration =
    manifest.registration && testCondition(manifest.registration.when, values)
      ? {
          // A line may give several (an `#each` with `\n`).
          lines: manifest.registration.lines
            .flatMap((line) => renderTemplate(line, values).split('\n'))
            .filter((line) => line.trim()),
          usings: (manifest.registration.usings ?? []).map((u) => renderTemplate(u, values)),
        }
      : null;
  return {
    files,
    registration: registration?.lines.length ? registration : null,
    packages: (manifest.packages ?? [])
      .filter((p) => testCondition(p.when, values))
      .map(({ id, version }) => ({ id, version })),
    diagram: manifest.diagram ? renderTemplate(manifest.diagram, values) : '',
  };
}
