// npm packages in the package manager window of NuGet (store/nuget.ts `createPackageStore`):
// the package.json files of the workspace are its projects, their dependencies its installed
// packages (the version found in node_modules, the range written kept), the registry of their
// `.npmrc` its source (`baku_core::npm`). Versions, deprecations and, as `npm audit`, the
// advisories of the installed versions (lib/npm/semver.ts tells which versions they cover)
// give the badges, the Updates tab and the filters of NuGet. Install, update and remove run
// the project's own package manager (npm, pnpm, Yarn, Bun) in the Output panel.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { relativeProject } from '../lib/nuget/packages';
import type {
  NugetDetails,
  NugetEditResult,
  NugetInstalled,
  NugetMethod,
  NugetMethods,
  NugetPackageMetadata,
  NugetProject,
  NugetSearchResult,
  NugetSources,
  NugetVulnerability,
} from '../lib/nuget/types';
import {
  addCommand,
  dependenciesOf,
  detectManager,
  installCommand,
  isRegistryRange,
  rangeFor,
  rangeVersion,
  removeCommand,
  type DependencyKind,
  type NodeManager,
} from '../lib/npm/packages';
import { satisfies } from '../lib/npm/semver';
import type { NpmAdvisory, NpmVersions } from '../lib/types';
import {
  createPackageStore,
  restoreFailed,
  type PackageAdapter,
  type PackageContext,
} from './nuget';
import { useOutput } from './output';
import { useWorkspace } from './workspace';

const SEVERITY = { low: 0, moderate: 1, high: 2, critical: 3 } as const;
const LOCKS = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json'];

/** Versions and advisories read once per window (cleared by "refresh"). */
const versions = new Map<string, NpmVersions>();
const advisories = new Map<string, NpmAdvisory[]>();
/** The package manager of each project (absolute package.json). */
const managers = new Map<string, NodeManager>();

const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const hostOf = (url: string) => url.split('/')[2] ?? url;
const absolute = (context: PackageContext, relative: string) =>
  `${context.root.replace(/[\\/]$/, '')}/${relative}`;

async function readJson(root: string, path: string): Promise<Record<string, unknown> | null> {
  return backend
    .readFile(root, path)
    .then((f) => JSON.parse(f.text) as Record<string, unknown>)
    .catch(() => null);
}

/** The version of a package in node_modules: the project's, else a parent's (hoisted). */
async function installedVersion(
  root: string,
  folder: string,
  name: string,
): Promise<string | undefined> {
  let at = folder;
  for (;;) {
    const json = await readJson(root, `${at ? `${at}/` : ''}node_modules/${name}/package.json`);
    if (typeof json?.version === 'string') return json.version;
    if (!at) return undefined;
    at = folderOf(at);
  }
}

/** Lock files of the workspace (their folders tell each project's package manager). */
async function lockFiles(root: string): Promise<string[]> {
  const found = await Promise.all(
    LOCKS.map((name) =>
      backend
        .findFiles([root], name, 50)
        .then((r) => r.matches.map((m) => m.path).filter((p) => p.split('/').pop() === name))
        .catch(() => [] as string[]),
    ),
  );
  return found.flat().filter((p) => !p.includes('node_modules/'));
}

async function projects(context: PackageContext, paths: string[]): Promise<NugetProject[]> {
  const locks = await lockFiles(context.root);
  return Promise.all(
    paths.map(async (path) => {
      const relative = relativeProject(context.root, path);
      const folder = folderOf(relative);
      const json = await readJson(context.root, relative);
      // The lock files of the project's folder or of a parent (a workspace).
      const own = locks.filter((l) => {
        const lockFolder = folderOf(l);
        return !lockFolder || folder === lockFolder || folder.startsWith(`${lockFolder}/`);
      });
      managers.set(path, detectManager(json as { packageManager?: string } | null, own));
      const packages: NugetInstalled[] = await Promise.all(
        dependenciesOf(json).map(async (d) => {
          const installed = isRegistryRange(d.range)
            ? await installedVersion(context.root, folder, d.name)
            : undefined;
          return {
            id: d.name,
            version:
              installed ??
              (isRegistryRange(d.range) ? (rangeVersion(d.range) ?? undefined) : undefined),
            range: d.range,
            kind: d.kind,
            file: path,
            // `workspace:*`, `file:`, `git…`: not a registry package, shown, not editable.
            implicit: !isRegistryRange(d.range),
          };
        }),
      );
      return {
        path,
        name: typeof json?.name === 'string' ? json.name : folder.split('/').pop() || relative,
        style: 'packageReference' as const,
        targetFrameworks: [],
        packages,
        ...(json ? {} : { error: t('npm.unreadable') }),
      };
    }),
  );
}

/** Versions of packages not read yet, then their advisories for the versions asked. */
async function ensure(root: string, requests: { id: string; versions?: string[] }[]) {
  const missing = requests.map((r) => r.id).filter((id) => !versions.has(id));
  if (missing.length)
    for (const found of await backend.npmMetadata(root, missing).catch(() => []))
      versions.set(found.name, found);
  const ask: Record<string, string[]> = {};
  for (const r of requests) if (!advisories.has(r.id) && r.versions?.length) ask[r.id] = r.versions;
  if (Object.keys(ask).length) {
    const answer = await backend.npmAdvisories(root, ask).catch(() => null);
    if (answer) for (const id of Object.keys(ask)) advisories.set(id, answer[id] ?? []);
  }
}

const vulnerabilitiesOf = (id: string, version: string): NugetVulnerability[] =>
  (advisories.get(id) ?? [])
    .filter((a) => satisfies(version, a.vulnerableVersions))
    .map((a) => ({ severity: SEVERITY[a.severity] ?? 1, advisoryUrl: a.url }));

function metadataOf(id: string, asked: string[]): NugetPackageMetadata {
  const found = versions.get(id);
  if (!found || found.error)
    return { id, versions: [], states: [], error: found?.error ?? 'not-found' };
  const stable = found.versions.filter((v) => !v.includes('-'));
  const latest = found.distTags.latest;
  return {
    id,
    versions: found.versions,
    latestStable: latest && !latest.includes('-') ? latest : stable[0],
    latest: found.versions[0],
    source: hostOf(found.registry),
    states: asked.map((version) => ({
      version,
      deprecation: found.deprecated[version]
        ? { reasons: ['Legacy'], message: found.deprecated[version] }
        : undefined,
      vulnerabilities: vulnerabilitiesOf(id, version),
    })),
  };
}

/** Runs a package manager command in the Output panel; true when it succeeded. */
function runAndWait(tabId: string, cwd: string, program: string, args: string[], label: string) {
  return new Promise<boolean>((resolve) => {
    void useOutput
      .getState()
      .run({
        tabId,
        key: `npm:${cwd}`,
        kind: 'task',
        label,
        cwd,
        start: () =>
          backend.startProcess(tabId, {
            program,
            args,
            cwd,
            env: { FORCE_COLOR: '1' },
            profile: 'npm',
          }),
        onExit: (exit) => resolve(exit?.code === 0),
      })
      .then((failure) => {
        if (failure) resolve(false);
      });
  });
}

/** The search of Browse with an empty query: the framework of the workspace's packages. */
function defaultQuery(projectsList: readonly NugetProject[] | null): string {
  const names = new Set((projectsList ?? []).flatMap((p) => p.packages.map((x) => x.id)));
  if (names.has('@angular/core')) return 'keywords:angular';
  if (names.has('react')) return 'keywords:react';
  if (names.has('vue')) return 'keywords:vue';
  if (names.has('angular')) return 'keywords:angularjs';
  return 'keywords:javascript';
}

const npmAdapter: PackageAdapter = {
  ecosystem: 'npm',
  context(tabId) {
    const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
    return workspace ? { workspace, root: workspace.root } : null;
  },
  cancel() {
    // Registry requests are short: they end on their own.
  },
  async projectPaths(context) {
    const found = await backend
      .findFiles([context.root], 'package.json', 200)
      .then((r) =>
        r.matches
          .map((m) => m.path)
          .filter((p) => p.split('/').pop() === 'package.json' && !p.includes('node_modules/')),
      )
      .catch(() => [] as string[]);
    found.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    return found.map((p) => absolute(context, p));
  },

  async call<M extends NugetMethod>(
    tabId: string,
    context: PackageContext,
    method: M,
    params: NugetMethods[M]['params'],
  ): Promise<NugetMethods[M]['result']> {
    const root = context.root;
    type R = NugetMethods[M]['result'];
    switch (method) {
      case 'nuget/sources': {
        const found = await backend.npmSources(root);
        const sources: NugetSources = {
          sources: [
            {
              name: hostOf(found.registry),
              url: found.registry,
              enabled: true,
              local: false,
              hasCredentials: found.authenticated.includes(found.registry),
            },
            ...Object.entries(found.scopes).map(([scope, url]) => ({
              name: `${scope} → ${hostOf(url)}`,
              url,
              enabled: true,
              local: false,
              hasCredentials: found.authenticated.includes(url),
            })),
          ],
          configFiles: found.files,
          globalPackagesFolder: '',
          repositoryPath: '',
        };
        return sources as R;
      }
      case 'nuget/projects': {
        const { projects: paths } = params as NugetMethods['nuget/projects']['params'];
        return { projects: await projects(context, paths) } as R;
      }
      case 'nuget/search': {
        const p = params as NugetMethods['nuget/search']['params'];
        const take = p.take ?? 30;
        const listed = useNpmPackages.getState().tabs[tabId]?.projects ?? null;
        const hits = await backend.npmSearch(
          root,
          p.query || defaultQuery(listed),
          take,
          p.skip ?? 0,
        );
        const result: NugetSearchResult = {
          packages: hits.map((h) => ({
            id: h.name,
            version: h.version,
            description: h.description,
            authors: h.publisher,
            verified: false,
            source: 'npm',
          })),
          hasMore: hits.length >= take,
          errors: [],
        };
        return result as R;
      }
      case 'nuget/metadata': {
        const p = params as NugetMethods['nuget/metadata']['params'];
        await ensure(root, p.packages);
        return { packages: p.packages.map((r) => metadataOf(r.id, r.versions ?? [])) } as R;
      }
      case 'nuget/details': {
        const p = params as NugetMethods['nuget/details']['params'];
        const [found] = await Promise.all([
          backend.npmVersion(root, p.id, p.version),
          ensure(root, [{ id: p.id, versions: [p.version] }]),
        ]);
        // The advisories of this version, even when the installed ones were asked first.
        if (!advisories.get(p.id)?.length) {
          const answer = await backend
            .npmAdvisories(root, { [p.id]: [p.version] })
            .catch(() => null);
          if (answer?.[p.id]) advisories.set(p.id, answer[p.id]);
        }
        const group = (name: string, deps: Record<string, string>) => ({
          targetFramework: name,
          dependencies: Object.entries(deps).map(([id, range]) => ({ id, range })),
        });
        const details: NugetDetails = {
          id: found.name,
          version: found.version,
          description: found.description,
          authors: found.author,
          owners: found.maintainers.join(', ') || undefined,
          license: found.license,
          projectUrl: found.homepage ?? found.repository,
          packageUrl: /registry\.npmjs\.org/.test(found.registry)
            ? `https://www.npmjs.com/package/${found.name}/v/${found.version}`
            : undefined,
          requireLicenseAcceptance: false,
          tags: found.keywords.join(', ') || undefined,
          // The sections of the version's package.json that list packages (none: no group).
          dependencyGroups: (
            [
              ['dependencies', found.dependencies],
              ['peerDependencies', found.peerDependencies],
              ['optionalDependencies', found.optionalDependencies],
            ] as const
          )
            .filter(([, deps]) => Object.keys(deps).length > 0)
            .map(([name, deps]) => group(name, deps)),
          deprecation: found.deprecated
            ? { reasons: ['Legacy'], message: found.deprecated }
            : undefined,
          vulnerabilities: vulnerabilitiesOf(found.name, found.version),
          compatibility: found.node ? [{ targetFramework: `node ${found.node}` }] : [],
          source: hostOf(found.registry),
        };
        return details as R;
      }
      case 'nuget/edit': {
        const { operations } = params as NugetMethods['nuget/edit']['params'];
        const listed = useNpmPackages.getState().tabs[tabId]?.projects ?? [];
        const written: string[] = [];
        for (const project of [...new Set(operations.map((o) => o.project))]) {
          const own = operations.filter((o) => o.project === project);
          const info = listed.find((p) => p.path === project);
          const manager = managers.get(project) ?? 'npm';
          const cwd = folderOf(project.replace(/\\/g, '/'));
          const name = info?.name ?? cwd;
          let ok = true;
          // One command per kind of dependency, then the removals.
          const adds = own.filter((o) => o.action !== 'uninstall' && o.version);
          const byKind = new Map<DependencyKind, string[]>();
          for (const o of adds) {
            const existing = info?.packages.find((x) => x.id === o.id);
            const kind = (o.kind ?? existing?.kind ?? 'dependencies') as DependencyKind;
            byKind.set(kind, [
              ...(byKind.get(kind) ?? []),
              `${o.id}@${rangeFor(o.version!, existing?.range)}`,
            ]);
          }
          for (const [kind, specs] of byKind)
            ok &&= await runAndWait(
              tabId,
              cwd,
              manager,
              addCommand(manager, specs, kind),
              t('npm.channel.add', { packages: specs.join(', '), project: name }),
            );
          const removed = own.filter((o) => o.action === 'uninstall').map((o) => o.id);
          if (removed.length)
            ok &&= await runAndWait(
              tabId,
              cwd,
              manager,
              removeCommand(manager, removed),
              t('npm.channel.remove', { packages: removed.join(', '), project: name }),
            );
          if (ok) written.push(project);
        }
        // node_modules changed: the versions installed are read again (advisories too).
        advisories.clear();
        const result: NugetEditResult = { written, restore: [], notes: [] };
        return result as R;
      }
      case 'nuget/clearCache':
        versions.clear();
        advisories.clear();
        return {} as R;
      default:
        throw { code: 'not-supported', subject: method };
    }
  },

  async restore(tabId, _context, list) {
    for (const project of list) {
      const manager = managers.get(project.path) ?? 'npm';
      const ok = await runAndWait(
        tabId,
        folderOf(project.path.replace(/\\/g, '/')),
        manager,
        installCommand(manager),
        t('npm.channel.install', { project: project.name ?? project.path }),
      );
      if (!ok) restoreFailed();
    }
    advisories.clear();
    await useNpmPackages.getState().load(tabId, true);
  },
};

export const useNpmPackages = createPackageStore(npmAdapter);
