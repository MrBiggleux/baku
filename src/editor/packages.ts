// Package versions where they are written (lib/packages/): the `<PackageReference>` /
// `<PackageVersion>` of the project files and Directory.Packages.props, the dependencies of a
// package.json. Each reference gets
// - a hint at the end of its line: the update (`↑ 4.0.2`), a vulnerability, a deprecation;
// - markers (vulnerable: warning; deprecated or a version that does not exist: information);
// - a hover: latest stable and prerelease, advisories with their links, the alternative package;
// - "Update to …" as a quick fix (npm keeps the `^` / `~` written), and every package at once;
// - completion of the package names (the feeds' search) and of their versions.
// NuGet through the workspace host (its configured sources), npm through the engine (the
// registries of the `.npmrc` files). Answers are kept for the session, per tab; nothing is
// asked on a keystroke (the references are read again 800 ms after the last edit).
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import { compareVersions } from '../lib/npm/packages';
import type { NugetPackageMetadata } from '../lib/nuget/types';
import { npmAdvice, nugetAdvice, type VersionAdvice } from '../lib/packages/advice';
import {
  findNpmDependencies,
  findNugetReferences,
  packageFileKind,
  referenceAt,
  type PackageRef,
} from '../lib/packages/references';
import type { NpmAdvisory, NpmVersions } from '../lib/types';
import { nugetCall, nugetContext } from '../store/nuget';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

const OWNER = 'baku-packages';
const DELAY = 800;
const MAX_TEXT = 500_000;
const MAX_VERSIONS = 60;
/** Space between the code and the hint. */
const EM_SPACE = '\u2003';

const tabOf = (model: monaco.editor.ITextModel) => ({
  tabId: model.uri.authority,
  path: model.uri.path.replace(/^\//, ''),
});
const folderOf = (location: string) =>
  location.includes('/') ? location.slice(0, location.lastIndexOf('/')) : '';

/* The references of a document. */

const parsed = new WeakMap<monaco.editor.ITextModel, { version: number; refs: PackageRef[] }>();

function refsOf(model: monaco.editor.ITextModel): PackageRef[] {
  const known = parsed.get(model);
  if (known && known.version === model.getVersionId()) return known.refs;
  const text = model.getValue();
  const kind = packageFileKind(model.uri.path);
  const refs =
    !kind || text.length > MAX_TEXT
      ? []
      : kind === 'nuget'
        ? findNugetReferences(text)
        : findNpmDependencies(text);
  parsed.set(model, { version: model.getVersionId(), refs });
  return refs;
}

/* The feeds, kept per tab. */

/** NuGet metadata by `tab\nid\nversion` (the states of that version included). */
const nugetCache = new Map<string, Promise<NugetPackageMetadata | null>>();
/** npm versions by `tab\nfolder\nname`. */
const npmCache = new Map<string, Promise<NpmVersions | null>>();
/** npm advisories by `tab\nfolder\nname@version` (those that may concern that version). */
const advisoryCache = new Map<string, Promise<NpmAdvisory[]>>();
const keyOf = (...parts: string[]) => parts.join('\n');

/** The NuGet metadata of references, asked in one call for those not known yet. */
function nugetMetadata(tabId: string, refs: readonly PackageRef[]) {
  const context = nugetContext(tabId);
  if (!context) return refs.map(() => Promise.resolve(null));
  const missing = new Map<string, { id: string; versions: Set<string> }>();
  const resolvers = new Map<string, (meta: NugetPackageMetadata | null) => void>();
  const promises = refs.map((ref) => {
    const key = keyOf(tabId, ref.name.toLowerCase(), ref.version ?? '');
    let promise = nugetCache.get(key);
    if (!promise) {
      promise = new Promise((resolve) => resolvers.set(key, resolve));
      nugetCache.set(key, promise);
      const id = ref.name.toLowerCase();
      const entry = missing.get(id) ?? { id: ref.name, versions: new Set<string>() };
      if (ref.version) entry.versions.add(ref.version);
      missing.set(id, entry);
    }
    return promise;
  });
  if (missing.size) {
    const packages = [...missing.values()].map((m) => ({ id: m.id, versions: [...m.versions] }));
    nugetCall(tabId, context.workspace, 'nuget/metadata', { root: context.root, packages })
      .then(
        (answer) => {
          for (const [key, resolve] of resolvers) {
            const id = key.split('\n')[1];
            resolve(answer.packages.find((p) => p.id.toLowerCase() === id) ?? null);
          }
        },
        () => {
          // A host that failed (no SDK, offline): asked again next time.
          for (const [key, resolve] of resolvers) {
            nugetCache.delete(key);
            resolve(null);
          }
        },
      )
      .catch(() => {});
  }
  return promises;
}

/** The folder of a package.json, on disk (for its `.npmrc` registries). */
function npmFolder(tabId: string, path: string): string | null {
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
  if (!root) return null;
  const [base, relative] = onDisk(root, folderOf(path));
  return relative ? `${base.replace(/[\\/]$/, '')}/${relative}` : base;
}

function npmMetadata(tabId: string, folder: string, names: readonly string[]) {
  const missing: string[] = [];
  const resolvers = new Map<string, (meta: NpmVersions | null) => void>();
  const promises = names.map((name) => {
    const key = keyOf(tabId, folder, name);
    let promise = npmCache.get(key);
    if (!promise) {
      promise = new Promise((resolve) => resolvers.set(name, resolve));
      npmCache.set(key, promise);
      missing.push(name);
    }
    return promise;
  });
  if (missing.length)
    backend.npmMetadata(folder, [...new Set(missing)]).then(
      (answer) => {
        for (const [name, resolve] of resolvers)
          resolve(answer.find((m) => m.name === name) ?? null);
      },
      () => {
        for (const [name, resolve] of resolvers) {
          npmCache.delete(keyOf(tabId, folder, name));
          resolve(null);
        }
      },
    );
  return promises;
}

function npmAdvisories(
  tabId: string,
  folder: string,
  asked: readonly { name: string; version: string }[],
) {
  const missing: Record<string, string[]> = {};
  const resolvers = new Map<string, { name: string; resolve: (list: NpmAdvisory[]) => void }>();
  const promises = asked.map(({ name, version }) => {
    const key = keyOf(tabId, folder, `${name}@${version}`);
    let promise = advisoryCache.get(key);
    if (!promise) {
      promise = new Promise((resolve) => resolvers.set(key, { name, resolve }));
      advisoryCache.set(key, promise);
      (missing[name] ??= []).push(version);
    }
    return promise;
  });
  if (Object.keys(missing).length)
    backend.npmAdvisories(folder, missing).then(
      (answer) => {
        for (const { name, resolve } of resolvers.values()) resolve(answer[name] ?? []);
      },
      () => {
        for (const [key, { resolve }] of resolvers) {
          advisoryCache.delete(key);
          resolve([]);
        }
      },
    );
  return promises;
}

/* Advice. */

interface Advised {
  ref: PackageRef;
  advice: VersionAdvice;
  /** The feeds do not know the package. */
  notFound: boolean;
  nuget?: NugetPackageMetadata;
  npm?: NpmVersions;
}

/** What the feeds say about references (`null` for one they could not answer). */
async function advise(
  model: monaco.editor.ITextModel,
  refs: readonly PackageRef[],
): Promise<(Advised | null)[]> {
  const { tabId, path } = tabOf(model);
  if (packageFileKind(model.uri.path) === 'nuget') {
    const metas = await Promise.all(nugetMetadata(tabId, refs));
    return refs.map((ref, k) => {
      const meta = metas[k];
      if (!meta) return null;
      const notFound = !!meta.error && !meta.versions.length;
      return { ref, advice: nugetAdvice(meta, ref.version), notFound, nuget: meta };
    });
  }
  const folder = npmFolder(tabId, path);
  if (!folder) return refs.map(() => null);
  const metas = await Promise.all(
    npmMetadata(
      tabId,
      folder,
      refs.map((r) => r.name),
    ),
  );
  // The advisories of the version each range resolves to.
  const first = refs.map((ref, k) => {
    const meta = metas[k];
    return meta && !meta.error ? npmAdvice(meta, ref.version ?? '') : null;
  });
  const asked = refs
    .map((ref, k) => ({ name: ref.name, version: first[k]?.resolved ?? '' }))
    .filter((a) => a.version);
  const lists = await Promise.all(npmAdvisories(tabId, folder, asked));
  const byName = new Map(asked.map((a, k) => [a.name, lists[k]]));
  return refs.map((ref, k) => {
    const meta = metas[k];
    if (!meta) return null;
    if (meta.error)
      return {
        ref,
        advice: { resolved: null, vulnerabilities: [], unknown: false },
        notFound: true,
        npm: meta,
      };
    return {
      ref,
      advice: npmAdvice(meta, ref.version ?? '', byName.get(ref.name) ?? []),
      notFound: false,
      npm: meta,
    };
  });
}

/* Hints and markers. */

const decorations = new WeakMap<monaco.editor.ITextModel, string[]>();
const timers = new WeakMap<monaco.editor.ITextModel, number>();
/** Last advice shown, for the code actions (by model). */
const shown = new WeakMap<monaco.editor.ITextModel, { version: number; advised: Advised[] }>();

function rangeOf(model: monaco.editor.ITextModel, start: number, end: number) {
  const a = model.getPositionAt(start);
  const b = model.getPositionAt(end);
  return new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
}

const SEVERITY_ORDER = ['low', 'moderate', 'high', 'critical'];

function hintOf(a: Advised): { text: string; className: string } | null {
  const parts: string[] = [];
  let className = 'pkg-hint';
  const worst = a.advice.vulnerabilities[0];
  if (worst) {
    parts.push(`⚠ ${t(`assist.packages.severity.${worst.severity}` as never)}`);
    className = 'pkg-hint pkg-hint-vulnerable';
  }
  if (a.advice.deprecated !== undefined) {
    parts.push(`⊘ ${t('assist.packages.deprecatedShort')}`);
    if (!worst) className = 'pkg-hint pkg-hint-deprecated';
  }
  if (a.advice.unknown) {
    parts.push(`? ${t('assist.packages.unknownShort')}`);
    if (!worst) className = 'pkg-hint pkg-hint-deprecated';
  }
  if (a.advice.update) parts.push(`↑ ${a.advice.update}`);
  return parts.length ? { text: parts.join('  ·  '), className } : null;
}

function markersOf(model: monaco.editor.ITextModel, advised: Advised[]) {
  const markers: monaco.editor.IMarkerData[] = [];
  const source = t('assist.packages.source');
  for (const a of advised) {
    const { ref, advice } = a;
    const versionRange =
      ref.version !== null
        ? rangeOf(model, ref.versionStart, ref.versionEnd)
        : rangeOf(model, ref.nameStart, ref.nameEnd);
    if (a.notFound) {
      markers.push({
        severity: monaco.MarkerSeverity.Info,
        message: t('assist.packages.notFound', { name: ref.name }),
        source,
        ...rangeOf(model, ref.nameStart, ref.nameEnd),
      });
      continue;
    }
    if (advice.vulnerabilities.length) {
      const worst = advice.vulnerabilities[0].severity;
      markers.push({
        severity:
          SEVERITY_ORDER.indexOf(worst) >= 2
            ? monaco.MarkerSeverity.Warning
            : monaco.MarkerSeverity.Info,
        message: t('assist.packages.vulnerable', {
          name: ref.name,
          version: advice.resolved ?? ref.version ?? '',
          count: advice.vulnerabilities.length,
          severity: t(`assist.packages.severity.${worst}` as never),
        }),
        source,
        code: 'vulnerable',
        ...versionRange,
      });
    }
    if (advice.deprecated !== undefined)
      markers.push({
        severity: monaco.MarkerSeverity.Info,
        message: t('assist.packages.deprecated', {
          name: ref.name,
          reason: advice.deprecated || '—',
        }),
        source,
        code: 'deprecated',
        tags: [monaco.MarkerTag.Deprecated],
        ...versionRange,
      });
    if (advice.unknown)
      markers.push({
        severity: monaco.MarkerSeverity.Warning,
        message: t('assist.packages.unknown', { name: ref.name, version: ref.version ?? '' }),
        source,
        code: 'unknown-version',
        ...versionRange,
      });
  }
  return markers;
}

async function refresh(model: monaco.editor.ITextModel) {
  const version = model.getVersionId();
  const refs = refsOf(model).filter((r) => r.name);
  const advised = (await advise(model, refs)).filter((a): a is Advised => !!a);
  if (model.isDisposed() || model.getVersionId() !== version) return;
  shown.set(model, { version, advised });
  const list: monaco.editor.IModelDeltaDecoration[] = [];
  for (const a of advised) {
    // A peer dependency names what the host must have: no update proposed at the line's end.
    if (a.ref.section === 'peerDependencies') continue;
    const hint = hintOf(a);
    if (!hint) continue;
    const line = model.getPositionAt(a.ref.versionEnd).lineNumber;
    const column = model.getLineMaxColumn(line);
    list.push({
      range: new monaco.Range(line, column, line, column),
      options: {
        after: { content: `${EM_SPACE}${hint.text}`, inlineClassName: hint.className },
        showIfCollapsed: true,
      },
    });
  }
  decorations.set(model, model.deltaDecorations(decorations.get(model) ?? [], list));
  monaco.editor.setModelMarkers(model, OWNER, markersOf(model, advised));
}

function schedule(model: monaco.editor.ITextModel, delay = DELAY) {
  window.clearTimeout(timers.get(model));
  timers.set(
    model,
    window.setTimeout(() => {
      if (!model.isDisposed()) void refresh(model);
    }, delay),
  );
}

function follow(model: monaco.editor.ITextModel) {
  if (!packageFileKind(model.uri.path) || model.uri.scheme !== 'baku') return;
  // The hints of the old text are wrong as soon as it changes: they wait for the next answer.
  model.onDidChangeContent(() => {
    const ids = decorations.get(model);
    if (ids?.length) decorations.set(model, model.deltaDecorations(ids, []));
    schedule(model);
  });
  schedule(model, 300);
}
monaco.editor.getModels().forEach(follow);
monaco.editor.onDidCreateModel(follow);

/* Updates. */

/** The edit writing a new version (the npm range keeps its `^` / `~`, as advised). */
const updateEdit = (model: monaco.editor.ITextModel, ref: PackageRef, update: string) => ({
  resource: model.uri,
  versionId: model.getVersionId(),
  textEdit: { range: rangeOf(model, ref.versionStart, ref.versionEnd), text: update },
});

monaco.editor.registerCommand(
  'baku.packages.update',
  (_accessor, uri: string, start: number, end: number, written: string, update: string) => {
    const model = monaco.editor.getModel(monaco.Uri.parse(uri));
    // Only if the text is still what the hover showed.
    if (!model || model.getValue().slice(start, end) !== written) return;
    model.pushEditOperations(
      [],
      [{ range: rangeOf(model, start, end), text: update, forceMoveMarkers: true }],
      () => null,
    );
  },
);

const actions: monaco.languages.CodeActionProvider = {
  provideCodeActions(model, range) {
    const known = shown.get(model);
    if (!known || known.version !== model.getVersionId()) return { actions: [], dispose() {} };
    const start = model.getOffsetAt(range.getStartPosition());
    const end = model.getOffsetAt(range.getEndPosition());
    const list: monaco.languages.CodeAction[] = [];
    const updates = known.advised.filter((a) => a.advice.update && a.ref.version !== null);
    for (const a of updates) {
      const line = model.getPositionAt(a.ref.nameStart).lineNumber;
      const touches =
        (start <= a.ref.versionEnd && end >= a.ref.nameStart) ||
        range.startLineNumber === line ||
        (a.ref.nameStart <= start && start <= a.ref.versionEnd);
      if (!touches) continue;
      list.push({
        title: t('assist.packages.updateTo', { name: a.ref.name, version: a.advice.update! }),
        kind: 'quickfix',
        isPreferred: a.advice.vulnerabilities.length > 0,
        edit: { edits: [updateEdit(model, a.ref, a.advice.update!)] },
      });
    }
    const all = updates.filter((a) => a.ref.section !== 'peerDependencies');
    if (all.length > 1 && list.length)
      list.push({
        title: t('assist.packages.updateAll', { count: all.length }),
        kind: 'source.updatePackages',
        edit: { edits: all.map((a) => updateEdit(model, a.ref, a.advice.update!)) },
      });
    return { actions: list, dispose() {} };
  },
};

/* Hover. */

const md = (s: string) => s.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');
const code = (s: string) => `\`${s.replace(/`/g, "'")}\``;
const safeUrl = (url: string) => (/^https:\/\/[^\s)]+$/.test(url) ? url : null);

async function hoverFor(
  model: monaco.editor.ITextModel,
  offset: number,
): Promise<monaco.languages.Hover | null> {
  const at = referenceAt(refsOf(model), offset);
  if (!at || !at.ref.name) return null;
  const { ref } = at;
  const [a] = await advise(model, [ref]);
  if (!a || model.isDisposed()) return null;
  const range =
    at.part === 'name'
      ? rangeOf(model, ref.nameStart, ref.nameEnd)
      : rangeOf(model, ref.versionStart, ref.versionEnd);
  const manager = ref.manager === 'nuget' ? 'NuGet' : 'npm';
  const parts = [`**${md(ref.name)}** · ${manager}`];
  if (a.notFound) {
    parts.push(md(t('assist.packages.notFound', { name: ref.name })));
    return { range, contents: [{ value: parts.join('\n\n') }] };
  }
  const { advice } = a;
  const facts: string[] = [];
  if (ref.manager === 'npm' && advice.resolved && advice.resolved !== ref.version)
    facts.push(`${md(t('assist.packages.resolved'))} ${code(advice.resolved)}`);
  if (advice.latestStable)
    facts.push(`${md(t('assist.packages.latestStable'))} ${code(advice.latestStable)}`);
  if (advice.latestPrerelease)
    facts.push(`${md(t('assist.packages.latestPrerelease'))} ${code(advice.latestPrerelease)}`);
  if (facts.length) parts.push(facts.join(' · '));
  if (!advice.update && advice.resolved && !advice.unknown)
    parts.push(`✓ ${md(t('assist.packages.upToDate'))}`);
  if (advice.unknown)
    parts.push(
      `⚠ ${md(t('assist.packages.unknown', { name: ref.name, version: ref.version ?? '' }))}`,
    );
  if (advice.vulnerabilities.length) {
    const lines = advice.vulnerabilities.map((v) => {
      const severity = `**${md(t(`assist.packages.severity.${v.severity}` as never))}**`;
      const title = v.title ? ` ${md(v.title)}` : '';
      const url = v.url && safeUrl(v.url);
      return `- ${severity}${title}${url ? ` · [${md(t('assist.packages.advisory'))}](${url})` : ''}`;
    });
    parts.push(`⚠ ${md(t('assist.packages.vulnerabilities'))}\n${lines.join('\n')}`);
  }
  if (advice.deprecated !== undefined) {
    const alternate = advice.alternate
      ? ` ${md(t('assist.packages.alternate'))} ${code(advice.alternate)}`
      : '';
    parts.push(
      `⊘ ${md(t('assist.packages.deprecatedTitle'))} ${md(advice.deprecated || '')}${alternate}`,
    );
  }
  const commands: string[] = [];
  if (advice.update && ref.version !== null) {
    const args = encodeURIComponent(
      JSON.stringify([
        model.uri.toString(),
        ref.versionStart,
        ref.versionEnd,
        ref.version,
        advice.update,
      ]),
    );
    commands.push(
      `[${md(t('assist.packages.updateTo', { name: ref.name, version: advice.update }))}](command:baku.packages.update?${args})`,
    );
  }
  const page =
    ref.manager === 'nuget'
      ? `https://www.nuget.org/packages/${encodeURIComponent(ref.name)}`
      : `https://www.npmjs.com/package/${ref.name.split('/').map(encodeURIComponent).join('/')}`;
  // A private feed's package has no page there: the link only for the public feeds.
  const isPublic =
    ref.manager === 'nuget'
      ? !a.nuget?.source || /nuget\.org/i.test(a.nuget.source)
      : !a.npm?.registry || /registry\.npmjs\.org/.test(a.npm.registry);
  if (isPublic) commands.push(`[${md(t('assist.packages.page'))}](${page})`);
  if (commands.length) parts.push(commands.join(' · '));
  return {
    range,
    contents: [
      { value: parts.join('\n\n'), isTrusted: { enabledCommands: ['baku.packages.update'] } },
    ],
  };
}

/* Completion. */

/** Versions to propose, newest first (prereleases after the stable ones unless typed). */
function versionsOf(a: Advised, typed: string): string[] {
  const all = a.nuget
    ? a.nuget.versions
    : [...(a.npm?.versions ?? [])].sort(compareVersions).reverse();
  const wantPrerelease = typed.includes('-');
  const stable = all.filter((v) => !v.includes('-'));
  const pre = all.filter((v) => v.includes('-'));
  return (wantPrerelease ? all : [...stable, ...pre]).slice(0, MAX_VERSIONS);
}

async function completeNames(
  model: monaco.editor.ITextModel,
  ref: PackageRef,
  typed: string,
): Promise<monaco.languages.CompletionItem[]> {
  const { tabId, path } = tabOf(model);
  const range = rangeOf(model, ref.nameStart, ref.nameEnd);
  if (ref.manager === 'nuget') {
    const context = nugetContext(tabId);
    if (!context) return [];
    const answer = await nugetCall(tabId, context.workspace, 'nuget/search', {
      root: context.root,
      query: typed,
      prerelease: false,
      take: 20,
    }).catch(() => null);
    return (answer?.packages ?? []).map((p, k) => ({
      label: { label: p.id, description: p.version },
      kind: monaco.languages.CompletionItemKind.Module,
      detail: p.authors,
      documentation: p.description,
      insertText: p.id,
      range,
      sortText: `!${String(k).padStart(3, '0')}`,
    }));
  }
  const folder = npmFolder(tabId, path);
  if (!folder) return [];
  const hits = await backend.npmSearch(folder, typed, 20).catch(() => []);
  return hits.map((h, k) => ({
    label: { label: h.name, description: h.version },
    kind: monaco.languages.CompletionItemKind.Module,
    detail: h.publisher,
    documentation: h.description,
    insertText: h.name,
    range,
    sortText: `!${String(k).padStart(3, '0')}`,
  }));
}

const completions: monaco.languages.CompletionItemProvider = {
  triggerCharacters: ['"', '.', '-', '@', '/', '^', '~'],
  async provideCompletionItems(model, position) {
    if (!packageFileKind(model.uri.path)) return { suggestions: [] };
    const offset = model.getOffsetAt(position);
    const at = referenceAt(refsOf(model), offset);
    if (!at) return { suggestions: [] };
    const { ref } = at;
    if (at.part === 'name') {
      // Searched again as the name grows (an empty name: the feed's most popular packages).
      // Monaco keeps a session open only with items: none at all and the next letters, inside a
      // string, would ask nobody.
      const typed = model.getValue().slice(ref.nameStart, offset).trim();
      return { suggestions: await completeNames(model, ref, typed), incomplete: true };
    }
    const [a] = await advise(model, [ref]);
    if (!a || a.notFound) return { suggestions: [] };
    const typed = model.getValue().slice(ref.versionStart, offset);
    const prefix = ref.manager === 'npm' ? (/^[\^~]/.exec(typed)?.[0] ?? '') : '';
    const range = rangeOf(model, ref.versionStart, ref.versionEnd);
    const latest = a.advice.latestStable;
    return {
      suggestions: versionsOf(a, typed).map((v, k) => {
        const deprecated = a.npm?.deprecated[v] ?? undefined;
        return {
          label: {
            label: `${prefix}${v}`,
            description:
              v === latest
                ? t('assist.packages.latestShort')
                : v.includes('-')
                  ? t('assist.packages.prereleaseShort')
                  : undefined,
          },
          kind: monaco.languages.CompletionItemKind.Value,
          insertText: `${prefix}${v}`,
          documentation: deprecated,
          tags: deprecated ? [monaco.languages.CompletionItemTag.Deprecated] : undefined,
          range,
          // Newest first, whatever the filter's own order.
          sortText: `!${String(k).padStart(3, '0')}`,
        };
      }),
    };
  },
};

for (const language of ['xml', 'json', 'jsonc']) {
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) =>
      packageFileKind(model.uri.path) ? hoverFor(model, model.getOffsetAt(position)) : null,
  });
  monaco.languages.registerCompletionItemProvider(language, completions);
  monaco.languages.registerCodeActionProvider(language, actions, {
    providedCodeActionKinds: ['quickfix', 'source.updatePackages'],
  });
}
