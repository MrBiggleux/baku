// File nesting rules (issue #61) in Visual Studio's `.filenesting.json` format
// (https://learn.microsoft.com/visualstudio/ide/file-nesting-solution-explorer, schema
// https://json.schemastore.org/vs-nesting.json): each provider maps a child to its potential
// parents ("child: collection of potential parents"), applied in the order of the file.
//
// Levels are merged as Visual Studio does: built-in rules (Visual Studio's own level), then the
// solution's `.filenesting.json`, then the project's; `root: true` stops the merge at its level,
// `remove` takes rules of the levels above out. Pure, tested (nesting.test.ts).

/** The six providers of Visual Studio. */
export const PROVIDERS = [
  'extensionToExtension',
  'fileSuffixToExtension',
  'addedExtension',
  'pathSegment',
  'allExtensions',
  'fileToFile',
] as const;
export type ProviderName = (typeof PROVIDERS)[number];

/** Rules of one provider: `child → potential parents`, as written (`add` / `remove`). */
export type ProviderRules = Readonly<Record<string, readonly string[]>>;

/** One provider of a `.filenesting.json`, as written. */
export interface ProviderConfig {
  add?: ProviderRules;
  remove?: ProviderRules | '*';
}

/** A `.filenesting.json` file, as written. */
export interface NestingConfig {
  root?: boolean;
  dependentFileProviders?: {
    add?: Partial<Record<ProviderName, ProviderConfig>>;
    remove?: Partial<Record<ProviderName, ProviderConfig>> | '*';
  };
}

/** One merged provider: its rules in order, names lowercased (matching ignores case). */
export interface Provider {
  kind: ProviderName;
  /** `[child, parents]`; `pathSegment` and `allExtensions` have the single child `.*`. */
  rules: [string, string[]][];
}

/** Merged rules of a folder: the providers in the order they are applied. */
export interface NestingRules {
  providers: Provider[];
}

const isProvider = (name: string): name is ProviderName =>
  (PROVIDERS as readonly string[]).includes(name);

/**
 * Removes `//` and `/* *\/` comments and trailing commas outside strings: Visual Studio reads
 * its settings files with comments.
 */
export function stripJsonComments(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
      out += text.slice(start, ++i);
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/**
 * Reads a `.filenesting.json` (comments and trailing commas allowed); `null` when it is not a
 * JSON object. Unknown providers and malformed rules are left out.
 */
export function parseNestingConfig(text: string): NestingConfig | null {
  let value: unknown;
  try {
    value = JSON.parse(stripJsonComments(text.replace(/^\uFEFF/, '')));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const config: NestingConfig = {};
  if (raw.root === true) config.root = true;
  const dfp = raw.dependentFileProviders;
  if (dfp && typeof dfp === 'object') {
    const section = dfp as Record<string, unknown>;
    config.dependentFileProviders = {};
    const add = providersOf(section.add);
    if (add) config.dependentFileProviders.add = add;
    if (section.remove === '*') config.dependentFileProviders.remove = '*';
    else {
      const remove = providersOf(section.remove);
      if (remove) config.dependentFileProviders.remove = remove;
    }
  }
  return config;
}

function providersOf(value: unknown): Partial<Record<ProviderName, ProviderConfig>> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: Partial<Record<ProviderName, ProviderConfig>> = {};
  // React tip (and JS): object keys keep their insertion order, so the providers keep the
  // order of the file.
  for (const [name, provider] of Object.entries(value as Record<string, unknown>)) {
    if (!isProvider(name) || !provider || typeof provider !== 'object') continue;
    const raw = provider as Record<string, unknown>;
    const config: ProviderConfig = {};
    const add = rulesOf(raw.add);
    if (add) config.add = add;
    if (raw.remove === '*') config.remove = '*';
    else {
      const remove = rulesOf(raw.remove);
      if (remove) config.remove = remove;
    }
    out[name] = config;
  }
  return out;
}

function rulesOf(value: unknown): Record<string, string[]> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [child, parents] of Object.entries(value as Record<string, unknown>))
    out[child] = Array.isArray(parents)
      ? parents.filter((p): p is string => typeof p === 'string')
      : [];
  return out;
}

/** Applies one level on the providers merged so far (in place). */
function applyLevel(providers: Provider[], config: NestingConfig) {
  const section = config.dependentFileProviders;
  if (!section) return;
  if (section.remove === '*') providers.length = 0;
  else if (section.remove)
    for (const name of Object.keys(section.remove)) {
      const index = providers.findIndex((p) => p.kind === name);
      if (index >= 0) providers.splice(index, 1);
    }
  for (const [name, provider] of Object.entries(section.add ?? {}) as [
    ProviderName,
    ProviderConfig,
  ][]) {
    let merged = providers.find((p) => p.kind === name);
    if (!merged) {
      merged = { kind: name, rules: [] };
      providers.push(merged);
    }
    if (provider.remove === '*') merged.rules = [];
    else if (provider.remove)
      for (const [child, parents] of Object.entries(provider.remove)) {
        const key = child.toLowerCase();
        const rule = merged.rules.find(([c]) => c === key);
        if (!rule) continue;
        const gone = new Set(parents.map((p) => p.toLowerCase()));
        rule[1] = gone.size ? rule[1].filter((p) => !gone.has(p)) : [];
        if (!rule[1].length) merged.rules = merged.rules.filter((r) => r !== rule);
      }
    for (const [child, parents] of Object.entries(provider.add ?? {})) {
      const key = child.toLowerCase();
      const lower = parents.map((p) => p.toLowerCase());
      const rule = merged.rules.find(([c]) => c === key);
      if (rule) rule[1] = [...rule[1], ...lower.filter((p) => !rule[1].includes(p))];
      else merged.rules.push([key, lower]);
    }
  }
}

/**
 * Merges the levels, the most general first (built-in, solution, project); the last level
 * marked `root` starts the merge (the ones above it are ignored).
 */
export function mergeNesting(levels: readonly (NestingConfig | null | undefined)[]): NestingRules {
  const present = levels.filter((l): l is NestingConfig => !!l);
  let start = 0;
  present.forEach((level, i) => {
    if (level.root) start = i;
  });
  const providers: Provider[] = [];
  for (const level of present.slice(start)) applyLevel(providers, level);
  return { providers };
}

/**
 * Baku's built-in rules (Visual Studio's and Rider's defaults, issue #61), in the same format:
 * a `.filenesting.json` of the solution or of a project is merged over them.
 */
export const BUILTIN_NESTING: NestingConfig = {
  root: true,
  dependentFileProviders: {
    add: {
      fileToFile: {
        add: {
          'package-lock.json': ['package.json'],
          'npm-shrinkwrap.json': ['package.json'],
          'yarn.lock': ['package.json'],
          'pnpm-lock.yaml': ['package.json'],
          '.npmrc': ['package.json'],
          '.yarnrc': ['package.json'],
          '.yarnrc.yml': ['package.json'],
          '.bowerrc': ['bower.json'],
        },
      },
      fileSuffixToExtension: {
        add: {
          // Web Forms: the designer file under the page, next to its code-behind.
          '.aspx.designer.cs': ['.aspx'],
          '.ascx.designer.cs': ['.ascx'],
          '.master.designer.cs': ['.master'],
          '.aspx.designer.vb': ['.aspx'],
          // Angular: templates, styles and tests under their class.
          '.component.html': ['.component.ts'],
          '.component.css': ['.component.ts'],
          '.component.scss': ['.component.ts'],
          '.component.sass': ['.component.ts'],
          '.component.less': ['.component.ts'],
          '.component.spec.ts': ['.component.ts'],
          '.service.spec.ts': ['.service.ts'],
          '.pipe.spec.ts': ['.pipe.ts'],
          '.directive.spec.ts': ['.directive.ts'],
          '.guard.spec.ts': ['.guard.ts'],
          '.resolver.spec.ts': ['.resolver.ts'],
          '.interceptor.spec.ts': ['.interceptor.ts'],
          '-vsdoc.js': ['.js'],
        },
      },
      extensionToExtension: {
        add: {
          '.designer.cs': ['.resx', '.settings'],
          '.designer.vb': ['.resx', '.settings'],
          '.js.map': ['.ts', '.tsx'],
          '.d.ts': ['.ts'],
          '.js': ['.ts', '.tsx', '.coffee'],
          '.jsx': ['.tsx'],
          '.css': ['.scss', '.sass', '.less', '.styl'],
          '.css.map': ['.scss', '.sass', '.less'],
          '.svgz': ['.svg'],
        },
      },
      // `X.xaml.cs`, `X.cshtml.cs`, `X.razor.cs|css|js`, `X.aspx.cs`, `X.css.map`…
      addedExtension: {},
      // `X.fr.resx`, `appsettings.Development.json`, `Web.Release.config`, `X.min.js`,
      // `tsconfig.app.json`, `Form1.Designer.cs`…
      pathSegment: {
        add: {
          '.*': ['.resx', '.json', '.config', '.js', '.css', '.html', '.htm', '.cs', '.vb'],
        },
      },
      // `X.tt` → its generated file, whatever its extension.
      allExtensions: { add: { '.*': ['.tt'] } },
    },
  },
};
