// Registry of the pattern templates (issue #55): the built-in ones (`src/templates/patterns/`,
// bundled with the dialog's chunk), the plugins' (`contributes.templates`), the user's (Baku's
// templates folder) and the workspace's (`.baku/templates/`). A template with the id of an
// earlier one replaces it (workspace over user over plugin over built-in). A broken manifest is
// reported with its folder and field, never fatal. Loading is pure over a `TemplateReader`.
import { validateManifest, type ManifestText, type TemplateManifest } from './manifest';
import type { TemplateSourceFiles } from './generate';

export type TemplateSource = 'builtin' | 'plugin' | 'user' | 'workspace';

export interface RegisteredTemplate extends TemplateSourceFiles {
  source: TemplateSource;
  /** Folder of the template (for the problems and the tooltip). */
  origin: string;
  /** Plugin that contributed it. */
  plugin?: string;
}

/** A template that could not be read. */
export interface TemplateProblem {
  source: TemplateSource;
  origin: string;
  message: string;
}

/** Files of one place (workspace, user folder, plugin folder): paths relative to its root. */
export interface TemplateReader {
  /** Entries of a folder; `[]` when it does not exist. */
  list(dir: string): Promise<{ name: string; isDir: boolean }[]>;
  read(path: string): Promise<string>;
}

/** Files of a template folder at most (with its sub-folders), and bytes of each. */
const MAX_FILES = 64;
const MAX_BYTES = 256 * 1024;

async function filesOf(reader: TemplateReader, dir: string, prefix = '', out: string[] = []) {
  for (const entry of await reader.list(dir)) {
    if (out.length >= MAX_FILES) break;
    const name = prefix + entry.name;
    if (entry.isDir) await filesOf(reader, `${dir}/${entry.name}`, `${name}/`, out);
    else out.push(name);
  }
  return out;
}

/** Plugin texts `%key%` in the plugin's locales (`locales[language][key]`). */
function localized(
  text: ManifestText,
  locales: Record<string, Record<string, string>>,
): ManifestText {
  if (typeof text !== 'string' || !/^%[\w.-]+%$/.test(text)) return text;
  const key = text.slice(1, -1);
  const value = (language: string) => locales[language]?.[key];
  return {
    en: value('en') ?? key,
    fr: value('fr') ?? value('en') ?? key,
    sr: value('sr') ?? value('en') ?? key,
  };
}

function localizeManifest(
  manifest: TemplateManifest,
  locales: Record<string, Record<string, string>>,
): TemplateManifest {
  const l = (text: ManifestText) => localized(text, locales);
  return {
    ...manifest,
    title: l(manifest.title),
    description: l(manifest.description),
    parameters: manifest.parameters.map((p) => ({
      ...p,
      title: l(p.title),
      description: p.description && l(p.description),
      options: p.options?.map((o) => ({ ...o, title: l(o.title) })),
    })),
  };
}

/** Reads one template folder (`dir` holds `template.json`). */
export async function loadTemplate(
  reader: TemplateReader,
  dir: string,
  source: TemplateSource,
  options: { plugin?: string; locales?: Record<string, Record<string, string>> } = {},
): Promise<RegisteredTemplate> {
  const names = await filesOf(reader, dir);
  if (!names.includes('template.json')) throw new Error('template.json not found');
  let json: unknown;
  try {
    json = JSON.parse(await reader.read(`${dir}/template.json`));
  } catch (error) {
    throw new Error(`template.json: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  let manifest = validateManifest(json, names);
  if (options.locales) manifest = localizeManifest(manifest, options.locales);
  const files: Record<string, string> = {};
  for (const file of new Set(manifest.files.map((f) => f.template))) {
    const text = await reader.read(`${dir}/${file}`);
    if (text.length > MAX_BYTES) throw new Error(`${file}: larger than 256 KiB`);
    files[file] = text;
  }
  return { manifest, files, source, origin: dir, plugin: options.plugin };
}

/** Reads every template folder of `base` (each sub-folder with a `template.json`). */
export async function loadTemplates(
  reader: TemplateReader,
  base: string,
  source: TemplateSource,
): Promise<{ templates: RegisteredTemplate[]; problems: TemplateProblem[] }> {
  const templates: RegisteredTemplate[] = [];
  const problems: TemplateProblem[] = [];
  let entries: { name: string; isDir: boolean }[];
  try {
    entries = await reader.list(base);
  } catch {
    return { templates, problems };
  }
  for (const entry of entries.filter((e) => e.isDir)) {
    const dir = base ? `${base}/${entry.name}` : entry.name;
    try {
      templates.push(await loadTemplate(reader, dir, source));
    } catch (error) {
      problems.push({ source, origin: dir, message: messageOf(error) });
    }
  }
  return { templates, problems };
}

const messageOf = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === 'object' && error && 'code' in error
      ? `${String((error as { code: unknown }).code)} ${String((error as { subject?: unknown }).subject ?? '')}`.trim()
      : String(error);

export { messageOf as problemMessage };

/** Merges lists in increasing priority: a later template with the same id replaces the earlier. */
export function mergeTemplates(...lists: RegisteredTemplate[][]): RegisteredTemplate[] {
  const byId = new Map<string, RegisteredTemplate>();
  for (const list of lists) for (const t of list) byId.set(t.manifest.id, t);
  return [...byId.values()];
}

// --- Built-in templates: every file of `src/templates/patterns/<language>/<pattern>/`.

let builtin: { templates: RegisteredTemplate[]; problems: TemplateProblem[] } | null = null;

/** Reader over a map of texts (built-ins, tests). */
export function memoryReader(texts: Readonly<Record<string, string>>): TemplateReader {
  return {
    async list(dir) {
      const prefix = dir ? `${dir}/` : '';
      const entries = new Map<string, boolean>();
      for (const path of Object.keys(texts)) {
        if (!path.startsWith(prefix)) continue;
        const [name, ...rest] = path.slice(prefix.length).split('/');
        entries.set(name, rest.length > 0 || entries.get(name) === true);
      }
      return [...entries].map(([name, isDir]) => ({ name, isDir }));
    },
    async read(path) {
      const text = texts[path];
      if (text === undefined) throw new Error(`${path} not found`);
      return text;
    },
  };
}

/** The built-in templates (read once; texts bundled by Vite with `?raw`). */
export async function builtinTemplates() {
  if (builtin) return builtin;
  const raw = import.meta.glob('../../templates/patterns/**/*', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  const texts = Object.fromEntries(
    Object.entries(raw).map(([path, text]) => [
      path.replace(/^.*\/templates\/patterns\//, ''),
      text,
    ]),
  );
  const reader = memoryReader(texts);
  const all = await Promise.all(
    ['csharp', 'typescript'].map((language) => loadTemplates(reader, language, 'builtin')),
  );
  builtin = {
    templates: all.flatMap((a) => a.templates),
    problems: all.flatMap((a) => a.problems),
  };
  return builtin;
}
