// Templates of the "New file" dialog of the explorer (issue #31): C# types with their namespace
// (root namespace of the project + folders, file-scoped when the language allows it), Razor
// view, TypeScript, standalone Angular component, React component (with its CSS module and its
// test), hook and context, AngularJS component, JSON, Markdown, empty file. Pure, tested; the
// dialog (components/explorer/NewFileDialog.tsx) writes the planned files through the engine.
import type { StyleLanguage } from './styles';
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
  | 'react'
  | 'reactHook'
  | 'reactContext'
  | 'angularjs'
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
  { id: 'react', extension: '.tsx' },
  { id: 'reactHook', extension: '.ts' },
  { id: 'reactContext', extension: '.tsx' },
  { id: 'angularjs', extension: '.component.js' },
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

/** Names of a React component typed as `OrderList`, `order-list` or `order list`. */
export function reactNames(typed: string) {
  const { kebab } = angularNames(typed.replace(/\.(tsx|ts|jsx|js)$/i, ''));
  const pascal = kebab
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
  const component = /^\d/.test(pascal) ? `_${pascal}` : pascal;
  return { kebab, component, camel: component[0].toLowerCase() + component.slice(1) };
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
export function planFiles(
  id: TemplateId,
  typed: string,
  csharp: CSharpContext,
  /** Angular: the style language of the component (angular.json's schematics, lib/styles.ts). */
  style: StyleLanguage = 'scss',
): PlannedFile[] {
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
            `  styleUrl: './${kebab}.component.${style}',\n})\n` +
            `export class ${className} {}\n`,
        },
        { path: `${stem}.html`, text: `<p>${kebab} works!</p>\n` },
        { path: `${stem}.${style}`, text: '' },
      ];
    }
    case 'react': {
      const { component } = reactNames(typed);
      return [
        {
          path: `${component}/${component}.tsx`,
          text:
            `import styles from './${component}.module.css';\n\n` +
            `export interface ${component}Props {\n  title?: string;\n}\n\n` +
            `export function ${component}({ title = '${component}' }: ${component}Props) {\n` +
            `  return (\n    <section className={styles.root}>\n      <h2>{title}</h2>\n    </section>\n  );\n}\n`,
        },
        { path: `${component}/${component}.module.css`, text: '.root {\n}\n' },
        {
          path: `${component}/${component}.test.tsx`,
          text:
            `import { render, screen } from '@testing-library/react';\n` +
            `import { describe, expect, it } from 'vitest';\n` +
            `import { ${component} } from './${component}';\n\n` +
            `describe('${component}', () => {\n  it('shows its title', () => {\n` +
            `    render(<${component} title="Hello" />);\n` +
            `    expect(screen.getByRole('heading', { name: 'Hello' })).toBeTruthy();\n  });\n});\n`,
        },
      ];
    }
    case 'reactHook': {
      const { component } = reactNames(typed.replace(/^use[-_ ]?/i, ''));
      const hook = `use${component}`;
      return [
        {
          path: `${hook}.ts`,
          text:
            `import { useEffect, useState } from 'react';\n\n` +
            `export function ${hook}() {\n  const [value, setValue] = useState<string | null>(null);\n\n` +
            `  useEffect(() => {\n    // Subscribe or load here; return a cleanup.\n    setValue('ready');\n  }, []);\n\n` +
            `  return value;\n}\n`,
        },
      ];
    }
    case 'reactContext': {
      const { component } = reactNames(typed.replace(/Context$/i, ''));
      return [
        {
          path: `${component}Context.tsx`,
          text:
            `import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';\n\n` +
            `interface ${component}Value {\n  value: string;\n  setValue(value: string): void;\n}\n\n` +
            `const ${component}Context = createContext<${component}Value | null>(null);\n\n` +
            `export function ${component}Provider({ children }: { children: ReactNode }) {\n` +
            `  const [value, setValue] = useState('');\n` +
            `  const context = useMemo(() => ({ value, setValue }), [value]);\n` +
            `  return <${component}Context.Provider value={context}>{children}</${component}Context.Provider>;\n}\n\n` +
            `export function use${component}() {\n  const context = useContext(${component}Context);\n` +
            `  if (!context) throw new Error('use${component} needs a ${component}Provider above it.');\n` +
            `  return context;\n}\n`,
        },
      ];
    }
    case 'angularjs': {
      const { kebab } = angularNames(typed.replace(/\.component(\.js)?$/i, ''));
      const camel = kebab.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
      return [
        {
          path: `${kebab}.component.js`,
          text:
            `(function () {\n    'use strict';\n\n` +
            `    angular.module('app').component('${camel}', {\n` +
            `        templateUrl: '${kebab}.html',\n        bindings: {},\n` +
            `        controller: ${camel[0].toUpperCase() + camel.slice(1)}Controller\n    });\n\n` +
            `    function ${camel[0].toUpperCase() + camel.slice(1)}Controller() {\n        var $ctrl = this;\n` +
            `        $ctrl.$onInit = function () { };\n    }\n})();\n`,
        },
        { path: `${kebab}.html`, text: `<div class="${kebab}">\n</div>\n` },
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
