// Live component preview of each main tab (lib/preview/harness.ts): the component of the
// file being edited, its props (JSON, edited in the panel and sent to the page without
// reloading), the page Baku writes in the project and the project's own Vite serving it in an
// Output channel (its address read from Vite's output), the actions the component called.
import { create } from 'zustand';
import { backend, inDemo } from '../lib/backend';
import {
  angularHarness,
  BLAZOR_HARNESS,
  blazorHarness,
  angularJsComponents,
  angularJsHarness,
  componentsOf,
  frameworkOf,
  HARNESS_FOLDER,
  reactHarness,
  viteUrl,
  type HarnessFile,
  type PreviewComponent,
  type PreviewFramework,
} from '../lib/preview/harness';
import { onDisk } from '../lib/locations';
import { joinPath as relativePath, parseCompilerConfig, stylesheetLinks } from '../lib/styles';
import { joinPath } from '../lib/tasks';
import { useOutput } from './output';
import { useWorkspace } from './workspace';

export const PREVIEW_CHANNEL = 'preview';

export interface PreviewAction {
  at: number;
  name: string;
  args: unknown[];
}

export interface TabPreview {
  /** The file followed (the active editor's, while it is a component). */
  file: string | null;
  framework: PreviewFramework | null;
  components: PreviewComponent[];
  component: string | null;
  /** Props as typed (JSON), by component. */
  props: Record<string, string>;
  status: 'idle' | 'starting' | 'running';
  /** Address of the page once Vite serves it. */
  url: string | null;
  /** What runs: framework and project folder, to restart on a change. */
  serving: string | null;
  /** A start failure: `{ code, subject?, detail? }` translated by the panel. */
  error: unknown;
  /** Revision of the page: a new harness reloads the frame. */
  revision: number;
  actions: PreviewAction[];
  /** Errors reported by the page (render, script). */
  pageErrors: string[];
}

const EMPTY: TabPreview = {
  file: null,
  framework: null,
  components: [],
  component: null,
  props: {},
  status: 'idle',
  url: null,
  serving: null,
  error: null,
  revision: 0,
  actions: [],
  pageErrors: [],
};

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace ?? null;
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

async function exists(root: string, path: string) {
  return backend
    .readFile(...onDisk(root, path))
    .then(() => true)
    .catch(() => false);
}

async function readText(root: string, path: string) {
  return backend
    .readFile(...onDisk(root, path))
    .then((f) => f.text)
    .catch(() => null);
}

/** The nearest folder above `file` holding one of `names` (relative to the root), else null. */
async function nearest(root: string, file: string, names: string[]): Promise<string | null> {
  let folder = folderOf(file);
  for (;;) {
    for (const name of names)
      if (await exists(root, folder ? `${folder}/${name}` : name)) return folder;
    if (!folder) return null;
    folder = folderOf(folder);
  }
}

/** The nearest `.csproj` above `file` (relative to the root), else null. */
async function nearestProject(root: string, file: string): Promise<string | null> {
  let folder = folderOf(file);
  for (;;) {
    const entries = await backend.listFiles(root, folder, [], true).catch(() => []);
    const project = entries.find((e) => !e.isDir && /\.csproj$/i.test(e.name));
    if (project) return project.path;
    if (!folder) return null;
    folder = folderOf(folder);
  }
}

const within = (project: string, path: string) => (project ? path.slice(project.length + 1) : path);
const port = () => 5199;

interface PreviewState {
  tabs: Record<string, TabPreview>;
  of(tabId: string): TabPreview;
  /** Follows the active editor's file (its text read by the panel). */
  follow(tabId: string, path: string, text: string): void;
  select(tabId: string, component: string): void;
  setProps(tabId: string, text: string): void;
  /** Writes the page and starts (or reuses) Vite for the followed component. */
  start(tabId: string): Promise<void>;
  stop(tabId: string): void;
  /** A message of the page (ready, action, error). */
  receive(
    tabId: string,
    data: { type?: string; name?: string; args?: unknown[]; message?: string },
  ): void;
  clearActions(tabId: string): void;
}

export const usePreview = create<PreviewState>()((set, get) => {
  const update = (tabId: string, change: (p: TabPreview) => Partial<TabPreview>) =>
    set((s) => ({
      tabs: {
        ...s.tabs,
        [tabId]: { ...(s.tabs[tabId] ?? EMPTY), ...change(s.tabs[tabId] ?? EMPTY) },
      },
    }));

  /** The page of the followed component and how to serve it. */
  async function plan(tabId: string): Promise<{
    files: HarnessFile[];
    /** Folder the files and Vite are relative to (workspace-relative). */
    base: string;
    args: string[];
    program: string;
    page: string;
    serving: string;
    /** Output channel's title; Vite by default. */
    label?: string;
    env?: Record<string, string>;
  }> {
    const workspace = workspaceOf(tabId)!;
    const root = workspace.root;
    const state = get().of(tabId);
    const file = state.file!;
    const component =
      state.components.find((c) => c.name === state.component) ?? state.components[0];
    if (!component) throw { code: 'preview-no-component', subject: file };
    if (state.framework === 'blazor') {
      // The component's project: the nearest `.csproj` above the file.
      const csproj = await nearestProject(root, file);
      if (!csproj) throw { code: 'preview-no-project', subject: file };
      const text = (await readText(root, csproj)) ?? '';
      const property = (name: string) =>
        new RegExp(`<${name}>\\s*([^<]+?)\\s*</${name}>`).exec(text)?.[1] ?? null;
      const stem = (csproj.split('/').pop() ?? csproj).replace(/\.csproj$/i, '');
      const frameworks = (property('TargetFramework') ?? property('TargetFrameworks') ?? '').split(
        ';',
      );
      const major = Math.max(
        8,
        ...frameworks.map((f) => Number(/^net(\d+)\./.exec(f.trim())?.[1] ?? 0)),
      );
      // The namespace `@namespace` sets, else the project's root namespace and the folders.
      const folders = folderOf(file)
        .slice(folderOf(csproj).length)
        .split('/')
        .filter(Boolean)
        .map((f) => f.replace(/[^\w]/g, '_'));
      const namespace =
        component.exportName ||
        [property('RootNamespace') ?? stem.replace(/[^\w.]/g, '_'), ...folders].join('.');
      const typeName = `${namespace}.${component.name}`;
      return {
        files: blazorHarness({
          project: csproj,
          assemblyName: property('AssemblyName') ?? stem,
          typeName,
          targetFramework: `net${major}.0`,
        }),
        base: '',
        program: 'dotnet',
        args: [
          'watch',
          '--project',
          `${BLAZOR_HARNESS}/BakuPreview.csproj`,
          '--non-interactive',
          'run',
        ],
        page: '',
        // Another component: the host restarts (its target is compiled in).
        serving: `blazor:${typeName}`,
        label: 'Preview (dotnet watch)',
        env: {
          ASPNETCORE_URLS: `http://localhost:${port()}`,
          // Static web assets (a library's styles, scoped CSS) are served in Development only.
          ASPNETCORE_ENVIRONMENT: 'Development',
          DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER: '1',
          // No refresh script injected: the panel reloads the frame itself.
          DOTNET_WATCH_SUPPRESS_BROWSER_REFRESH: '1',
        },
      };
    }
    if (state.framework === 'angularjs') {
      const text = (await readText(root, file)) ?? '';
      const definition = angularJsComponents(text).find((c) => c.name === component.name);
      if (!definition) throw { code: 'preview-no-component', subject: file };
      const web =
        (await nearest(root, file, ['Web.config', 'web.config', 'index.html', 'package.json'])) ??
        '';
      const angular = await backend
        .findFiles([root], 'angular.js', 40)
        .then((r) =>
          r.matches
            .map((m) => m.path)
            .filter((p) => /(^|\/)angular(\.min)?\.js$/.test(p))
            .sort(
              (a, b) =>
                Number(a.includes('.min.')) - Number(b.includes('.min.')) || a.length - b.length,
            ),
        )
        .catch(() => [] as string[]);
      if (!angular.length) throw { code: 'preview-no-angularjs', subject: file };
      const scripts = await moduleScripts(tabId, definition.module, web);
      const styles = await siteStyles(root, web);
      return {
        files: angularJsHarness({
          component: definition,
          angular: angular[0],
          scripts,
          base: web,
          styles,
        }),
        base: '',
        program: 'npx',
        args: [
          '--yes',
          'vite@6',
          '.',
          '--config',
          '.baku/preview/angularjs/vite.config.mjs',
          '--port',
          String(port()),
          '--clearScreen',
          'false',
        ],
        page: '.baku/preview/angularjs/index.html',
        serving: `angularjs:`,
      };
    }
    const project = await nearest(root, file, ['package.json']);
    if (project === null) throw { code: 'preview-no-project', subject: file };
    const rel = (path: string) => (project ? `${project}/${path}` : path);
    const has = (path: string) => exists(root, rel(path));
    // Global sheets: CSS, and Sass / Less when their compiler is installed (Vite compiles them).
    const sass =
      (await has('node_modules/sass/package.json')) ||
      (await has('node_modules/sass-embedded/package.json'));
    const less = await has('node_modules/less/package.json');
    const styles: string[] = [];
    for (const name of ['src/index', 'src/styles', 'src/global'])
      for (const ext of ['css', ...(sass ? ['scss', 'sass'] : []), ...(less ? ['less'] : [])])
        if (await has(`${name}.${ext}`)) styles.push(`${name}.${ext}`);
    if (state.framework === 'angular') {
      if (!(await has('node_modules/@analogjs/vite-plugin-angular/package.json')))
        throw { code: 'preview-no-analog', subject: project || workspace.name };
      const tsconfig = (await has('tsconfig.app.json')) ? 'tsconfig.app.json' : 'tsconfig.json';
      return {
        files: angularHarness({
          file: within(project, file),
          exportName: component.exportName,
          styles,
          tsconfig: joinPath(root, rel(tsconfig)),
        }),
        base: project,
        program: 'npx',
        args: [
          'vite',
          `${HARNESS_FOLDER}/angular`,
          '--config',
          `${HARNESS_FOLDER}/angular/vite.config.mjs`,
          '--port',
          String(port()),
          '--clearScreen',
          'false',
        ],
        page: '',
        serving: `angular:${project}`,
      };
    }
    if (!(await has('node_modules/vite/package.json')))
      throw { code: 'preview-no-vite', subject: project || workspace.name };
    let config: string | null = null;
    for (const name of ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs'])
      if (await has(name)) {
        config = name;
        break;
      }
    const wrapper = (await has('src/baku.preview.tsx'))
      ? 'src/baku.preview.tsx'
      : (await has('src/baku.preview.jsx'))
        ? 'src/baku.preview.jsx'
        : undefined;
    return {
      files: reactHarness({
        file: within(project, file),
        exportName: component.exportName,
        styles,
        wrapper,
      }),
      base: project,
      program: 'npx',
      args: [
        'vite',
        `${HARNESS_FOLDER}/react`,
        ...(config ? ['--config', config] : []),
        '--port',
        String(port()),
        '--clearScreen',
        'false',
      ],
      page: '',
      serving: `react:${project}`,
    };
  }

  /**
   * The style sheets of an AngularJS site: those its page links (`index.html`, else the MVC
   * layout), a Sass / Less source replaced by the CSS its compilerconfig.json gives (Web
   * Compiler: compiled on save by Baku, store/styleCompile.ts), and the other compiled sheets.
   */
  async function siteStyles(root: string, web: string): Promise<string[]> {
    const compiled = parseCompilerConfig(
      (await readText(root, relativePath(web, 'compilerconfig.json'))) ?? '[]',
      relativePath(web, 'compilerconfig.json'),
    );
    let linked: string[] = [];
    for (const page of ['index.html', 'Views/Shared/_Layout.cshtml', 'Default.aspx']) {
      const path = relativePath(web, page);
      const html = await readText(root, path);
      if (html !== null) {
        linked = stylesheetLinks(html, path, web);
        break;
      }
    }
    const sheets = [
      ...linked.map((s) => compiled.find((e) => e.input === s)?.output ?? s),
      ...compiled.map((e) => e.output),
    ].filter((s, i, all) => /\.css$/i.test(s) && all.indexOf(s) === i);
    const found: string[] = [];
    for (const sheet of sheets) if (await exists(root, sheet)) found.push(sheet);
    return found;
  }

  /** The scripts registering things in an AngularJS module (its definition first). */
  async function moduleScripts(tabId: string, module: string, web: string): Promise<string[]> {
    const workspace = workspaceOf(tabId)!;
    const escaped = module.replace(/[.$]/g, '\\$&');
    const found = new Map<string, boolean>();
    await new Promise<void>((resolve) => {
      void backend
        .startSearch(
          workspace.root,
          {
            query: `angular\\s*\\.\\s*module\\(\\s*['"]${escaped}['"]\\s*(,)?`,
            regex: true,
            caseSensitive: true,
            wholeWord: false,
            include: [web ? `${web}/**/*.js` : '**/*.js'],
            exclude: ['**/node_modules/**', '**/*.min.js', '**/bin/**', '**/obj/**', '.baku/**'],
            includeIgnored: false,
          },
          (update) => {
            if ('files' in update)
              for (const f of update.files)
                found.set(
                  f.path,
                  (found.get(f.path) ?? false) ||
                    f.matches.some((m) => /,\s*\[?/.test(m.text.slice(m.start))),
                );
            else resolve();
          },
        )
        .catch(() => resolve());
    });
    return [...found.entries()]
      .sort(([a, da], [b, db]) => Number(db) - Number(da) || a.localeCompare(b))
      .map(([p]) => p);
  }

  return {
    tabs: {},
    of: (tabId) => get().tabs[tabId] ?? EMPTY,

    follow(tabId, path, text) {
      const framework = frameworkOf(path, text);
      if (!framework) return;
      const components = componentsOf(framework, text, path);
      update(tabId, (p) => {
        const component = components.some((c) => c.name === p.component)
          ? p.component
          : (components[0]?.name ?? null);
        // First props of each component: its props prefilled from its type.
        const props = { ...p.props };
        for (const c of components)
          if (!(c.name in props)) props[c.name] = JSON.stringify(c.props, null, 2);
        const fileChanged = p.file !== path;
        return {
          file: path,
          framework,
          components,
          component,
          props,
          ...(fileChanged ? { actions: [], pageErrors: [] } : {}),
        };
      });
    },

    select(tabId, component) {
      update(tabId, () => ({ component, pageErrors: [] }));
      if (get().of(tabId).status !== 'idle') void get().start(tabId);
    },

    setProps: (tabId, text) =>
      update(tabId, (p) => (p.component ? { props: { ...p.props, [p.component]: text } } : {})),

    async start(tabId) {
      const workspace = workspaceOf(tabId);
      const state = get().of(tabId);
      if (!workspace || !state.file) return;
      update(tabId, () => ({ error: null, pageErrors: [] }));
      // The demo engine has no Vite: the panel draws a simulated page.
      if (inDemo) {
        update(tabId, (p) => ({ status: 'running', url: 'about:blank', revision: p.revision + 1 }));
        return;
      }
      let planned: Awaited<ReturnType<typeof plan>>;
      try {
        planned = await plan(tabId);
      } catch (error) {
        update(tabId, () => ({ error, status: 'idle' }));
        return;
      }
      for (const file of planned.files) {
        const path = planned.base ? `${planned.base}/${file.path}` : file.path;
        await backend
          .createFile(workspace.root, path, file.text)
          .catch(() => backend.writeFile(workspace.root, path, file.text));
      }
      const current = get().of(tabId);
      // Vite already serves this project: the new page is picked up by a reload.
      if (current.status !== 'idle' && current.serving === planned.serving) {
        update(tabId, (p) => ({ revision: p.revision + 1 }));
        return;
      }
      useOutput.getState().stop(tabId, PREVIEW_CHANNEL);
      update(tabId, () => ({ status: 'starting', url: null, serving: planned.serving }));
      const cwd = planned.base ? joinPath(workspace.root, planned.base) : workspace.root;
      const page = planned.page;
      const error = await useOutput.getState().run({
        tabId,
        key: PREVIEW_CHANNEL,
        kind: 'task',
        label: planned.label ?? 'Preview (Vite)',
        cwd,
        start: () =>
          backend.startProcess(tabId, {
            program: planned.program,
            args: planned.args,
            cwd,
            env: { BROWSER: 'none', FORCE_COLOR: '0', ...planned.env },
          }),
        onEntries(entries) {
          if (get().of(tabId).url) return;
          for (const entry of entries) {
            const url = viteUrl(entry.text);
            if (url) {
              update(tabId, (p) => ({
                url: url + page,
                status: 'running',
                revision: p.revision + 1,
              }));
              return;
            }
          }
        },
        onExit: () => update(tabId, () => ({ status: 'idle', url: null, serving: null })),
      });
      if (error) update(tabId, () => ({ status: 'idle', error, serving: null }));
    },

    stop(tabId) {
      useOutput.getState().stop(tabId, PREVIEW_CHANNEL);
      update(tabId, () => ({ status: 'idle', url: null, serving: null }));
    },

    receive(tabId, data) {
      if (data.type === 'baku-preview-action' && data.name)
        update(tabId, (p) => ({
          actions: [
            { at: Date.now(), name: data.name!, args: data.args ?? [] },
            ...p.actions,
          ].slice(0, 30),
        }));
      else if (data.type === 'baku-preview-error' && data.message)
        update(tabId, (p) => ({ pageErrors: [...p.pageErrors, data.message!].slice(-5) }));
    },

    clearActions: (tabId) => update(tabId, () => ({ actions: [] })),
  };
});

/** The demo engine has no Vite: the panel draws a simulated page. */
export const previewSimulated = inDemo;
