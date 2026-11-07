// Live component preview (like the XAML designer): the component of the file being edited
// rendered for real, by the project's own toolchain, in a page Baku writes (the "harness"):
//
// - React: Vite with the project's config (its plugins, aliases), a page that imports the file
//   and renders the chosen export with the props of the panel;
// - Angular (standalone components): Vite with Analog's Angular plugin, the component created
//   by `createComponent` and its inputs set by `setInput`;
// - AngularJS: Vite as a static server, a page with angular.js, the module's scripts and the
//   component's element, its bindings tied to the props;
// - Blazor (`.razor`): a small Blazor Web App Baku writes in `.baku/preview/blazor`, referencing
//   the component's project, run by `dotnet watch` (hot reload); the component rendered by a
//   `DynamicComponent` in interactive server mode, its parameters set from the props through JS
//   interop, an `EventCallback` reported as an action.
//
// The props are JSON, edited in the panel and sent to the page (`postMessage`) without
// reloading; a prop whose value is "action" becomes a function that reports its calls. Saving
// the file updates the page through Vite's hot reload. Pure and tested (harness.test.ts).

export type PreviewFramework = 'react' | 'angular' | 'angularjs' | 'blazor';

/** A component a file defines, with its props and a first value for each. */
export interface PreviewComponent {
  name: string;
  /** React: the export (`default` for a default export); Angular: the class; AngularJS: the registered name. */
  exportName: string;
  props: Record<string, unknown>;
}

/** Message types between Baku and the page. */
export const MESSAGES = {
  props: 'baku-preview-props',
  ready: 'baku-preview-ready',
  action: 'baku-preview-action',
  error: 'baku-preview-error',
} as const;

/** The framework of a file, `null` when Baku cannot preview it. */
export function frameworkOf(path: string, text: string): PreviewFramework | null {
  if (/\.(tsx|jsx)$/i.test(path)) return 'react';
  if (/\.component\.ts$/i.test(path) && /@Component\s*\(/.test(text)) return 'angular';
  if (/\.js$/i.test(path) && /\.component\(\s*['"]/.test(text)) return 'angularjs';
  if (/\.razor$/i.test(path) && !/(^|\/)_Imports\.razor$/i.test(path)) return 'blazor';
  return null;
}

/** A first value for a TypeScript type (`string` → "Text", `Item[]` → []). */
function sampleOf(type: string, name: string): unknown {
  const t = type.trim().replace(/\s*\|\s*(undefined|null)\b/g, '');
  if (/=>/.test(t) || /^on[A-Z]/.test(name)) return 'action';
  if (/\[\]$|^Array</.test(t)) return [];
  if (/^string$/.test(t))
    return (
      name[0].toUpperCase() +
      name
        .slice(1)
        .replace(/([A-Z])/g, ' $1')
        .toLowerCase()
    );
  if (/^number$/.test(t)) return 0;
  if (/^boolean$/.test(t)) return false;
  if (/^'([^']*)'/.test(t)) return /^'([^']*)'/.exec(t)![1];
  if (/^(Date)$/.test(t)) return new Date(0).toISOString();
  return {};
}

/** Members of a TypeScript interface or type literal body: `name?: Type;` (nested types kept whole). */
function membersOf(body: string): [string, string, boolean][] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if ('{([<'.includes(c)) depth++;
    else if ('})]>'.includes(c) && body[i - 1] !== '=') depth--;
    else if ((c === ';' || c === '\n' || c === ',') && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  const out: [string, string, boolean][] = [];
  for (const part of parts) {
    const m = /^\s*(?:readonly\s+)?(\w+)(\??)\s*:\s*([\s\S]+?)\s*$/.exec(part);
    if (m) out.push([m[1], m[3], m[2] === '?']);
  }
  return out;
}

/** The body of `{ … }` starting at `open` (an index of `{`), braces matched. */
function braced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  return '';
}

/** The exported components of a React file, their props prefilled from their props type. */
export function reactComponents(text: string): PreviewComponent[] {
  const found: PreviewComponent[] = [];
  const add = (name: string, exportName: string, params: string) => {
    if (found.some((c) => c.name === name)) return;
    // `({ title }: OrderListProps)` or `(props: Props)`: the type's members.
    const typeName = /:\s*([A-Z]\w*)\s*\)?\s*$/.exec(params.trim())?.[1];
    const declaration = typeName
      ? new RegExp(
          `(?:interface\\s+${typeName}\\s*(?:extends[^{]*)?|type\\s+${typeName}\\s*=\\s*)\\{`,
        ).exec(text)
      : null;
    const inline = params.indexOf(':');
    const body = declaration
      ? braced(text, (declaration.index ?? 0) + declaration[0].length - 1)
      : !typeName && inline >= 0 && params.indexOf('{', inline) >= 0
        ? braced(params, params.indexOf('{', inline))
        : '';
    const props: Record<string, unknown> = {};
    for (const [prop, type, optional] of membersOf(body))
      if (!optional || /^on[A-Z]/.test(prop)) props[prop] = sampleOf(type, prop);
    found.push({ name, exportName, props });
  };
  for (const m of text.matchAll(
    /export\s+(default\s+)?function\s+([A-Z]\w*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/g,
  ))
    add(m[2], m[1] ? 'default' : m[2], m[3]);
  for (const m of text.matchAll(
    /export\s+const\s+([A-Z]\w*)\s*(?::[^=]+)?=\s*(?:memo\(|forwardRef\()?\s*(?:function\s*\w*)?\s*\(([^)]*)\)\s*(?::[^=]+)?=>/g,
  ))
    add(m[1], m[1], m[2]);
  for (const m of text.matchAll(
    /export\s+(default\s+)?class\s+([A-Z]\w*)\s+extends\s+(?:React\.)?(?:Pure)?Component/g,
  ))
    add(m[2], m[1] ? 'default' : m[2], '');
  // `export default OrderList;` at the end of the file.
  const late = /export\s+default\s+([A-Z]\w*)\s*;/.exec(text)?.[1];
  if (late) {
    const known = found.find((c) => c.name === late);
    if (known) known.exportName = 'default';
    else {
      const params = new RegExp(
        `(?:function\\s+${late}\\s*\\(([^)]*)\\)|const\\s+${late}\\s*=\\s*\\(([^)]*)\\))`,
      ).exec(text);
      add(late, 'default', params?.[1] ?? params?.[2] ?? '');
    }
  }
  return found;
}

/** The standalone components of an Angular file, their inputs (`@Input()`, `input()`). */
export function angularComponents(text: string): PreviewComponent[] {
  const out: PreviewComponent[] = [];
  for (const m of text.matchAll(/@Component\s*\(\s*\{[\s\S]*?\}\s*\)\s*export\s+class\s+(\w+)/g)) {
    const start = (m.index ?? 0) + m[0].length;
    const body = text.slice(start, text.indexOf('\n}', start) + 1 || undefined);
    const props: Record<string, unknown> = {};
    for (const i of body.matchAll(/@Input\(\)\s*(?:set\s+)?(\w+)[!?]?\s*(?::\s*([^;=\n]+))?/g))
      props[i[1]] = sampleOf(i[2] ?? 'string', i[1]);
    for (const i of body.matchAll(/(\w+)\s*=\s*input(?:\.required)?(?:<([^>]+)>)?\(/g))
      props[i[1]] = sampleOf(i[2] ?? 'string', i[1]);
    out.push({ name: m[1], exportName: m[1], props });
  }
  return out;
}

export interface AngularJsComponent extends PreviewComponent {
  /** The module it is registered in. */
  module: string;
  /** Its bindings (`<`, `@`, `=`, `&`, optional `?`). */
  bindings: Record<string, string>;
}

/** The AngularJS components of a script, their bindings as props. */
export function angularJsComponents(text: string): AngularJsComponent[] {
  const out: AngularJsComponent[] = [];
  for (const m of text.matchAll(
    /angular\s*\.\s*module\(\s*['"]([\w.$-]+)['"]\s*\)\s*\.component\(\s*['"]([\w$]+)['"]\s*,\s*\{/g,
  )) {
    const after = text.slice((m.index ?? 0) + m[0].length);
    const bindingsText = /bindings\s*:\s*\{([^}]*)\}/.exec(after.slice(0, 1500))?.[1] ?? '';
    const bindings: Record<string, string> = {};
    for (const b of bindingsText.matchAll(/(\w+)\s*:\s*['"]([<@=&]\??\w*)['"]/g))
      bindings[b[1]] = b[2];
    const props: Record<string, unknown> = {};
    for (const [name, kind] of Object.entries(bindings))
      props[name] = kind.startsWith('&') ? 'action' : kind.startsWith('@') ? name : [];
    out.push({ name: m[2], exportName: m[2], module: m[1], bindings, props });
  }
  return out;
}

/** The components a file defines, for its framework. */
export function componentsOf(
  framework: PreviewFramework,
  text: string,
  path = '',
): PreviewComponent[] {
  return framework === 'react'
    ? reactComponents(text)
    : framework === 'angular'
      ? angularComponents(text)
      : framework === 'blazor'
        ? blazorComponents(text, path)
        : angularJsComponents(text);
}

/** A first value for a C# parameter type (`string` → "Title", `EventCallback` → "action"). */
function csharpSample(type: string, name: string): unknown {
  const t = type.replace(/\?$/, '').trim();
  if (/^(EventCallback|Action|Func)\b/.test(t)) return 'action';
  if (/^RenderFragment\b/.test(t)) return name === 'ChildContent' ? 'Content' : name;
  if (/^(string|String)$/.test(t)) return name.replace(/([a-z])([A-Z])/g, '$1 $2');
  if (/^(bool|Boolean)$/.test(t)) return false;
  if (
    /^(byte|sbyte|short|ushort|int|uint|long|ulong|float|double|decimal|Int\d+|Double|Decimal)$/.test(
      t,
    )
  )
    return 0;
  if (/(\[\]|^(List|IList|IEnumerable|IReadOnlyList|ICollection|IReadOnlyCollection)<)/.test(t))
    return [];
  if (/^(DateTime|DateTimeOffset|DateOnly)$/.test(t)) return '2026-01-01';
  return null;
}

/**
 * The component of a `.razor` file: named after the file, its `[Parameter]` properties as props
 * (cascading parameters left to the host); `exportName` is its namespace when the file sets one
 * (`@namespace`), else empty (the store derives it from the project).
 */
export function blazorComponents(text: string, path: string): PreviewComponent[] {
  const name = (path.split('/').pop() ?? path).replace(/\.razor$/i, '');
  if (!/^[A-Za-z_]\w*$/.test(name)) return [];
  const props: Record<string, unknown> = {};
  const parameter =
    /\[\s*(?:[\w.]+\s*,\s*)*Parameter\b[^\]]*\]\s*(?:\[[^\]]*\]\s*)*public\s+(?:virtual\s+|required\s+|new\s+)*([\w<>[\],.? ]+?)\s+(\w+)\s*\{/g;
  for (const found of text.matchAll(parameter)) props[found[2]] = csharpSample(found[1], found[2]);
  const namespace = /^\s*@namespace\s+([\w.]+)/m.exec(text)?.[1] ?? '';
  return [{ name, exportName: namespace, props }];
}

/** Script of the page shared by the frameworks: props received, actions reported, errors shown. */
const BRIDGE = `
const MESSAGES = ${JSON.stringify(MESSAGES)};
const listeners = new Set();
let current = null;
function withActions(props) {
  const out = {};
  for (const [key, value] of Object.entries(props || {}))
    out[key] = value === 'action'
      ? (...args) => parent.postMessage({ type: MESSAGES.action, name: key, args: JSON.parse(JSON.stringify(args, (k, v) => (typeof v === 'object' && v && v.nativeEvent ? '[event]' : v))) }, '*')
      : value;
  return out;
}
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === MESSAGES.props) {
    current = withActions(e.data.props);
    listeners.forEach((l) => l(current));
  }
});
window.addEventListener('error', (e) => parent.postMessage({ type: MESSAGES.error, message: String(e.message) }, '*'));
window.addEventListener('unhandledrejection', (e) => parent.postMessage({ type: MESSAGES.error, message: String(e.reason && e.reason.message || e.reason) }, '*'));
`;

const PAGE = (title: string, body: string, scripts: string) => `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>html,body{margin:0;padding:0}body{padding:16px}</style>
</head>
<body>
${body}
${scripts}
</body>
</html>
`;

/** Relative import from the harness folder to a file (both relative to the same project). */
export function importPath(fromFolder: string, file: string): string {
  const from = fromFolder.split('/').filter(Boolean);
  const to = file.split('/').filter(Boolean);
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** Folder of the harness in a project (under node_modules: resolution finds the project's packages). */
export const HARNESS_FOLDER = 'node_modules/.baku-preview';

export interface HarnessFile {
  /** Relative to the project folder (React, Angular) or the workspace root (AngularJS). */
  path: string;
  text: string;
}

/**
 * The React page: the file imported, the chosen export rendered with the props in an error
 * boundary, wrapped by the project's `baku.preview.tsx` `PreviewWrapper` when it has one
 * (providers: router, store, theme), and the project's global styles.
 */
export function reactHarness(options: {
  /** The component's file, relative to the project. */
  file: string;
  exportName: string;
  /** Global styles of the app (`src/index.css`), relative to the project. */
  styles: string[];
  /** `src/baku.preview.tsx` when the project has one. */
  wrapper?: string;
}): HarnessFile[] {
  const folder = `${HARNESS_FOLDER}/react`;
  const rel = (path: string) => importPath(folder, path);
  const main = `${BRIDGE}
import { createElement, Component, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as module from '${rel(options.file)}';
${options.styles.map((s) => `import '${rel(s)}';`).join('\n')}
${options.wrapper ? `import { PreviewWrapper } from '${rel(options.wrapper)}';` : 'const PreviewWrapper = ({ children }) => children;'}

class Boundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { parent.postMessage({ type: MESSAGES.error, message: String(error && error.message || error) }, '*'); }
  render() {
    return this.state.error
      ? createElement('pre', { style: { color: '#c0392b', whiteSpace: 'pre-wrap' } }, String(this.state.error.stack || this.state.error))
      : this.props.children;
  }
}

function Host() {
  // Rendered once Baku has sent the props (it answers the ready message at once).
  const [props, setProps] = useState(current);
  useEffect(() => {
    listeners.add(setProps);
    parent.postMessage({ type: MESSAGES.ready }, '*');
    return () => listeners.delete(setProps);
  }, []);
  if (!props) return null;
  const Target = module[${JSON.stringify(options.exportName)}];
  if (!Target) return createElement('p', null, 'Export ${options.exportName} not found.');
  return createElement(Boundary, { key: JSON.stringify(Object.keys(props)) }, createElement(PreviewWrapper, null, createElement(Target, props)));
}

createRoot(document.getElementById('root')).render(createElement(StrictMode, null, createElement(Host)));
`;
  return [
    {
      path: `${folder}/index.html`,
      text: PAGE(
        'Baku preview',
        '<div id="root"></div>',
        '<script type="module" src="./main.js"></script>',
      ),
    },
    { path: `${folder}/main.js`, text: main },
  ];
}

/** The Angular page: the component created on a host element, its inputs set from the props. */
export function angularHarness(options: {
  file: string;
  exportName: string;
  styles: string[];
  tsconfig: string;
}): HarnessFile[] {
  const folder = `${HARNESS_FOLDER}/angular`;
  const rel = (path: string) => importPath(folder, path);
  const main = `${BRIDGE}
import '@angular/compiler';
import { createApplication } from '@angular/platform-browser';
import { createComponent, provideZoneChangeDetection } from '@angular/core';
import { ${options.exportName} } from '${rel(options.file.replace(/\.ts$/, ''))}';
${options.styles.map((s) => `import '${rel(s)}';`).join('\n')}

createApplication({ providers: [provideZoneChangeDetection({ eventCoalescing: true })] }).then((app) => {
  const host = document.getElementById('root');
  const ref = createComponent(${options.exportName}, { environmentInjector: app.injector, hostElement: host });
  app.attachView(ref.hostView);
  const outputs = [];
  const apply = (props) => {
    outputs.forEach((s) => s.unsubscribe());
    outputs.length = 0;
    for (const [key, value] of Object.entries(props)) {
      const output = ref.instance[key];
      if (typeof value === 'function' && output && typeof output.subscribe === 'function') outputs.push(output.subscribe(value));
      else { try { ref.setInput(key, value); } catch (e) { parent.postMessage({ type: MESSAGES.error, message: String(e.message) }, '*'); } }
    }
    ref.changeDetectorRef.detectChanges();
  };
  listeners.add(apply);
  if (current) apply(current);
  parent.postMessage({ type: MESSAGES.ready }, '*');
});
`;
  const config = `import angular from '@analogjs/vite-plugin-angular';
export default { plugins: [angular({ tsconfig: ${JSON.stringify(options.tsconfig)}, jit: true })], server: { fs: { strict: false } } };
`;
  return [
    {
      path: `${folder}/index.html`,
      text: PAGE(
        'Baku preview',
        '<div id="root"></div>',
        '<script type="module" src="./main.js"></script>',
      ),
    },
    { path: `${folder}/main.js`, text: main },
    { path: `${folder}/vite.config.mjs`, text: config },
  ];
}

/** `reportList` → `report-list`. */
export const kebabOf = (camel: string) => camel.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * The AngularJS page (served from the workspace root): angular.js, the module's scripts, the
 * component's element with each binding tied to `props` (an `&` binding reports its calls).
 */
export function angularJsHarness(options: {
  component: AngularJsComponent;
  /** angular.js, relative to the workspace root. */
  angular: string;
  /** The scripts of the module (its definition first), relative to the workspace root. */
  scripts: string[];
  /** The web project's folder (its templates' base), relative to the workspace root. */
  base: string;
  /** The site's style sheets (CSS, or the CSS compiled from Sass / Less), relative to the root. */
  styles?: string[];
}): HarnessFile[] {
  const folder = '.baku/preview/angularjs';
  const { component } = options;
  const attributes = Object.entries(component.bindings)
    .map(([name, kind]) => {
      const attribute = kebabOf(name);
      if (kind.startsWith('&')) return `${attribute}="action('${name}', $locals)"`;
      if (kind.startsWith('@')) return `${attribute}="{{ props.${name} }}"`;
      return `${attribute}="props.${name}"`;
    })
    .join(' ');
  const element = kebabOf(component.name);
  const body = `<div ng-controller="BakuPreviewController"><${element} ${attributes}></${element}></div>`;
  const scripts = [
    `<script src="/${options.angular}"></script>`,
    ...options.scripts.map((s) => `<script src="/${s}"></script>`),
    `<script>${BRIDGE}
angular.module(${JSON.stringify(component.module)}).controller('BakuPreviewController', ['$scope', function ($scope) {
  $scope.props = current || {};
  $scope.action = function (name, locals) { parent.postMessage({ type: MESSAGES.action, name: name, args: [JSON.parse(JSON.stringify(locals || {}))] }, '*'); };
  listeners.add(function (props) { $scope.$applyAsync(function () { $scope.props = props; }); });
  parent.postMessage({ type: MESSAGES.ready }, '*');
}]);
</script>`,
  ].join('\n');
  const links = (options.styles ?? [])
    .map((s) => `\n<link rel="stylesheet" href="/${s}" />`)
    .join('');
  const html = PAGE('Baku preview', body, scripts)
    .replace('<head>', `<head>\n<base href="/${options.base ? `${options.base}/` : ''}" />${links}`)
    .replace('<body>', `<body ng-app=${JSON.stringify(component.module)}>`);
  return [
    { path: `${folder}/index.html`, text: html },
    {
      path: `${folder}/vite.config.mjs`,
      text: 'export default { server: { fs: { strict: false } }, appType: "mpa" };\n',
    },
  ];
}

/** The address Vite prints (`Local:   http://localhost:5174/`), once it is ready. */
/** Folder of the Blazor harness, relative to the workspace root. */
export const BLAZOR_HARNESS = '.baku/preview/blazor';

/** Relative path from a folder to a file, both relative to the same root (`../../src/A/A.csproj`). */
export function relativeTo(fromFolder: string, file: string): string {
  const from = fromFolder.split('/').filter(Boolean);
  const to = file.split('/').filter(Boolean);
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/**
 * The Blazor page: a Blazor Web App (`Microsoft.NET.Sdk.Web`) that references the component's
 * project and renders the component (found by name in its assembly) with the props as
 * parameters: JSON values converted to the parameter types, a `RenderFragment` from text, an
 * `EventCallback` reporting its calls as actions.
 */
export function blazorHarness(options: {
  /** The component's project file, relative to the workspace root. */
  project: string;
  assemblyName: string;
  /** Full name of the component (`Shop.Ui.Cards.ProductCard`); its simple name is the fallback. */
  typeName: string;
  /** `net8.0` or newer. */
  targetFramework: string;
}): HarnessFile[] {
  const at = (path: string) => `${BLAZOR_HARNESS}/${path}`;
  const name = options.typeName.split('.').pop() ?? options.typeName;
  const csproj = `<Project Sdk="Microsoft.NET.Sdk.Web">
  <!-- Written by Baku for the component preview: safe to delete, written again when needed. -->
  <PropertyGroup>
    <TargetFramework>${options.targetFramework}</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <RootNamespace>BakuPreview</RootNamespace>
    <IsPackable>false</IsPackable>
    <TreatWarningsAsErrors>false</TreatWarningsAsErrors>
    <NoWarn>$(NoWarn);CS1591;CS8618;BL0005</NoWarn>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="${relativeTo(BLAZOR_HARNESS, options.project)}" />
  </ItemGroup>
</Project>
`;
  // .NET 9 serves the framework's scripts (`blazor.web.js`) as static assets.
  const major = Number(/^net(\d+)/.exec(options.targetFramework)?.[1] ?? 8);
  const program = `using BakuPreview;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddRazorComponents().AddInteractiveServerComponents();
// Shown in Baku's panel (an iframe of another origin): no \`X-Frame-Options: SAMEORIGIN\`.
builder.Services.AddAntiforgery(o => o.SuppressXFrameOptionsHeader = true);
var app = builder.Build();
${major >= 9 ? 'app.MapStaticAssets();' : 'app.UseStaticFiles();'}
app.UseAntiforgery();
// Nor, without WebSocket compression, Blazor's \`frame-ancestors 'self'\` policy (the preview
// listens on localhost only).
app.MapRazorComponents<App>().AddInteractiveServerRenderMode(o => o.DisableWebSocketCompression = true);
app.Run();
`;
  const app = `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <base href="/" />
    <link rel="stylesheet" href="BakuPreview.styles.css" />
    <style>html,body{margin:0;padding:0}body{padding:16px;font-family:system-ui,sans-serif}</style>
    <HeadOutlet @rendermode="InteractiveServer" />
</head>
<body>
    <Router AppAssembly="typeof(App).Assembly">
        <Found Context="route"><RouteView RouteData="route" /></Found>
    </Router>
    <script src="_framework/blazor.web.js"></script>
    <script>
        const MESSAGES = ${JSON.stringify(MESSAGES)};
        window.bakuPreview = {
            host: null,
            pending: null,
            attach(host) {
                this.host = host;
                parent.postMessage({ type: MESSAGES.ready }, '*');
                if (this.pending) host.invokeMethodAsync('SetProps', this.pending);
            },
            action(name, args) { parent.postMessage({ type: MESSAGES.action, name, args }, '*'); },
            error(message) { parent.postMessage({ type: MESSAGES.error, message }, '*'); },
        };
        window.addEventListener('message', (e) => {
            if (!e.data || e.data.type !== MESSAGES.props) return;
            const json = JSON.stringify(e.data.props || {});
            bakuPreview.pending = json;
            if (bakuPreview.host) bakuPreview.host.invokeMethodAsync('SetProps', json);
        });
        window.addEventListener('error', (e) => bakuPreview.error(String(e.message)));
    </script>
</body>
</html>
`;
  const imports = `@using Microsoft.AspNetCore.Components
@using Microsoft.AspNetCore.Components.Routing
@using Microsoft.AspNetCore.Components.Web
@using static Microsoft.AspNetCore.Components.Web.RenderMode
@using Microsoft.JSInterop
@using BakuPreview
`;
  const host = `@page "/"
@rendermode InteractiveServer
@implements IDisposable
@inject IJSRuntime JS

@if (Target.Type is null)
{
    <p>Component ${name} not found in ${options.assemblyName}: build its project, then save the file again.</p>
}
else if (error is not null)
{
    <pre style="color:#c0392b;white-space:pre-wrap">@error</pre>
}
else if (parameters is not null)
{
    <ErrorBoundary @key="version">
        <ChildContent>
            <DynamicComponent Type="Target.Type" Parameters="parameters" />
        </ChildContent>
        <ErrorContent Context="failure">
            <pre style="color:#c0392b;white-space:pre-wrap">@failure.Message</pre>
        </ErrorContent>
    </ErrorBoundary>
}

@code {
    private Dictionary<string, object?>? parameters;
    private string? error;
    private int version;
    private DotNetObjectReference<PreviewHost>? self;

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (!firstRender) return;
        self = DotNetObjectReference.Create(this);
        await JS.InvokeVoidAsync("bakuPreview.attach", self);
    }

    /// <summary>The props of Baku's panel (JSON), as the component's parameters.</summary>
    [JSInvokable]
    public async Task SetProps(string json)
    {
        try
        {
            parameters = Target.Parameters(json, this, (action, args) => _ = JS.InvokeVoidAsync("bakuPreview.action", action, args));
            error = null;
        }
        catch (Exception e)
        {
            error = e.Message;
            await JS.InvokeVoidAsync("bakuPreview.error", e.Message);
        }
        version++;
        await InvokeAsync(StateHasChanged);
    }

    public void Dispose() => self?.Dispose();
}
`;
  const target = `using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Components;

namespace BakuPreview;

/// <summary>The component previewed, found in its assembly, and its parameters from JSON.</summary>
internal static class Target
{
    public const string AssemblyName = ${JSON.stringify(options.assemblyName)};
    public const string FullName = ${JSON.stringify(options.typeName)};
    public const string Name = ${JSON.stringify(name)};

    public static readonly Type? Type = Find();

    private static Type? Find()
    {
        Assembly assembly;
        try { assembly = Assembly.Load(AssemblyName); }
        catch (Exception) { return null; }
        var types = assembly.GetTypes().Where(t => typeof(IComponent).IsAssignableFrom(t) && !t.IsAbstract).ToList();
        return types.FirstOrDefault(t => t.FullName == FullName) ?? types.FirstOrDefault(t => t.Name == Name);
    }

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static Dictionary<string, object?> Parameters(string json, object receiver, Action<string, object?[]> report)
    {
        var values = new Dictionary<string, object?>();
        if (Type is null) return values;
        using var document = JsonDocument.Parse(json);
        foreach (var property in Type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (property.GetCustomAttribute<ParameterAttribute>() is null) continue;
            if (!document.RootElement.TryGetProperty(property.Name, out var value)) continue;
            var type = property.PropertyType;
            var name = property.Name;
            if (type == typeof(EventCallback))
                values[name] = EventCallback.Factory.Create(receiver, () => report(name, []));
            else if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(EventCallback<>))
                values[name] = typeof(Target).GetMethod(nameof(Callback), BindingFlags.NonPublic | BindingFlags.Static)!
                    .MakeGenericMethod(type.GetGenericArguments()[0])
                    .Invoke(null, [receiver, name, report]);
            else if (type == typeof(RenderFragment))
            {
                var text = value.ValueKind == JsonValueKind.String ? value.GetString() : value.GetRawText();
                values[name] = (RenderFragment)(builder => builder.AddContent(0, text));
            }
            else if (value.ValueKind != JsonValueKind.Null || !type.IsValueType)
                values[name] = value.Deserialize(type, Json);
        }
        return values;
    }

    private static EventCallback<T> Callback<T>(object receiver, string name, Action<string, object?[]> report) =>
        EventCallback.Factory.Create<T>(receiver, (T argument) => report(name, [argument]));
}
`;
  return [
    { path: at('BakuPreview.csproj'), text: csproj },
    { path: at('Program.cs'), text: program },
    { path: at('App.razor'), text: app },
    { path: at('_Imports.razor'), text: imports },
    { path: at('PreviewHost.razor'), text: host },
    { path: at('Target.cs'), text: target },
  ];
}

/** Address a preview server answers at: Vite (`Local: http://…`) or ASP.NET Core (`Now listening on:`). */
export function viteUrl(line: string): string | null {
  // Colours stripped by the engine; the address alone is kept.
  return (
    /Local:\s+(https?:\/\/[^\s]+)/.exec(line)?.[1] ??
    /Now listening on:\s+(https?:\/\/[^\s]+)/.exec(line)?.[1]?.replace(/\/?$/, '/') ??
    null
  );
}
