// .NET Aspire: the app model of an AppHost project read from its code (`AppHost.cs` or
// `Program.cs`), without building it: each `builder.AddXxx("name")` is a resource (a project of
// the solution, a container, a database, a Node.js app…), and `WithReference` / `WaitFor` link
// them. A reading of the usual shapes of the API, not a C# compiler: what it does not
// understand is left out, never guessed. Pure and tested (appModel.test.ts).

export type ResourceKind =
  | 'project'
  | 'node'
  | 'python'
  | 'container'
  | 'executable'
  | 'database'
  | 'service'
  | 'parameter'
  | 'connection';

export interface AspireResource {
  /** Name given in the code (`"api"`): unique in the app. */
  name: string;
  kind: ResourceKind;
  /** The method that adds it (`AddPostgres`). */
  method: string;
  /** What it runs, for the kinds `service` and `database`: `Postgres`, `Redis`… */
  tech?: string;
  /** `Projects.Contoso_Shop_Api` of `AddProject<Projects.Contoso_Shop_Api>`, without `Projects.`. */
  projectType?: string;
  /** Project file, relative to the AppHost's folder, when given as a path. */
  projectPath?: string;
  /** Image of a container (`AddContainer("n", "image", "tag")`). */
  image?: string;
  /** Folder of a Node.js or Python app, or of a Dockerfile (relative to the AppHost's folder). */
  folder?: string;
  /** The resource it belongs to (`postgres.AddDatabase("db")`). */
  parent?: string;
  /** Resources it references (`WithReference`): connection strings, service discovery. */
  references: string[];
  /** Resources it waits for before starting (`WaitFor`, `WaitForCompletion`). */
  waitsFor: string[];
  /** `WithExternalHttpEndpoints()`. */
  external: boolean;
  /** `WithReplicas(n)`. */
  replicas?: number;
  /** `WithLifetime(ContainerLifetime.Persistent)`: kept running between runs. */
  persistent: boolean;
  /** Ports given in the code (`WithHttpEndpoint(port: 5080)`). */
  ports: number[];
  /** Other options called on it (`WithDataVolume`, `WithPgAdmin`…), in order. */
  options: string[];
  /** 1-based line of the call that adds it. */
  line: number;
}

export interface AppModel {
  resources: AspireResource[];
}

/** Is a project file an Aspire AppHost? (SDK `Aspire.AppHost.Sdk`, `IsAspireHost`, package.) */
export const isAppHost = (projectText: string) =>
  /Aspire\.AppHost\.Sdk|<IsAspireHost>\s*true\s*<\/IsAspireHost>|Include="Aspire\.Hosting\.AppHost"/i.test(
    projectText,
  );

/** The files where an AppHost's model is written, in the order they are looked for. */
export const APP_HOST_FILES = ['AppHost.cs', 'Program.cs'];

const KINDS: [RegExp, ResourceKind][] = [
  [/^Add(Project|CSharpApp)$/, 'project'],
  [/^Add(Npm|Node|JavaScript|Vite|Yarn|Pnpm|Bun)App$/, 'node'],
  [/^Add(Python|Uvicorn)App$|^AddPythonScript$/, 'python'],
  [/^Add(Container|Dockerfile)$/, 'container'],
  [/^AddExecutable$/, 'executable'],
  [/^AddParameter(FromConfiguration)?$/, 'parameter'],
  [/^AddConnectionString$/, 'connection'],
  [/^Add\w*Database$/, 'database'],
];

/** Code with its comments blanked (same offsets, lines kept), strings left as they are. */
function withoutComments(code: string): string {
  let out = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      out += code[i] ?? '';
    } else if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end < 0 ? code.length : end + 2;
      out += code.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else if (c === '"' || c === "'") {
      const verbatim = code[i - 1] === '@';
      let j = i + 1;
      while (j < code.length && code[j] !== c) {
        if (code[j] === '\\' && !verbatim) j++;
        else if (verbatim && code[j] === c && code[j + 1] === c) j++;
        j++;
      }
      out += code.slice(i, j + 1);
      i = j;
    } else out += c;
  }
  return out;
}

/** Top-level statements (split at `;` outside strings and brackets), with their offset. */
function statements(code: string): { text: string; offset: number }[] {
  const out: { text: string; offset: number }[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'") {
      const verbatim = code[i - 1] === '@';
      i++;
      while (i < code.length && code[i] !== c) {
        if (code[i] === '\\' && !verbatim) i++;
        i++;
      }
    } else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if ((c === '{' || c === '}') && depth <= 0) {
      // A block (a method, an `if`): its statements are read on their own. A lambda inside
      // the arguments of a call stays in its statement.
      out.push({ text: code.slice(start, i), offset: start });
      start = i + 1;
      depth = 0;
    } else if (c === ';' && depth <= 0) {
      out.push({ text: code.slice(start, i), offset: start });
      start = i + 1;
    }
  }
  out.push({ text: code.slice(start), offset: start });
  return out.filter((s) => s.text.trim());
}

interface Call {
  name: string;
  generic?: string;
  args: string[];
  offset: number;
}

/** Arguments of a call, split at the top-level commas. */
function splitArgs(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const verbatim = text[i - 1] === '@';
      i++;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\' && !verbatim) i++;
        i++;
      }
    } else if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (text.slice(start).trim()) out.push(text.slice(start).trim());
  return out;
}

/** Reads `head.Call<T>(args).Other(args)…`; the calls it could read, in order. */
function chain(text: string, base: number): { head: string; calls: Call[] } | null {
  const headMatch = /^\s*(?:await\s+)?([A-Za-z_]\w*)/.exec(text);
  if (!headMatch) return null;
  const calls: Call[] = [];
  let i = headMatch[0].length;
  const skip = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  for (;;) {
    skip();
    if (text[i] === '!' || text[i] === '?') i++;
    if (text[i] !== '.') break;
    i++;
    skip();
    const name = /^[A-Za-z_]\w*/.exec(text.slice(i))?.[0];
    if (!name) break;
    const at = i;
    i += name.length;
    skip();
    let generic: string | undefined;
    if (text[i] === '<') {
      let depth = 0;
      const start = i;
      for (; i < text.length; i++) {
        if (text[i] === '<') depth++;
        else if (text[i] === '>' && --depth === 0) break;
      }
      generic = text.slice(start + 1, i).trim();
      i++;
      skip();
    }
    if (text[i] !== '(') {
      // A property (`builder.Configuration`, `x.Resource`): the chain goes on.
      calls.push({ name, generic, args: [], offset: base + at });
      continue;
    }
    let depth = 0;
    const open = i;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === '"' || c === "'") {
        const verbatim = text[i - 1] === '@';
        i++;
        while (i < text.length && text[i] !== c) {
          if (text[i] === '\\' && !verbatim) i++;
          i++;
        }
      } else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    if (i >= text.length) break;
    calls.push({ name, generic, args: splitArgs(text.slice(open + 1, i)), offset: base + at });
    i++;
  }
  return { head: headMatch[1], calls };
}

/** The value of a string literal argument (`"api"`, `name: "api"`, `@"..\Web"`), else null. */
function stringArg(arg: string | undefined): string | null {
  if (!arg) return null;
  const m = /^(?:\w+\s*:\s*)?\$?@?"((?:[^"\\]|\\.|"")*)"$/.exec(arg.trim());
  return m ? m[1].replace(/\\\\/g, '\\').replace(/""/g, '"') : null;
}

/** An argument by its name (`port: 5080`) or position. */
function argument(args: string[], name: string, position: number): string | undefined {
  const named = args.find((a) => new RegExp(`^${name}\\s*:`).test(a));
  if (named) return named.replace(/^\w+\s*:\s*/, '');
  const positional = args.filter((a) => !/^\w+\s*:/.test(a));
  return positional[position];
}

const lineAt = (code: string, offset: number) => code.slice(0, offset).split('\n').length;

/** The app model written in an AppHost's code. */
export function parseAppModel(source: string): AppModel {
  const code = withoutComments(source);
  const resources = new Map<string, AspireResource>();
  /** Variables holding a resource (`var api = builder.AddProject…`). */
  const variables = new Map<string, string>();
  const resolve = (arg: string): string | undefined => {
    const id = /^(?:\w+\s*:\s*)?([A-Za-z_]\w*)/.exec(arg.trim())?.[1];
    return id ? variables.get(id) : undefined;
  };

  for (const statement of statements(code)) {
    let text = statement.text;
    let offset = statement.offset;
    const assignment = /^\s*(?:var|IResourceBuilder<[^=]*>)\s+([A-Za-z_]\w*)\s*=\s*/.exec(text);
    const target = assignment?.[1];
    if (assignment) {
      offset += assignment[0].length;
      text = text.slice(assignment[0].length);
    }
    const read = chain(text, offset);
    if (!read) continue;
    let current = variables.get(read.head);
    for (const call of read.calls) {
      const resource = current ? resources.get(current) : undefined;
      if (/^Add[A-Z]/.test(call.name)) {
        const name = stringArg(argument(call.args, 'name', 0));
        // `AddServiceDefaults()`, `AddAzureProvisioning()`: not a resource.
        if (!name && !call.generic) continue;
        const kind = KINDS.find(([re]) => re.test(call.name))?.[1] ?? 'service';
        const added: AspireResource = {
          name: name ?? call.generic!.replace(/^Projects\./, ''),
          kind,
          method: call.name,
          references: [],
          waitsFor: [],
          external: false,
          persistent: false,
          ports: [],
          options: [],
          line: lineAt(code, call.offset),
        };
        if (kind === 'service' || kind === 'database')
          added.tech = call.name.replace(/^Add/, '') || undefined;
        if (kind === 'project') {
          if (call.generic) added.projectType = call.generic.replace(/^(global::)?Projects\./, '');
          const path = stringArg(argument(call.args, 'projectPath', 1));
          if (path) added.projectPath = path.replace(/\\/g, '/');
        }
        if (call.name === 'AddContainer') {
          const image = stringArg(argument(call.args, 'image', 1));
          const tag = stringArg(argument(call.args, 'tag', 2));
          if (image) added.image = tag ? `${image}:${tag}` : image;
        }
        if (kind === 'node' || kind === 'python' || call.name === 'AddDockerfile') {
          const folder = stringArg(
            argument(call.args, kind === 'python' ? 'appDirectory' : 'workingDirectory', 1),
          );
          const context = stringArg(argument(call.args, 'contextPath', 1));
          if (folder ?? context) added.folder = (folder ?? context)!.replace(/\\/g, '/');
        }
        if (resource) added.parent = resource.name;
        resources.set(added.name, added);
        current = added.name;
        continue;
      }
      if (!resource) continue;
      switch (call.name) {
        case 'WithReference': {
          const ref = call.args[0] && resolve(call.args[0]);
          if (ref && !resource.references.includes(ref)) resource.references.push(ref);
          break;
        }
        case 'WaitFor':
        case 'WaitForCompletion':
        case 'WaitForStart': {
          const ref = call.args[0] && resolve(call.args[0]);
          if (ref && !resource.waitsFor.includes(ref)) resource.waitsFor.push(ref);
          break;
        }
        case 'WithParentRelationship': {
          const ref = call.args[0] && resolve(call.args[0]);
          if (ref) resource.parent = ref;
          break;
        }
        case 'WithExternalHttpEndpoints':
          resource.external = true;
          break;
        case 'WithReplicas': {
          const n = Number(call.args[0]);
          if (Number.isInteger(n)) resource.replicas = n;
          break;
        }
        case 'WithLifetime':
          if (/Persistent/.test(call.args[0] ?? '')) resource.persistent = true;
          break;
        case 'WithHttpEndpoint':
        case 'WithHttpsEndpoint':
        case 'WithEndpoint': {
          const port = Number(argument(call.args, 'port', 0));
          if (Number.isInteger(port) && port > 0) resource.ports.push(port);
          break;
        }
        default:
          if (/^With[A-Z]/.test(call.name) && !resource.options.includes(call.name))
            resource.options.push(call.name);
      }
    }
    if (target && current) variables.set(target, current);
  }
  return { resources: [...resources.values()] };
}

/** `Contoso.Shop.Api` → `Contoso_Shop_Api`: the class Aspire generates in `Projects`. */
export const projectTypeOf = (projectName: string) => projectName.replace(/[^A-Za-z0-9_]/g, '_');

/**
 * The solution project of a project resource (its path, relative to the workspace root):
 * by the generated class name, or by its path relative to the AppHost's folder.
 */
export function projectOfResource(
  resource: AspireResource,
  appHostFolder: string,
  projects: readonly { name: string; path: string }[],
): string | null {
  if (resource.kind !== 'project') return null;
  if (resource.projectType) {
    const type = resource.projectType.toLowerCase();
    const found = projects.find((p) => projectTypeOf(p.name).toLowerCase() === type);
    if (found) return found.path;
  }
  if (resource.projectPath) {
    const parts = [...(appHostFolder ? appHostFolder.split('/') : [])];
    for (const part of resource.projectPath.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    const path = parts.join('/').toLowerCase();
    const found = projects.find((p) => p.path.toLowerCase() === path);
    if (found) return found.path;
  }
  return null;
}

/**
 * Resources in start order: each one after what it waits for and references (the order of
 * the code otherwise); a cycle keeps the order of the code.
 */
export function startOrder(resources: readonly AspireResource[]): AspireResource[] {
  const byName = new Map(resources.map((r) => [r.name, r]));
  const done = new Set<string>();
  const visiting = new Set<string>();
  const out: AspireResource[] = [];
  const visit = (r: AspireResource) => {
    if (done.has(r.name) || visiting.has(r.name)) return;
    visiting.add(r.name);
    for (const dep of [r.parent, ...r.waitsFor, ...r.references]) {
      const d = dep && byName.get(dep);
      if (d) visit(d);
    }
    visiting.delete(r.name);
    done.add(r.name);
    out.push(r);
  };
  resources.forEach(visit);
  return out;
}
