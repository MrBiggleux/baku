/*
 * Demo engine: simulated workspaces in memory. It shows the whole UI in a browser
 * (`npm run dev`), without Tauri, for development and screenshots.
 *
 * Internal state is never exposed: every method returns a copy (structuredClone), so that
 * React sees new objects and the UI cannot modify the state by mistake.
 */
import type { AppInfo, AttachedFolder, TextEncoding } from '../types';
import { DEMO_ATTACHED, DEMO_FILES, DEMO_WORKSPACES } from './demoData';
import { digest, toHex, type HashAlgorithm } from '../devtools/hash';
import { generatedSolution } from './demoGenerated';
import { demoTerminal } from './demoTerminal';
import { demoApplied, demoApplyEdits, demoDigest, demoOccurrences } from './demoReplace';
import { demoSearch } from './demoSearch';
import { demoDotnetStatus, demoDotnetStop, demoEvaluateProjects } from './demoDotnet';
import {
  demoEditSolution,
  demoSolutionProjects,
  demoMigrateSolution,
  demoNewProject,
  demoProjectProperties,
  demoProjectTemplates,
  demoSetProjectProperties,
} from './demoProjects';
import { demoChangesOf, demoFilesChanged, demoWatch, emitDemoFsEvent } from './demoWatch';
import { demoProcess } from './demoProcess';
import { demoLogs } from './demoLogs';
import { demoLogSources } from './demoLogSources';
import { demoNetfx } from './demoNetfx';
import { NETFX_ROOT } from './demoNetfxData';
import { checkInside, demoContent, demoFs, emptyDirsIn, isFile, setContent } from './demoFs';
import { bestPaths } from './demoFuzzy';
import { demoImportSources } from './demoImport';
import { demoHistory } from './demoHistory';
import { demoNotes } from './demoNotes';
import { demoAngular } from './demoAngular';
import { demoLsp } from './demoLsp';
import { demoDecompiled } from './demoDecompiled';
import { demoDebug } from './demoDebug';
import { demoNuget } from './demoNuget';
import { demoRetarget } from './demoRetarget';
import { demoResourceEngine } from './demoResourceEngine';
import type { FrameworkCheckParams } from '../retarget/types';
import { demoTests } from './demoTests';
import { demoEf } from './demoEf';
import { demoWf3Convert, demoWf3Hosts, demoWf3Read } from './demoWf3';
import { demoPlugins } from './demoPlugins';
import { demoAi } from './demoAi';
import { demoNpm } from './demoNpm';
import { demoScratch } from './demoScratch';
import './demoAspire';
import { demoGit } from './demoGit';
import { demoExcluded, demoLanguages } from './demoLanguages';
import { demoWeb } from './demoWeb';
import { demoArduino } from './demoArduino';
import { demoBoards } from './demoBoards';
import { demoSerial } from './demoSerial';
import { demoUsb } from './demoUsb';
import { demoProjectFacts } from './demoDiagrams';
import { DEMO_USER_TEMPLATES } from './demoTemplates';
import { demoTrust } from './demoTrust';
import type { Backend } from './index';

const info: AppInfo = { version: __APP_VERSION__, platform: 'web' };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Simulated server of a server key (`angular@ui` → Angular). */
const lspOf = (key: string) => {
  const server = key.split('@')[0];
  // HTML, CSS and JSON (issue #72): demoWeb.ts.
  if (server === 'html' || server === 'css' || server === 'json') return demoWeb;
  // Arduino sketches (E-M3): demoArduino.ts, server keys `arduino@<sketch>`.
  if (server === 'arduino') return demoArduino;
  return server === 'angular' ? demoAngular : demoLsp;
};

/** Demo: size and notes of the version "published", as a GitHub release writes them. */
const DEMO_UPDATE_SIZE = 38_412_288;
/** The minor version after this one. */
const DEMO_UPDATE_VERSION = __APP_VERSION__.replace(
  /^(\d+)\.(\d+).*$/,
  (_, a, b) => `${a}.${+b + 1}.0`,
);
const DEMO_UPDATE_NOTES = `## [${DEMO_UPDATE_VERSION}](https://github.com/MrBiggleux/baku/releases) (2026-12-23)


### ✨ Features

* **explorer:** solution explorer with the projects of a .sln or .slnx ([#12](https://github.com/MrBiggleux/baku/issues/12))
* **app:** automatic updates from the GitHub releases

### 🐛 Bug fixes

* **shell:** the window opens at its last size and position`;
/**
 * Another program writes a file of a demo workspace: kept in memory, then reported by the
 * simulated watcher (an open document reloads, or shows the "changed on disk" notice).
 */
export function demoExternalWrite(root: string, path: string, text: string) {
  checkInside(path);
  setContent(root, path, text);
  demoFilesChanged(root, [path]);
}

// Test hook for the browser console and screenshot scripts (Playwright): simulated changes on
// disk, e.g. `bakuDemo.writeFile('/demo/contoso-shop', 'README.md', '# Changed')`.
if (typeof window !== 'undefined')
  Object.assign(window, {
    bakuDemo: { emitFsEvent: emitDemoFsEvent, writeFile: demoExternalWrite },
  });

/** Where the demo keeps the attached folders (the engine: `workspaces.json`). */
const ATTACHED_KEY = 'baku.demo.attached';

/**
 * Attached folders of the demo workspaces, by path; Contoso.Shop has its Angular front-end
 * attached until the user detaches it, so that screenshots show the feature (issue #38).
 */
function demoAttached(): Record<string, AttachedFolder[]> {
  let saved: Record<string, AttachedFolder[]> = {};
  try {
    saved = JSON.parse(localStorage.getItem(ATTACHED_KEY) ?? '{}') as typeof saved;
  } catch {
    // Storage unavailable (tests, private mode): the defaults.
  }
  return { ...DEMO_ATTACHED, ...saved };
}

/** Encodings chosen by "Save with encoding" (issue #63), by root and path. */
const encodings = new Map<string, TextEncoding>();

/**
 * Encoding of a demo file: the one it was saved with, else UTF-8, except the C# sources of the
 * legacy .NET Framework solution, written by an older Visual Studio (UTF-8 with a BOM).
 */
function demoEncoding(root: string, path: string): TextEncoding {
  return (
    encodings.get(`${root}\n${path}`) ??
    (root === NETFX_ROOT && path.endsWith('.cs') ? 'utf8-bom' : 'utf8')
  );
}

/** "Open in Baku" of the simulated machine. */
let demoShellIntegration = false;

export const demoBackend: Backend = {
  appInfo: async () => structuredClone(info),
  // No-op in the browser: the browser's own zoom (Ctrl +) plays that role.
  setZoom: async () => {},
  openWorkspace: async (path) => {
    let workspace = DEMO_WORKSPACES.find((w) => w.path === path);
    const generated = workspace ? null : generatedSolution(path);
    if (generated) {
      DEMO_FILES[generated.workspace.root] = generated.files;
      workspace = generated.workspace;
    }
    // The folder of a demo solution, opened alone (its files, no solution).
    const solution = workspace ? null : DEMO_WORKSPACES.find((w) => w.root === path);
    if (solution)
      workspace = {
        ...solution,
        kind: 'folder',
        name: path.split('/').pop() ?? path,
        path,
        solution: { nodes: [], configurations: [] },
      };
    if (!workspace) throw { code: 'not-found', subject: path };
    return structuredClone({ ...workspace, attached: demoAttached()[path] ?? [] });
  },
  saveAttachedFolders: async (path, attached) => {
    const saved = { ...demoAttached(), [path]: attached };
    try {
      localStorage.setItem(ATTACHED_KEY, JSON.stringify(saved));
    } catch {
      // Kept for this page only.
    }
    DEMO_ATTACHED[path] = structuredClone(attached);
  },
  ...demoTrust,
  // No system dialog in the browser: the start page lists the demo workspaces instead.
  pickWorkspace: async () => null,
  listFiles: async (root, relative, exclusions, showIgnored) => {
    const prefix = relative ? `${relative}/` : '';
    const files = DEMO_FILES[root] ?? [];
    const names = new Map<string, { isDir: boolean; ignored: boolean }>();
    for (const file of files) {
      if (!file.path.startsWith(prefix)) continue;
      const [name, ...rest] = file.path.slice(prefix.length).split('/');
      if (!name || exclusions.includes(name) || demoExcluded(root, prefix + name, rest.length > 0))
        continue;
      const ignored = !!file.ignored;
      if (ignored && !showIgnored) continue;
      // A folder is ignored only if everything in it is (`bin/`, `node_modules/`).
      const known = names.get(name);
      names.set(name, {
        isDir: rest.length > 0 || known?.isDir === true,
        ignored: known ? known.ignored && ignored : ignored,
      });
    }
    // Folders created empty in this session (explorer, issue #31).
    for (const name of emptyDirsIn(root, relative))
      if (!names.has(name) && !exclusions.includes(name))
        names.set(name, { isDir: true, ignored: false });
    return [...names]
      .map(([name, entry]) => ({ name, path: prefix + name, ...entry }))
      .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  },
  // Demo (as Gitsune's): a newer version is always published (a prerelease if asked), so that
  // the badge, the dialog and the download progress can be seen and captured.
  checkUpdate: async (prerelease) => {
    await sleep(700);
    const version = prerelease ? `${DEMO_UPDATE_VERSION}-beta.1` : DEMO_UPDATE_VERSION;
    return {
      current: __APP_VERSION__,
      version,
      date: '2026-12-23',
      notes: DEMO_UPDATE_NOTES,
      prerelease,
      file: { name: `Baku_${version}_x64-setup.exe`, size: DEMO_UPDATE_SIZE },
      signed: true,
      installs: true,
      pageUrl: `https://github.com/MrBiggleux/baku/releases/tag/v${version}`,
    };
  },
  downloadUpdate: async (_version, onProgress) => {
    for (let i = 1; i <= 20; i++) {
      await sleep(120);
      onProgress({ received: Math.round((DEMO_UPDATE_SIZE * i) / 20), total: DEMO_UPDATE_SIZE });
    }
  },
  // Demo: nothing is installed; a real installation would close Baku.
  installUpdate: async () => {
    await sleep(400);
    return 'opened';
  },
  openUrl: async (url) => {
    window.open(url, '_blank', 'noopener');
  },
  // Integrated terminal: a fake shell (demoTerminal.ts).
  listShells: demoTerminal.listShells,
  spawnTerminal: (tabId, shellId, cwd) => demoTerminal.spawn(tabId, shellId, cwd),
  writeTerminal: demoTerminal.write,
  resizeTerminal: async () => {},
  killTerminal: demoTerminal.kill,
  killTabTerminals: demoTerminal.killTab,
  onTerminalEvent: (listener) => demoTerminal.listen(listener),
  // Find in files over the demo files (demoSearch.ts).
  startSearch: async (root, options, onUpdate) => demoSearch(root, options, onUpdate),
  // Replace in files (demoReplace.ts, issue #71).
  previewReplace: async (root, options, replacement, files) => {
    // An invalid pattern fails at once, as in the engine.
    demoOccurrences('', options, replacement);
    const out = [];
    for (const file of files) {
      const text = file.text ?? (isFile(root, file.path) ? await demoContent(root, file.path) : '');
      const occurrences = text ? demoOccurrences(text, options, replacement) : [];
      if (occurrences.length) out.push({ path: file.path, digest: demoDigest(text!), occurrences });
    }
    return out;
  },
  applyReplace: async (root, path, digest, edits) => {
    checkInside(path);
    const text = await demoContent(root, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    if (demoDigest(text) !== digest) throw { code: 'changed-on-disk', subject: path };
    const result = demoApplyEdits(text, edits);
    setContent(root, path, result.text);
    demoFilesChanged(root, [path]);
    return demoApplied(result.text, result.undo);
  },
  // The other IDEs of a simulated machine (demoImport.ts); no file dialog in the browser.
  importSources: demoImportSources,
  pickSettingsFile: async () => null,
  // No command line in the browser.
  takeLaunchPaths: async () => [],
  // No taskbar in the browser.
  setJumpList: async () => [],
  // Notes in the browser's storage (demoNotes.ts); "Open in Baku" simulated in memory.
  notes: demoNotes,
  shellIntegration: async () => ({ supported: true, installed: demoShellIntegration }),
  setShellIntegration: async (enabled) => {
    demoShellIntegration = enabled;
    return { supported: true, installed: enabled };
  },
  // Local history in memory (demoHistory.ts).
  historyRecord: demoHistory.record,
  historyList: demoHistory.list,
  historyRead: demoHistory.read,
  npmSearch: demoNpm.search,
  npmSources: demoNpm.sources,
  npmMetadata: demoNpm.metadata,
  npmVersion: demoNpm.version,
  npmAdvisories: demoNpm.advisories,
  prerequisites: async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return [
      {
        id: 'dotnet',
        found: true,
        version: '9.0.306',
        path: '/usr/share/dotnet/dotnet',
        versions: ['8.0.415', '9.0.306'],
      },
      { id: 'node', found: true, version: '22.11.0', path: '/usr/bin/node' },
      { id: 'npm', found: true, version: '10.9.0', path: '/usr/bin/npm' },
      { id: 'yarn', found: false },
      { id: 'pnpm', found: true, version: '9.12.3', path: '/home/dev/.local/share/pnpm/pnpm' },
      { id: 'git', found: true, version: '2.47.1', path: '/usr/bin/git' },
      { id: 'docker', found: false },
      {
        id: 'dotnet-ef',
        found: true,
        version: '9.0.10',
        path: '/home/dev/.dotnet/tools/dotnet-ef',
      },
      { id: 'dotnet-t4', found: false },
      { id: 'iis-express', found: false },
      { id: 'cargo', found: true, version: '1.91.0', path: '/home/dev/.cargo/bin/cargo' },
      { id: 'cmake', found: false },
      { id: 'cpp', found: true, version: '14.2.0', path: '/usr/bin/g++' },
      { id: 'rust-analyzer', found: false },
      { id: 'clangd', found: true, version: '18.1.3', path: '/usr/bin/clangd' },
      { id: 'wsl', found: false },
    ];
  },
  scratchStart: demoScratch.start,
  scratchRequest: demoScratch.request,
  scratchStop: demoScratch.stop,
  onScratchEvent: (listener) => {
    const stop = demoScratch.onEvent(listener);
    return () => void stop();
  },
  onOpenRequest: () => () => {},
  // The simulated disk's files, hashed as the engine would (UTF-8 text).
  hashFile: async (path, algorithms) => {
    await sleep(200);
    const root = Object.keys(DEMO_FILES).find((r) => path.startsWith(`${r}/`));
    const text =
      root === undefined ? undefined : await demoContent(root, path.slice(root.length + 1));
    if (text === undefined) throw { code: 'not-found', subject: path };
    const bytes = new TextEncoder().encode(text);
    return {
      size: bytes.length,
      hashes: await Promise.all(
        algorithms.map(
          async (a) => [a, toHex(await digest(a as HashAlgorithm, bytes))] as [string, string],
        ),
      ),
    };
  },
  cancelHash: async () => {},
  readFile: async (root, path) => {
    checkInside(path);
    if (path.endsWith('.dll')) throw { code: 'invalid-data', subject: path, detail: 'binary file' };
    const text = await demoContent(root, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    return { text, encoding: demoEncoding(root, path) };
  },
  writeFile: async (root, path, text, encoding) => {
    checkInside(path);
    if (!isFile(root, path)) throw { code: 'not-found', subject: path };
    setContent(root, path, text);
    if (encoding) encodings.set(`${root}\n${path}`, encoding);
    // As on a real disk, the watcher reports the save too.
    demoFilesChanged(root, [path]);
  },
  // File operations of the explorer on the simulated disk (demoFs.ts, issue #31).
  createFile: demoFs.createFile,
  createFolder: demoFs.createFolder,
  renameFile: async (root, from, to) => {
    await demoFs.rename(root, from, to);
    // A demo solution renamed: its workspace opens from the new path (the engine reads the file).
    const solution = DEMO_WORKSPACES.find((w) => w.root === root && w.path === `${root}/${from}`);
    if (solution && /\.slnx?$/i.test(to)) {
      solution.path = `${root}/${to}`;
      solution.name = (to.split('/').pop() ?? to).replace(/\.slnx?$/i, '');
    }
  },
  transferFiles: demoFs.transfer,
  importFiles: demoFs.import,
  scanFolder: demoFs.scan,
  trashFiles: demoFs.delete,
  deleteFiles: demoFs.delete,
  // No file manager in the browser.
  revealFile: async (_root, path) => {
    if (path) checkInside(path);
  },
  // Simulated .NET workspace host (demoDotnet.ts).
  dotnetStatus: demoDotnetStatus,
  evaluateProjects: (tabId, solutionPath, projectPaths) =>
    demoEvaluateProjects(tabId, solutionPath, projectPaths),
  dotnetStop: demoDotnetStop,
  // Properties window and solution editing (demoProjects.ts).
  projectProperties: (_tabId, solutionPath, projectPath) =>
    demoProjectProperties(solutionPath, projectPath),
  setProjectProperties: (_tabId, solutionPath, projectPath, edit) =>
    demoSetProjectProperties(solutionPath, projectPath, edit),
  // File properties and files of a classic project (demoFileProperties.ts).
  fileProperties: (_tabId, solutionPath, projectPath, file) =>
    import('./demoFileProperties').then((m) =>
      m.demoFileProperties(solutionPath, projectPath, file),
    ),
  setFileProperties: (_tabId, solutionPath, projectPath, file, edit) =>
    import('./demoFileProperties').then((m) =>
      m.demoSetFileProperties(solutionPath, projectPath, file, edit),
    ),
  includeFiles: (_tabId, solutionPath, projectPath, files) =>
    import('./demoFileProperties').then((m) =>
      m.demoIncludeFiles(solutionPath, projectPath, files),
    ),
  editSolution: (_tabId, solutionPath, operations) => demoEditSolution(solutionPath, operations),
  solutionProjects: (_tabId, solutionPath) => demoSolutionProjects(solutionPath),
  // No .NET in the demo: the editor's own parser is the only check.
  checkRegexes: async (_tabId, _solutionPath, patterns) => patterns.map(() => ({ ok: true })),
  createKey: async (_tabId, solutionPath, projectPath, name) => {
    const folder = projectPath.split('/').slice(0, -1).join('/');
    const root = solutionPath.split('/').slice(0, -1).join('/');
    return { path: `${root}/${folder}/${name}.snk`, name: `${name}.snk` };
  },
  solutionConfigurations: (_tabId, solutionPath) =>
    import('./demoConfigurations').then((m) => m.read(solutionPath)),
  editConfigurations: (_tabId, solutionPath, operations) =>
    import('./demoConfigurations').then((m) => m.edit(solutionPath, operations)),
  projectTemplates: () => demoProjectTemplates(),
  newProject: (_tabId, solutionPath, spec) => demoNewProject(solutionPath, spec),
  migrateSolution: (_tabId, solutionPath) => demoMigrateSolution(solutionPath),
  // No system dialog in the browser: the dialogs offer the workspace's files instead.
  // No system dialog in the browser: files that would come from elsewhere on the disk.
  pickFiles: async (_root, kind) =>
    kind === 'any' ? ['/demo/downloads/logo.svg', '/demo/downloads/countries.csv'] : null,
  // Simulated file watcher (demoWatch.ts).
  watchWorkspace: demoWatch.watch,
  unwatchWorkspace: demoWatch.unwatch,
  onFsEvent: (listener) => demoWatch.listen(listener),
  // "Go to file": the demo files not ignored, scored as the engine does (demoFuzzy.ts).
  findFiles: async (roots, query, limit) => {
    const matches = roots
      .flatMap((root) =>
        bestPaths(
          (DEMO_FILES[root] ?? [])
            .filter((f) => !f.ignored && !demoExcluded(root, f.path))
            .map((f) => f.path),
          query,
          limit,
        ).map((m) => ({ root, ...m })),
      )
      .sort((a, b) => b.score - a.score || a.path.length - b.path.length)
      .slice(0, limit);
    return { matches, indexing: false };
  },
  // Simulated tasks and builds (demoProcess.ts).
  startProcess: demoProcess.start,
  stopProcess: demoProcess.stop,
  restartProcess: demoProcess.restart,
  stopTabProcesses: demoProcess.stopTab,
  onProcessEvent: (listener) => demoProcess.listen(listener),
  // Structured logs (demoLogs.ts, issue #57).
  openLogFile: demoLogs.openFile,
  createLog: demoLogs.create,
  appendLog: demoLogs.append,
  queryLog: demoLogs.query,
  logRows: demoLogs.rows,
  logFacets: demoLogs.facets,
  closeLog: demoLogs.close,
  closeTabLogs: demoLogs.closeTab,
  onLogEvent: (listener) => demoLogs.listen(listener),
  // Log sources, reception, traces and the .NET companion (demoLogSources.ts, issue #60).
  openLogs: demoLogs.open,
  addLogSource: demoLogs.addSource,
  removeLogSource: demoLogs.removeSource,
  setLogOffset: demoLogs.setOffset,
  logSources: demoLogs.sources,
  locateLog: demoLogs.locate,
  logTrace: demoLogs.trace,
  configureIngest: demoLogSources.configure,
  ingestStatus: demoLogSources.status,
  logStreams: demoLogSources.streams,
  removeLogStream: demoLogSources.removeStream,
  dotnetProcesses: demoLogSources.processes,
  profileDotnet: demoLogSources.profile,
  launchWithSql: demoLogSources.launch,
  stopCompanion: demoLogSources.stop,
  companionSessions: demoLogSources.sessions,
  // Loginu is never installed in the demo.
  locateLoginu: async () => null,
  openInLoginu: async () => {},
  discoverTasks: demoProcess.discover,
  nativeProjects: async () => ({ cargo: [], cmake: [] }),
  // Profiling: a simulated .NET application with a memory leak (demoDiagnostics.ts).
  diagProcesses: () => import('./demoDiagnostics').then((m) => m.processes()),
  killProcess: (pid) => import('./demoDiagnostics').then((m) => m.kill(pid)),
  // The demo runs "on macOS": no Visual Studio, and every generated file is up to date.
  t4VisualStudio: async () => null,
  filesModified: async (paths) => paths.map(() => null),
  diagRequestsStart: (pid) => import('./demoRequests').then((m) => m.start(pid)),
  diagRequestsRead: (id, since) => import('./demoRequests').then((m) => m.read(id, since)),
  diagRequestsStop: (id) => import('./demoRequests').then((m) => m.stop(id)),
  // The demo traces nothing for real: the same simulated requests, as if exported.
  tracedEnv: async () => ({}),
  tracedStart: () => import('./demoRequests').then((m) => m.start(0)),
  tracedRead: (id, since) => import('./demoRequests').then((m) => m.read(id, since)),
  tracedStop: (id) => import('./demoRequests').then((m) => m.stop(id)),
  diagUnsupported: (supported) => import('./demoDiagnostics').then((m) => m.unsupported(supported)),
  diagCountersStart: (pid, meters) =>
    import('./demoDiagnostics').then((m) => m.countersStart(pid, meters)),
  diagCountersRead: (id) => import('./demoDiagnostics').then((m) => m.countersRead(id)),
  diagCountersStop: async () => {},
  diagCpuStart: (pid) => import('./demoDiagnostics').then((m) => m.cpuStart(pid)),
  diagCpuStatus: (id) => import('./demoDiagnostics').then((m) => m.cpuStatus(id)),
  diagCpuStop: (id) => import('./demoDiagnostics').then((m) => m.cpuStop(id)),
  diagGpu: (pid) => import('./demoDiagnostics').then((m) => m.gpu(pid)),
  diagGcdump: (pid) => import('./demoDiagnostics').then((m) => m.gcdump(pid)),
  assemblyOutputs: (root) => import('./demoAssemblies').then((m) => m.outputs(root)),
  assemblyLoad: (path) => import('./demoAssemblies').then((m) => m.load(path)),
  assemblyMembers: (path, typeName) =>
    import('./demoAssemblies').then((m) => m.members(path, typeName)),
  assemblySearch: (paths, query) => import('./demoAssemblies').then((m) => m.search(paths, query)),
  assemblySaveProject: (path, directory) =>
    import('./demoAssemblies').then((m) => m.saveProject(path, directory)),
  assemblyFrame: (path, frame) => import('./demoAssemblies').then((m) => m.frame(path, frame)),
  assemblySymbols: (path) => import('./demoAssemblies').then((m) => m.symbols(path)),
  assemblySymbolsRemove: (path) => import('./demoAssemblies').then((m) => m.removeSymbols(path)),
  assemblyDecompile: (path, typeName, language, member) =>
    import('./demoAssemblies').then((m) => m.decompile(path, typeName, language, member)),
  readCustomTasks: demoProcess.readCustom,
  writeCustomTasks: demoProcess.writeCustom,
  // .NET Framework outside Windows: the compile check of Tailspin.Intranet (demoNetfx.ts).
  dotnetBuild: demoNetfx.build,
  // The fast up-to-date check: the demo's inputs change with each write to the simulated disk.
  dotnetBuildStamp: async (projects) => {
    const root = Object.keys(DEMO_FILES).find((r) => projects[0]?.startsWith(`${r}/`)) ?? '';
    return { hash: `demo-${demoChangesOf(root)}`, outputsExist: true, files: 120 };
  },
  dotnetCompileCheck: demoNetfx.check,
  netfxDiagnose: demoNetfx.diagnose,
  netfxRestore: demoNetfx.restore,
  // A download of the browser instead of the save dialog.
  saveText: async (defaultName, text) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: defaultName });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  },
  // A download in the browser: no path to open afterwards.
  saveTextAs: async (defaultPath, text) => {
    await demoBackend.saveText(defaultPath.split(/[\\/]/).pop() ?? 'note.txt', text);
    return null;
  },
  // Diagrams (demoDiagrams.ts, issue #54): the demo project files, a download for the PNG.
  diagramProjects: async (root, projects) =>
    structuredClone(await demoProjectFacts(root, projects)),
  saveBase64: async (defaultName, data) => {
    const link = Object.assign(document.createElement('a'), {
      href: `data:application/octet-stream;base64,${data}`,
      download: defaultName,
    });
    link.click();
    return true;
  },
  // Simulated test projects and runs (demoTests.ts, issue #45).
  testsDiscover: (root, request) => demoTests.discover(root, request),
  testsList: () => demoTests.list(),
  testsCommand: (root, request) => demoTests.command(root, request),
  testsResults: (_root, _project, resultsDir) => demoTests.results(resultsDir),
  coverageBranchChanges: (root) => demoTests.branchChanges(root),
  // WF3 migration assistant (demoWf3.ts, ADR 0020).
  wf3Read: (project) => demoWf3Read(project),
  wf3Convert: (request) => demoWf3Convert(request),
  wf3Hosts: (request) => demoWf3Hosts(request),
  // Entity Framework manager (demoEf.ts, ADR 0018).
  efDiscover: (root) => demoEf.discover(root),
  efProbe: (request) => demoEf.probe(request),
  efEdmxRead: (root, path) => demoEf.edmx(root, path),
  efMigrations: () => demoEf.migrations(),
  efContextInfo: () => demoEf.contextInfo(),
  efRun: (tabId, target, operation) => demoEf.run(tabId, target, operation),
  efDiagramRead: (root, context) => demoEf.diagramRead(root, context),
  efDiagramWrite: (root, positions) => demoEf.diagramWrite(root, positions),
  // coverlet.console is never needed in demo mode: the demo projects have their collector.
  onTestsEvent: () => () => {},
  // Simulated C#, TypeScript and Angular language servers (demoLsp.ts, demoTypescript.ts,
  // demoAngular.ts: server keys `angular`, `angular@<id>`).
  lspOpen: (tabId, language, root, _workspace, path, _version, text) =>
    lspOf(language).open(tabId, language, root, path, text),
  lspChange: (tabId, language, path, _version, changes) =>
    lspOf(language).change(tabId, language, path, changes),
  lspSaved: async () => {},
  lspClose: (tabId, language, path) => lspOf(language).close(tabId, language, path),
  lspRequest: async (tabId, language, path, _version, method, params) =>
    structuredClone(await lspOf(language).request(tabId, language, path, method, params)),
  lspCancel: async () => {},
  lspCapabilities: async (tabId, language) => lspOf(language).capabilities(tabId, language),
  lspRestart: (tabId, language) => lspOf(language).restart(tabId, language),
  lspCancelStart: async () => {},
  lspStop: async (tabId) => {
    await Promise.all([
      demoLsp.stop(tabId),
      demoAngular.stop(tabId),
      demoWeb.stop(tabId),
      demoArduino.stop(tabId),
    ]);
  },
  onLspEvent: (listener) => {
    const stops = [
      demoLsp.listen(listener),
      demoAngular.listen(listener),
      demoWeb.listen(listener),
      demoArduino.listen(listener),
    ];
    return () => stops.forEach((stop) => stop());
  },
  toolsStatus: async () => [
    ...(await demoLsp.toolsStatus()),
    ...demoAngular.toolsStatus(),
    ...demoWeb.toolsStatus(),
    ...demoArduino.toolsStatus(),
  ],
  pickToolsBundle: async () => null,
  importTools: async () => [],
  // Simulated debug sessions on Contoso.Shop: .NET (demoDebug.ts), Node.js and browsers
  // (demoJsDebug.ts).
  debugStart: demoDebug.start,
  debugCancelStart: async () => {},
  debugStop: demoDebug.stop,
  debugStopTab: demoDebug.stopTab,
  debugRequest: async (sessionId, command, args) =>
    structuredClone(
      await demoDebug.request(sessionId, command, (args ?? {}) as Record<string, unknown>),
    ),
  debugCancel: async () => {},
  debugProfileStart: async () => {},
  debugProfileStop: () => import('./demoDiagnostics').then((m) => m.jsProfile()),
  debugModulePath: async (_sessionId, moduleId) => demoDebug.modulePath(moduleId),
  debugSetBreakpoints: async (sessionId, path, breakpoints) =>
    structuredClone(await demoDebug.setBreakpoints(sessionId, path, breakpoints)),
  launchProfiles: demoDebug.launchProfiles,
  devCertificate: demoProcess.devCertificate,
  listProcesses: demoDebug.processes,
  // The simulated servers listen nowhere: a profile's page is never opened in the demo.
  debugWaitServer: async (url) => {
    await sleep(1500);
    throw { code: 'timeout', subject: url };
  },
  readLaunchConfigurations: demoDebug.readLaunch,
  writeLaunchConfigurations: demoDebug.writeLaunch,
  listBrowsers: async () => [
    { type: 'chrome', path: '/usr/bin/google-chrome' },
    { type: 'msedge' },
  ],
  onDebugEvent: (listener) => demoDebug.listen(listener),
  // Simulated NuGet feeds and projects (demoNuget.ts, issue #35).
  nugetCall: async (_tabId, solutionPath, method, params) =>
    structuredClone(
      method === 'nuget/frameworkCheck'
        ? ((await demoRetarget.check(solutionPath, params as FrameworkCheckParams)) as never)
        : await demoNuget.call(solutionPath, method, params),
    ),
  nugetCancel: async (requestId) => demoNuget.cancel(requestId),
  nugetRestore: (tabId, solutionPath, kind, projects) =>
    demoNuget.restore(tabId, solutionPath, kind, projects),
  // Simulated retargeting of a solution (demoRetarget.ts, issue #36).
  retargetFrameworks: (_tabId, solutionPath, projects) =>
    demoRetarget.frameworks(solutionPath, projects),
  retarget: (_tabId, solutionPath, request) => demoRetarget.apply(solutionPath, request),
  // File nesting and the .resx / .settings editors (issues #61, #62, demoResourceEngine.ts).
  ...demoResourceEngine,
  // Pattern templates (issue #55): a user folder with one template (demoTemplates.ts).
  templatesUserDir: async () => DEMO_USER_TEMPLATES,
  // Plugins: the sample "hello" plugin and a fake analyzer (demoPlugins.ts, issue #53).
  plugins: demoPlugins,
  // A simulated AI provider: a reply with a tool call and a multi-file edit (demoAi.ts, #58).
  ai: demoAi,
  // A simulated repository: Contoso.Shop on a feature branch (demoGit.ts, issue #75).
  git: demoGit,
  // Formatters, JSON schemas and exclusions (demoLanguages.ts, issue #72).
  languages: demoLanguages,
  // Decompiled `ILogger` and its SourceLink original (demoDecompiled.ts, issue #78).
  decompiled: demoDecompiled,
  // Boards of the Arduino ecosystem: an UNO and an ESP32 plugged in, simulated runs (demoBoards.ts).
  boards: demoBoards,
  // Serial Monitor: the UNO and the ESP32 talk (demoSerial.ts).
  serial: demoSerial,
  // USB devices: the same boards, a keyboard, a hub; a Pico plugged later (demoUsb.ts).
  usb: demoUsb,
};
