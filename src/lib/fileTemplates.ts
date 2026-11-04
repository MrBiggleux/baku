// Templates of the "New file" dialog of the explorer (issue #31): C# types with their namespace
// (root namespace of the project + folders, file-scoped when the language allows it), Razor
// view, TypeScript, standalone Angular component, JSON, Markdown, empty file. Pure, tested; the
// dialog (components/explorer/NewFileDialog.tsx) writes the planned files through the engine.
import type { ProjectKind, SolutionNode } from './types';

export type TemplateId =
  | 'class'
  | 'interface'
  | 'record'
  | 'enum'
  | 'struct'
  | 'razor'
  | 'typescript'
  | 'angular'
  | 'json'
  | 'markdown'
  | 'sketch'
  | 'empty';

export interface FileTemplate {
  id: TemplateId;
  /** Extension added to the typed name (none for the empty file: the name is kept as typed). */
  extension: string;
  /** C# type: needs a namespace. */
  csharp?: boolean;
}

/** Templates, in the order of the dialog. */
export const FILE_TEMPLATES: readonly FileTemplate[] = [
  { id: 'class', extension: '.cs', csharp: true },
  { id: 'interface', extension: '.cs', csharp: true },
  { id: 'record', extension: '.cs', csharp: true },
  { id: 'enum', extension: '.cs', csharp: true },
  { id: 'struct', extension: '.cs', csharp: true },
  { id: 'razor', extension: '.cshtml' },
  { id: 'typescript', extension: '.ts' },
  { id: 'angular', extension: '.component.ts' },
  { id: 'json', extension: '.json' },
  { id: 'markdown', extension: '.md' },
  // A sketch of the Arduino ecosystem (ADR 0019): its folder, `.ino` and `sketch.yaml`.
  { id: 'sketch', extension: '.ino' },
  { id: 'empty', extension: '' },
];

export const templateOf = (id: TemplateId) => FILE_TEMPLATES.find((t) => t.id === id)!;

/** Namespace of a new C# type and its form. */
export interface CSharpContext {
  /** `Contoso.Shop.Domain.Orders`; empty: no namespace. */
  namespace: string;
  /** `namespace X;` (C# 10) rather than a block. */
  fileScoped: boolean;
}

/** A file to create, relative to the folder of the dialog. */
export interface PlannedFile {
  path: string;
  text: string;
}

/** C# identifier from any text: invalid characters become `_`, never a leading digit. */
export function csharpIdentifier(text: string): string {
  const id = text.replace(/[^\p{L}\p{N}_]/gu, '_');
  return !id ? '_' : /^\p{N}/u.test(id) ? `_${id}` : id;
}

/**
 * Namespace of a folder of a project: its root namespace, then each folder below the project
 * directory as an identifier (`Contoso.Shop.Api` + `Controllers/V2` →
 * `Contoso.Shop.Api.Controllers.V2`), as Visual Studio and Rider do.
 */
export function namespaceFor(rootNamespace: string, folders: string): string {
  const parts = [
    ...rootNamespace.split('.').filter(Boolean),
    ...folders.split('/').filter(Boolean).map(csharpIdentifier),
  ];
  return parts.join('.');
}

/**
 * File-scoped namespaces (C# 10): an explicit `LangVersion` of 10 or more (`latest`, `preview`
 * too); without one, the default of the target frameworks (C# 10 from .NET 6; .NET Framework,
 * .NET Standard and .NET Core 3 or older stay on a block). Unknown frameworks: file-scoped.
 */
export function usesFileScopedNamespace(langVersion?: string, frameworks: string[] = []): boolean {
  const version = langVersion?.trim().toLowerCase();
  if (version && version !== 'default') {
    const number = Number.parseFloat(version);
    return Number.isNaN(number) ? true : number >= 10;
  }
  return frameworks.every((framework) => {
    const modern = /^net(\d+)\.\d+/.exec(framework);
    if (modern) return Number(modern[1]) >= 6;
    return !/^(net\d{2,3}$|netstandard|netcoreapp)/.test(framework);
  });
}

/** Names of an Angular component typed as `OrderList`, `order-list` or `order list`. */
export function angularNames(typed: string) {
  const words = typed
    .replace(/\.component(\.ts)?$/i, '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z\d]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  const kebab = words.join('-') || 'new';
  const pascal = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('') || 'New';
  return {
    kebab,
    className: `${/^\d/.test(pascal) ? '_' : ''}${pascal}Component`,
    selector: `app-${kebab}`,
  };
}

/** The typed name without the template's extension (`Order.cs` → `Order`). */
export function baseNameOf(id: TemplateId, typed: string): string {
  const name = typed.trim();
  const { extension } = templateOf(id);
  if (id === 'angular') return name.replace(/\.component(\.ts)?$/i, '').replace(/\.ts$/i, '');
  return extension && name.toLowerCase().endsWith(extension)
    ? name.slice(0, -extension.length)
    : name;
}

function csharpType(kind: string, name: string, context: CSharpContext): string {
  const body = kind === 'record' ? `public record ${name}\n{\n}` : `public ${kind} ${name}\n{\n}`;
  if (!context.namespace) return `${body}\n`;
  if (context.fileScoped) return `namespace ${context.namespace};\n\n${body}\n`;
  const indented = body
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  return `namespace ${context.namespace}\n{\n${indented}\n}\n`;
}

/**
 * Files created by a template for a typed name. The first one is opened in the editor. An
 * Angular component goes in its own folder, as `ng generate component` does.
 */
export function planFiles(id: TemplateId, typed: string, csharp: CSharpContext): PlannedFile[] {
  const base = baseNameOf(id, typed);
  const { extension, csharp: isCSharp } = templateOf(id);
  const file = `${base}${extension}`;
  if (isCSharp) return [{ path: file, text: csharpType(id, csharpIdentifier(base), csharp) }];
  switch (id) {
    case 'razor':
      return [
        {
          path: file,
          text: `@{\n    ViewData["Title"] = "${base}";\n}\n\n<h1>${base}</h1>\n`,
        },
      ];
    case 'angular': {
      const { kebab, className, selector } = angularNames(typed);
      const stem = `${kebab}/${kebab}.component`;
      return [
        {
          path: `${stem}.ts`,
          text:
            `import { Component } from '@angular/core';\n\n@Component({\n` +
            `  selector: '${selector}',\n  standalone: true,\n  imports: [],\n` +
            `  templateUrl: './${kebab}.component.html',\n` +
            `  styleUrl: './${kebab}.component.scss',\n})\n` +
            `export class ${className} {}\n`,
        },
        { path: `${stem}.html`, text: `<p>${kebab} works!</p>\n` },
        { path: `${stem}.scss`, text: '' },
      ];
    }
    case 'json':
      return [{ path: file, text: '{}\n' }];
    case 'markdown':
      return [{ path: file, text: `# ${base}\n` }];
    case 'sketch': {
      // arduino-cli wants the folder named after the `.ino`: letters, digits and `_` only.
      const name = base.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'Sketch';
      return [
        {
          path: `${name}/${name}.ino`,
          text:
            `// ${name}\n\nvoid setup() {\n  Serial.begin(115200);\n}\n\n` +
            `void loop() {\n  delay(1000);\n}\n`,
        },
        { path: `${name}/sketch.yaml`, text: 'default_protocol: serial\n' },
      ];
    }
    default:
      return [{ path: file, text: '' }];
  }
}

/** Projects of a solution, with their kind. */
function projectsOf(nodes: SolutionNode[], out: { path: string; kind: ProjectKind }[] = []) {
  for (const node of nodes)
    if (node.type === 'folder') projectsOf(node.children, out);
    else if (node.type === 'project') out.push({ path: node.path, kind: node.kind });
  return out;
}

/**
 * Project a folder belongs to: the project whose directory is the deepest one containing it
 * (paths relative to the workspace root); `undefined` outside every project.
 */
export function projectOf(
  nodes: SolutionNode[],
  dir: string,
): { path: string; kind: ProjectKind; folders: string } | undefined {
  let best: { path: string; kind: ProjectKind; folders: string } | undefined;
  let bestDepth = -1;
  for (const project of projectsOf(nodes)) {
    const projectDir = project.path.split('/').slice(0, -1).join('/');
    const inside = projectDir === '' || dir === projectDir || dir.startsWith(`${projectDir}/`);
    const depth = projectDir ? projectDir.split('/').length : 0;
    if (inside && depth > bestDepth) {
      bestDepth = depth;
      best = { ...project, folders: dir.slice(projectDir.length).replace(/^\//, '') };
    }
  }
  return best;
}
