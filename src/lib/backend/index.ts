import type {
  EfContextInfo,
  EfDiagramPositions,
  EfDiscovery,
  EfMigration,
  EfModel,
  EfOperation,
  EfTarget,
  ProbeRequest,
  ProbeResult,
} from '../ef/types';
import type { Wf3Conversion, Wf3ConvertRequest } from '../wf3/conversion';
import type { Wf3HostsRequest, Wf3HostsResult } from '../wf3/host';
import type { Wf3ReadResult } from '../wf3/types';
import type {
  NpmAdvisory,
  NpmSearchHit,
  NpmSources,
  NpmVersionDetails,
  NpmVersions,
  PrerequisiteProbe,
  ScratchEvent,
  ScratchInfo,
  ScratchSpec,
  AppInfo,
  AttachedFolder,
  ImportSource,
  HistoryEntry,
  HistoryLabel,
  LaunchPath,
  JumpListEntry,
  NoteFile,
  ShellIntegration,
  BuildAction,
  BuildOptions,
  BuildStamp,
  CompileCheck,
  NetfxBuild,
  CustomTask,
  DapBreakpoint,
  BrowserInfo,
  DebugConfig,
  DebugEvent,
  DotnetEvaluation,
  DotnetStatus,
  GeneratedFiles,
  NestingInfo,
  DownloadProgress,
  NewProjectSpec,
  ProjectEdit,
  FileProperties,
  FilePropertiesEdit,
  FilePropertiesResult,
  FolderScan,
  ImportedEntry,
  ProjectEditResult,
  ProjectFacts,
  ProjectProperties,
  ProjectTemplate,
  SolutionOperation,
  SolutionProjectInfo,
  FileEntry,
  FindFilesResult,
  FsEvent,
  InstallOutcome,
  LaunchFile,
  LaunchProfile,
  DevCertificate,
  LogFacets,
  LogInfo,
  LogQuery,
  LogRow,
  LogUpdate,
  LogSourceSpec,
  LogSources,
  LogStreamInfo,
  LogTrace,
  IngestSettings,
  IngestStatus,
  DotnetProcessInfo,
  CompanionSession,
  SqlLaunchRequest,
  LspEvent,
  LspTextChange,
  NativeProjects,
  DiagProcess,
  DiagUnsupported,
  ConfigurationOperation,
  SolutionConfigurations,
  RequestsRead,
  CounterRead,
  CpuStatus,
  CpuProfile,
  HeapSnapshot,
  GpuSample,
  AssemblyInfo,
  AssemblyMember,
  DecompileLanguage,
  DecompiledFile,
  FrameDocument,
  AssemblySearchHit,
  AssemblySymbols,
  PackageTasks,
  ProcessEvent,
  ProcessInfo,
  ProcessSpec,
  SearchOptions,
  FileReplacements,
  ReplaceApplied,
  ReplaceEdit,
  ReplaceInput,
  SearchUpdate,
  Shell,
  SourceBreakpointSpec,
  TerminalEvent,
  TestDiscoverRequest,
  TestProject,
  TestCase,
  TestCommand,
  TestRunReport,
  BranchChanges,
  TestsEvent,
  TestRunRequest,
  TextEncoding,
  TextFile,
  FileHashes,
  RegexCheckResult,
  ToolStatus,
  UpdateInfo,
  VisualStudioT4,
  NetfxDiagnosis,
  TrustDecision,
  TrustedFolder,
  TrustStatus,
  Workspace,
} from '../types';
import type { NugetMethod, NugetMethods, NugetRestoreKind } from '../nuget/types';
import type { FrameworksFacts, RetargetRequest, RetargetResult } from '../retarget/types';
import type { PluginBackend } from '../../plugins/types';
import type { AiBackend } from '../ai/backend';
import type { GitBackend } from '../git/backend';
import type { LanguagesBackend } from '../languages/backend';
import type { DecompiledBackend } from '../decompiled';
import type { BoardsBackend } from '../boards/backend';
import type { SerialBackend, UsbBackend } from '../serial/backend';

/**
 * Contract between the UI and the engine. Two implementations:
 * - `tauri.ts`: the Rust engine through Tauri commands (`src-tauri/src/commands.rs`);
 * - `demo.ts`: simulated workspaces in memory, to develop and take screenshots of the whole
 *   UI in a browser (`npm run dev`), without Tauri.
 * Keep the three aligned with the Rust commands.
 */
export interface Backend {
  /** Version and platform of the application. */
  appInfo(): Promise<AppInfo>;
  /** Zoom of the window (text size, an accessibility setting): 1 = 100 %. */
  setZoom(scale: number): Promise<void>;
  /**
   * Opens a folder, a `.sln`, a `.slnx` or a project file, with the folders attached to it
   * (issue #38, saved by Baku per workspace path).
   */
  openWorkspace(path: string): Promise<Workspace>;
  /**
   * Replaces the folders attached to a workspace (`path`: what was opened), kept in Baku's
   * application data (`workspaces.json`), never in the solution.
   */
  saveAttachedFolders(path: string, attached: AttachedFolder[]): Promise<void>;
  /**
   * Whether the code of a root of a workspace may run (ADR 0023); `opened` is the folder or the
   * solution chosen: one that comes from the internet is asked about even in a trusted folder.
   * The engine refuses by itself (`workspace-untrusted`) what the UI would forget to ask.
   */
  trustStatus(root: string, opened: string): Promise<TrustStatus>;
  /** Records a decision for a folder and what it contains (`null`: forgotten, asked again). */
  setTrust(path: string, decision: TrustDecision | null): Promise<void>;
  /** Every folder decided about. */
  listTrust(): Promise<TrustedFolder[]>;
  /**
   * Asks the user for a folder (`folder`) or a solution / project file (`solution`) with the
   * system dialog; `null` when cancelled (always in demo mode).
   */
  pickWorkspace(kind: 'folder' | 'solution'): Promise<string | null>;
  /**
   * Entries of one directory of the workspace (`relative` = '' for the root), folders first.
   * `exclusions`: extra folder or file names to hide; `showIgnored`: list `.gitignore`d entries.
   */
  listFiles(
    root: string,
    relative: string,
    exclusions: string[],
    showIgnored: boolean,
  ): Promise<FileEntry[]>;
  /** Newer Baku version among its GitHub releases (`null`: up to date); prereleases if asked. */
  checkUpdate(prerelease: boolean): Promise<UpdateInfo | null>;
  /** Downloads and checks (digest, signature) the installer of `version` found by the last check. */
  downloadUpdate(version: string, onProgress: (progress: DownloadProgress) => void): Promise<void>;
  /** Launches the downloaded installer (Baku closes and restarts), or opens it. */
  installUpdate(): Promise<InstallOutcome>;
  /** Opens an `https://` address in the default browser. */

  /* Integrated terminal (`src-tauri/src/terminal.rs`). */
  /** Shells installed on the machine, the default one marked (`isDefault`). */
  listShells(): Promise<Shell[]>;
  /**
   * Starts a shell (`shellId` empty: the default one) in a pseudo-terminal owned by a main tab;
   * returns the terminal id. Its output and its end come through `onTerminalEvent`.
   */
  spawnTerminal(
    tabId: string,
    shellId: string,
    cwd: string,
    cols: number,
    rows: number,
  ): Promise<string>;
  /** Sends typed or pasted text to a terminal. */
  writeTerminal(id: string, data: string): Promise<void>;
  resizeTerminal(id: string, cols: number, rows: number): Promise<void>;
  killTerminal(id: string): Promise<void>;
  /** Kills every terminal of a main tab (the tab was closed). */
  killTabTerminals(tabId: string): Promise<void>;
  /**
   * Output and exit of every terminal, coalesced by the engine (one event per frame at most).
   * Returns the function that stops listening.
   */
  onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
  /** Opens a web link in the system browser (links of the terminal). */
  openUrl(url: string): Promise<void>;
  /**
   * Find in files under `root` (issue #19). Results come through `onUpdate` in batches (every
   * ~50 ms), then a final `{ done }` with the summary or the error (`invalid-pattern`…).
   * Resolves once the search has started, with the function that cancels it (a final
   * `{ done }` still follows, `stats.cancelled` set).
   */
  startSearch(
    root: string,
    options: SearchOptions,
    onUpdate: (update: SearchUpdate) => void,
  ): Promise<() => void>;
  /**
   * Replace in files (issue #71): the occurrences of the search `options` in `files` under
   * `root`, with their replacements (regex groups expanded). Files without any are left out.
   */
  previewReplace(
    root: string,
    options: SearchOptions,
    replacement: string,
    files: ReplaceInput[],
  ): Promise<FileReplacements[]>;
  /**
   * Applies edits to a file that is not open in the editor, if its text still has `digest`
   * (`changed-on-disk` otherwise); its encoding and line ends are kept. Returns the edits that
   * undo it.
   */
  applyReplace(
    root: string,
    path: string,
    digest: string,
    edits: ReplaceEdit[],
  ): Promise<ReplaceApplied>;
  /**
   * Reads a text file of the workspace (`path` relative to `root`, `/` separators) for the
   * editor. Paths leaving the root are refused (`outside-workspace`); binary or undecodable
   * content is `invalid-data`.
   */
  readFile(root: string, path: string): Promise<TextFile>;
  /**
   * Hashes of a file (absolute path), read by blocks off the UI thread (developer toolbox);
   * a new call stops the previous one (`cancelled`).
   */
  hashFile(path: string, algorithms: readonly string[]): Promise<FileHashes>;
  /** Stops the file hash being computed. */
  cancelHash(): Promise<void>;
  /**
   * Settings folders of the other IDEs of the machine (VS Code, Rider, Visual Studio), for
   * "Import settings"; their files are read with `readFile` against the folder.
   */
  importSources(): Promise<ImportSource[]>;
  /** A settings file of another IDE chosen by the user (`null`: cancelled). */
  pickSettingsFile(): Promise<string | null>;
  /**
   * Paths Baku was asked to open and not opened yet (command line `baku .`, a solution opened
   * from the file manager, a second launch), handed over once.
   */
  takeLaunchPaths(): Promise<LaunchPath[]>;
  /** New paths to open (a second launch, macOS "open with"): call `takeLaunchPaths`. */
  onOpenRequest(listener: () => void): () => void;
  /**
   * Windows Jump List or macOS Dock menu (`src-tauri/src/jump_list.rs`): replaces the recent
   * workspaces with `entries`, most recent first, under `category` (title in the UI language,
   * Windows only); no-op on Linux. Returns the paths the user removed from the list since the
   * last update (always none on macOS).
   */
  setJumpList(category: string, entries: JumpListEntry[]): Promise<string[]>;

  /* Notes (`src-tauri/src/notes.rs`): untitled texts kept in the application data. */
  notes: {
    /** Every note, the most recently written first. */
    list(): Promise<NoteFile[]>;
    /** The text of a note (empty when it was never written). */
    read(id: string): Promise<string>;
    write(id: string, text: string): Promise<void>;
    remove(id: string): Promise<void>;
  };
  /** "Open in Baku" in the file manager's context menu: possible here, and present. */
  shellIntegration(): Promise<ShellIntegration>;
  /** Adds "Open in Baku" (`label` in the UI language) or removes it. */
  setShellIntegration(enabled: boolean, label: string): Promise<ShellIntegration>;

  /* Local history of the files (`src-tauri/src/history.rs`): a version kept at each save. */
  /**
   * Keeps `text` as the new version of a file, before it is written (the first time, the
   * version on the disk is kept too); `null` when nothing was kept (no change, too large).
   */
  historyRecord(
    root: string,
    path: string,
    text: string,
    label: HistoryLabel,
  ): Promise<HistoryEntry | null>;
  /** Versions of a file, the most recent first. */
  historyList(root: string, path: string): Promise<HistoryEntry[]>;
  historyRead(root: string, path: string, id: string): Promise<string>;
  /** npm packages: a search of the registry of a folder (its `.npmrc`), from a result. */
  npmSearch(folder: string, query: string, size?: number, from?: number): Promise<NpmSearchHit[]>;
  /** npm packages: the registries and `.npmrc` files of a folder. */
  npmSources(folder: string): Promise<NpmSources>;
  /** npm packages: versions, dist-tags and deprecations of each package. */
  npmMetadata(folder: string, names: string[]): Promise<NpmVersions[]>;
  /** npm packages: the details of one version. */
  npmVersion(folder: string, name: string, version: string): Promise<NpmVersionDetails>;
  /** npm packages: known vulnerabilities of versions (`npm audit`'s advisories), by package. */
  npmAdvisories(
    folder: string,
    packages: Record<string, string[]>,
  ): Promise<Record<string, NpmAdvisory[]>>;
  /** The tools Baku and the projects need, found or not (Settings › Prerequisites). */
  prerequisites(): Promise<PrerequisiteProbe[]>;
  /** C# scratches and the SQL console: starts a kernel (replacing the one of this id). */
  scratchStart(id: string, spec: ScratchSpec): Promise<ScratchInfo>;
  /** A request to a kernel: `run`, `sql`, `diagnose`, `complete`, `hover`. */
  scratchRequest<T = unknown>(
    id: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<T>;
  /** Stops a kernel (and its run). */
  scratchStop(id: string): Promise<void>;
  /** Dumps and console output of the kernels' runs, and their end. */
  onScratchEvent(listener: (event: ScratchEvent) => void): () => void;
  /**
   * Saves a text file of the workspace (atomic write); the encoding of the existing file is kept,
   * unless `encoding` is given (issue #63: "Save with encoding", `.editorconfig` `charset`).
   */
  writeFile(root: string, path: string, text: string, encoding?: TextEncoding): Promise<void>;

  /* File operations of the explorer (issue #31): paths relative to `root`, `/` separators,
     refused outside it (`outside-workspace`). The file watcher reports the changes. */
  /**
   * Creates a file with its content, and its missing parent folders; never replaces one
   * (`already-exists`); a name refused by a system is `invalid-name`.
   */
  createFile(root: string, path: string, text: string): Promise<void>;
  /** Creates a folder (and its missing parents). */
  createFolder(root: string, path: string): Promise<void>;
  /**
   * Renames or moves a file or folder to the exact path `to`: `already-exists` when taken
   * (except a change of case), `into-itself` for a folder moved into itself.
   */
  renameFile(root: string, from: string, to: string): Promise<void>;
  /**
   * Moves (`copy` false) or copies entries into the folder `dir` ('' = root), as a paste or a
   * drop: a conflict gets a free name (`Order (2).cs`). Returns the new paths, in order.
   */
  transferFiles(root: string, sources: string[], dir: string, copy: boolean): Promise<string[]>;
  /**
   * Copies files and folders of the disk (absolute paths) into the folder `dir` ('' = root), a
   * conflict getting a free name; an entry already in this folder stays as it is.
   */
  importFiles(root: string, sources: string[], dir: string): Promise<ImportedEntry[]>;
  /** Projects and loose files of a folder (relative to `root`, or absolute). */
  scanFolder(root: string, folder: string): Promise<FolderScan>;
  /** Moves entries to the system trash; `trash-failed` when the system has none for them. */
  trashFiles(root: string, paths: string[]): Promise<void>;
  /** Deletes entries permanently (only after `trash-failed`, with the user's consent). */
  deleteFiles(root: string, paths: string[]): Promise<void>;
  /** Shows an entry ('' = the root) selected in the file manager of the system. */
  revealFile(root: string, path: string): Promise<void>;
  /** .NET SDK, workspace host and MSBuild of a main tab; never starts the host. */
  dotnetStatus(tabId: string): Promise<DotnetStatus>;
  /**
   * MSBuild evaluation of projects (paths relative to the solution directory) by the workspace
   * host of the tab, started on first use; cached on disk. Slow (seconds): call it after
   * start-up, in small batches.
   */
  evaluateProjects(
    tabId: string,
    solutionPath: string,
    projectPaths: string[],
    configuration?: string,
  ): Promise<DotnetEvaluation>;
  /** Stops the workspace host of a tab (the tab was closed). */
  dotnetStop(tabId: string): Promise<void>;
  /**
   * Properties of a project (path relative to the workspace root) for its properties window
   * (issue #33): evaluated values and where each one is defined, per configuration for those
   * that depend on it. Starts the host of the tab if needed.
   */
  projectProperties(
    tabId: string,
    solutionPath: string,
    projectPath: string,
  ): Promise<ProjectProperties>;
  /**
   * Writes properties and project references with MSBuild's construction API (formatting and
   * comments kept), where each property is defined or in the project; answers the properties
   * evaluated again. The watcher reports the files written.
   */
  setProjectProperties(
    tabId: string,
    solutionPath: string,
    projectPath: string,
    edit: ProjectEdit,
  ): Promise<ProjectEditResult>;
  /**
   * Build action, copy to the output, custom tool and resource name of a file of a project
   * (paths relative to the workspace root), evaluated by the host.
   */
  fileProperties(
    tabId: string,
    solutionPath: string,
    projectPath: string,
    file: string,
  ): Promise<FileProperties>;
  /** Writes them in the project file with the fewest elements; answers them read again. */
  setFileProperties(
    tabId: string,
    solutionPath: string,
    projectPath: string,
    file: string,
    edit: FilePropertiesEdit,
  ): Promise<FilePropertiesResult>;
  /** Lists new files in a classic project; no effect on an SDK-style one (its globs do). */
  includeFiles(
    tabId: string,
    solutionPath: string,
    projectPath: string,
    files: string[],
  ): Promise<void>;
  /**
   * Changes the solution (`.sln` or `.slnx`, issue #34) by the host, ids and configurations
   * kept; never deletes a file. Reopen the workspace afterwards.
   */
  editSolution(tabId: string, solutionPath: string, operations: SolutionOperation[]): Promise<void>;
  /** The projects of a solution with the dependencies it sets (Project Dependencies). */
  solutionProjects(tabId: string, solutionPath: string): Promise<SolutionProjectInfo[]>;
  /** Project templates of `dotnet new` (listed once). */
  /**
   * Checks regular expressions with .NET itself (the C# editor's reference for what
   * `new Regex(pattern, options)` refuses); one result per pattern, in order.
   */
  checkRegexes(
    tabId: string,
    solutionPath: string,
    patterns: { pattern: string; options: string[] }[],
  ): Promise<RegexCheckResult[]>;
  /** A new strong name key (`<name>.snk`) next to a project (never over a file). */
  createKey(
    tabId: string,
    solutionPath: string,
    projectPath: string,
    name: string,
  ): Promise<{ path: string; name: string }>;
  /** The configuration manager's view of a solution (build types, platforms, project mappings). */
  solutionConfigurations(tabId: string, solutionPath: string): Promise<SolutionConfigurations>;
  /** Applies configuration manager operations, all or nothing; answers the new view. */
  editConfigurations(
    tabId: string,
    solutionPath: string,
    operations: ConfigurationOperation[],
  ): Promise<SolutionConfigurations>;
  projectTemplates(solutionPath: string): Promise<ProjectTemplate[]>;
  /** `dotnet new` then adds the project to the solution; answers its path relative to the root. */
  newProject(tabId: string, solutionPath: string, spec: NewProjectSpec): Promise<string>;
  /** Writes a `.sln` again as a `.slnx` next to it; answers the new path (`already-exists`). */
  migrateSolution(tabId: string, solutionPath: string): Promise<string>;
  /**
   * Asks for files with the system dialog, from `root` (`project`: project files only,
   * `assembly`: `.dll` / `.exe`); absolute paths, `null` when cancelled. The demo has no dialog:
   * `any` answers fictitious files outside the workspace, the others `null`.
   */
  pickFiles(root: string, kind: 'project' | 'assembly' | 'any'): Promise<string[] | null>;
  /**
   * Watches the workspace of a main tab (issues #14, #16): changes on disk come through
   * `onFsEvent`, in batches (300 ms of quiet, 2 s at most). No effect if the tab already
   * watches this root; another root replaces the previous watch. `tabId` is the key of the
   * watch: an attached folder is watched as `<tab id>@<folder id>` (store/fsWatch.ts).
   */
  watchWorkspace(tabId: string, root: string): Promise<void>;
  /** Stops watching the workspace of a main tab (the tab was closed). */
  unwatchWorkspace(tabId: string): Promise<void>;
  /** Changes on disk of every watched workspace. Returns the function that stops listening. */
  onFsEvent(listener: (event: FsEvent) => void): () => void;
  /**
   * "Go to file" (issue #41): the `limit` best files of the given roots (main root, attached
   * folders) for a fuzzy query, from the engine's index of each root (`.gitignore`-aware,
   * built in the background when the root is watched, kept up to date by the watcher).
   * `indexing`: a root is not fully indexed yet, ask again a little later.
   */
  findFiles(roots: string[], query: string, limit: number): Promise<FindFilesResult>;

  /* Tasks, builds and output (`src-tauri/src/process.rs`, issues #21 to #23). */
  /**
   * Starts a command (piped output, no terminal) owned by a main tab; returns the process id.
   * Its output (decoded entries, every ~50 ms) and its end come through `onProcessEvent`.
   * A missing program or folder is `not-found`.
   */
  startProcess(tabId: string, spec: ProcessSpec): Promise<string>;
  /** Stops a process and its children (process tree); its exit event follows. */
  stopProcess(id: string): Promise<void>;
  /** Stops a process, waits for its end, starts the same command again; returns the new id. */
  restartProcess(id: string): Promise<string>;
  /** Stops every process of a main tab (the tab was closed). */
  stopTabProcesses(tabId: string): Promise<void>;
  /** Output and exit of every process. Returns the function that stops listening. */
  onProcessEvent(listener: (event: ProcessEvent) => void): () => void;

  /* Structured logs (`src-tauri/src/logs.rs`, issue #57). */
  /**
   * Opens a log file of a root (`path` relative to `root`) for a main tab and follows it
   * (`onLogEvent`); `profile` names a profile of the kit, `null` detects it.
   */
  openLogFile(tabId: string, root: string, path: string, profile: string | null): Promise<LogInfo>;
  /** A document fed with the lines of an Output channel (`appendLog`). */
  createLog(tabId: string, profile: string | null): Promise<LogInfo>;
  appendLog(id: string, lines: string[]): Promise<LogUpdate>;
  /** Applies filters; rejected with `cancelled` when a newer query replaced this one. */
  queryLog(id: string, query: LogQuery): Promise<LogInfo>;
  /** Rows of the filtered view from `start` (2 000 at most). */
  logRows(id: string, start: number, count: number): Promise<LogRow[]>;
  logFacets(id: string): Promise<LogFacets>;
  closeLog(id: string): Promise<void>;
  /** Closes the log documents of a closed main tab. */
  closeTabLogs(tabId: string): Promise<void>;
  /** Updates of the followed files. Returns the function that stops listening. */
  onLogEvent(listener: (update: LogUpdate) => void): () => void;
  /* Log sources, network reception, traces and the .NET companion (issue #60). */
  /** Opens a view of several sources (files and folders of `root` or absolute, streams). */
  openLogs(tabId: string, root: string, sources: LogSourceSpec[]): Promise<LogInfo>;
  addLogSource(id: string, root: string, source: LogSourceSpec): Promise<LogUpdate>;
  /** Removes a source, or a followed folder and its files. */
  removeLogSource(id: string, target: { source: number } | { folder: number }): Promise<LogUpdate>;
  /** Clock offset (minutes) of a source, or of a folder and its files. */
  setLogOffset(
    id: string,
    target: { source: number } | { folder: number },
    minutes: number,
  ): Promise<LogUpdate>;
  logSources(id: string): Promise<LogSources>;
  /** Position of an event in the filtered view (`null`: filtered out). */
  locateLog(id: string, source: number, index: number): Promise<number | null>;
  /** The trace of an event (its trace id in every source); `null` without one. */
  logTrace(id: string, source: number, index: number): Promise<LogTrace | null>;
  /** Applies the reception settings (nothing listens while every port is off). */
  configureIngest(settings: IngestSettings): Promise<IngestStatus>;
  ingestStatus(): Promise<IngestStatus>;
  /** Streams received (one per sender). */
  logStreams(): Promise<LogStreamInfo[]>;
  removeLogStream(name: string): Promise<boolean>;
  /** .NET processes (Loginu's companion; `path`: set in Settings, empty: found). */
  dotnetProcesses(path: string): Promise<DotnetProcessInfo[]>;
  /** Profiles a .NET process (its stacks arrive as a stream: HTTP reception needed). */
  profileDotnet(path: string, pid: number, name: string): Promise<CompanionSession>;
  /** Starts a .NET application with SQL capture (EF queries as a stream). */
  launchWithSql(path: string, request: SqlLaunchRequest): Promise<CompanionSession>;
  stopCompanion(id: number): Promise<void>;
  companionSessions(): Promise<CompanionSession[]>;
  /** Loginu's executable when it is installed (`null` otherwise, always in demo mode). */
  locateLoginu(): Promise<string | null>;
  /** Starts Loginu with a file of a root. */
  openInLoginu(root: string, path: string): Promise<void>;
  /** Scripts of every `package.json` of a workspace (root first, `node_modules` skipped). */
  discoverTasks(root: string): Promise<PackageTasks[]>;
  /* Profiling (ADR 0012): the diagnostics host, started on first use. */
  diagProcesses(): Promise<DiagProcess[]>;
  /** Follows the requests of an ASP.NET Core process (EventPipe, no change to it). */
  diagRequestsStart(pid: number): Promise<{ id: string }>;
  /** The requests finished since `since` (their `seq`). */
  diagRequestsRead(id: string, since: number): Promise<RequestsRead>;
  diagRequestsStop(id: string): Promise<void>;
  /**
   * The environment of a run traced by OpenTelemetry's automatic instrumentation as `service`
   * (.NET Framework applications, ADR 0012): the instrumentation downloaded on first use.
   */
  tracedEnv(service: string): Promise<Record<string, string>>;
  /** Follows the requests a traced run exports as `service`. */
  tracedStart(service: string): Promise<{ id: string }>;
  tracedRead(id: string, since: number): Promise<RequestsRead>;
  tracedStop(id: string): Promise<void>;
  /** The .NET processes not in `supported` (the profilable ones), each with why it is not. */
  diagUnsupported(supported: number[]): Promise<DiagUnsupported[]>;
  /** Counters of a process: `System.Runtime`, and the `System.Diagnostics.Metrics` meters named. */
  diagCountersStart(pid: number, meters?: string[]): Promise<{ id: string }>;
  diagCountersRead(id: string): Promise<CounterRead>;
  diagCountersStop(id: string): Promise<void>;
  diagCpuStart(pid: number): Promise<{ id: string }>;
  diagCpuStatus(id: string): Promise<CpuStatus>;
  diagCpuStop(id: string): Promise<CpuProfile>;
  /** The GPU's load for a process (`null`: no source on this machine). */
  diagGpu(pid: number): Promise<GpuSample | null>;
  /** A GC heap snapshot of a process (a full GC in it). */
  diagGcdump(pid: number): Promise<HeapSnapshot>;
  /** The newest build output of each project (`projects` relative to `root`), for the explorer. */
  assemblyOutputs(root: string, projects: string[]): Promise<string[]>;
  /** Assembly explorer (ADR 0015): an assembly's types (`not-an-assembly`… as `diagnostics-failed`). */
  assemblyLoad(path: string): Promise<AssemblyInfo>;
  /** Members of a type of an assembly (its reflection name). */
  assemblyMembers(path: string, typeName: string): Promise<AssemblyMember[]>;
  /** Members of the assemblies whose name contains `query` (200 at most). */
  assemblySearch(paths: string[], query: string): Promise<AssemblySearchHit[]>;
  /** An assembly decompiled as a project into an empty or new folder; answers the `.csproj`. */
  assemblySaveProject(path: string, directory: string): Promise<string>;
  /**
   * A debugger frame without source (ADR 0015): the type of its method decompiled to C#, from
   * the frame's name as the debugger writes it (`System.Linq.Enumerable.ToList<int>()`).
   */
  assemblyFrame(path: string, frame: string): Promise<FrameDocument>;
  /**
   * Decompiles a type, or one of its members, to C# or IL; answers the absolute path of the
   * read-only document written (opened as a `decompiled:` location). In C#, an assembly with
   * generated symbols answers their source of the type, with the member's line.
   */
  assemblyDecompile(
    path: string,
    typeName: string,
    language: DecompileLanguage,
    member?: { token: number; name: string },
  ): Promise<DecompiledFile>;
  /**
   * Generates debugging symbols for an assembly without its own (ADR 0015): a PDB written next
   * to it, its sources in Baku's cache (`diagnostics-failed` with `noDebugDirectory`,
   * `symbolsExist` or `notWritable` as subject).
   */
  assemblySymbols(path: string): Promise<AssemblySymbols>;
  /** Removes the symbols generated for an assembly (its PDB only while it is Baku's). */
  assemblySymbolsRemove(path: string): Promise<void>;
  /** Cargo workspaces and CMake projects of a workspace (ADR 0021). */
  nativeProjects(root: string): Promise<NativeProjects>;
  /** Custom tasks of a workspace (`.baku/tasks.json`); none when the file does not exist. */
  readCustomTasks(root: string): Promise<CustomTask[]>;
  writeCustomTasks(root: string, tasks: CustomTask[]): Promise<void>;
  /**
   * `dotnet build | rebuild | clean` of a solution or project (absolute path) for a main tab,
   * output decoded by the kit's `dotnet-build` profile; returns the process id.
   * `dotnet-sdk-missing` without a .NET SDK. .NET Framework projects are built per `netfx`:
   * Visual Studio's MSBuild (issue #69) or the compile check (issue #37).
   */
  dotnetBuild(
    tabId: string,
    target: string,
    action: BuildAction,
    configuration?: string,
    netfx?: NetfxBuild,
    /** Target framework (issue #73). A solution with projects unloaded in the explorer is built
     * through a solution filter without them (`.baku/projects.json`, read by the engine). */
    options?: BuildOptions,
  ): Promise<string>;
  /**
   * Fast up-to-date check: the stamp of the inputs of projects (absolute project files) and of
   * extra files (their imports), and whether the outputs exist.
   */
  dotnetBuildStamp(projects: string[], files: string[], outputs: string[]): Promise<BuildStamp>;
  /** Stops a process by its id (the profiler's "Stop the process"); Baku itself is refused. */
  killProcess(pid: number): Promise<void>;
  /**
   * Visual Studio's T4 tools (`TextTransform.exe`, the include folders of its templates);
   * `null` outside Windows or without Visual Studio.
   */
  t4VisualStudio(): Promise<VisualStudioT4 | null>;
  /** Last modification of files (absolute paths, ms since the epoch); `null`: missing. */
  filesModified(paths: string[]): Promise<(number | null)[]>;
  /** How a build of `target` builds its .NET Framework projects; `null`: the usual build. */
  dotnetCompileCheck(target: string, netfx?: NetfxBuild): Promise<CompileCheck | null>;
  /**
   * The .NET Framework diagnostic of a workspace (Settings › Prerequisites); `null` without a
   * .NET Framework project.
   */
  netfxDiagnose(target: string): Promise<NetfxDiagnosis | null>;
  /**
   * Restores the reference assemblies and `packages.config` packages of a workspace's
   * .NET Framework projects, as a process of the tab (its id; `null`: nothing to restore).
   */
  netfxRestore(tabId: string, target: string): Promise<string | null>;
  /** Asks where to save a text (system dialog) and writes it; false when cancelled. */
  saveText(defaultName: string, text: string): Promise<boolean>;
  /**
   * Asks where to save a text (system dialog, opened at `defaultPath`) and writes it in UTF-8:
   * the path chosen, `null` when cancelled (a note's "Save as").
   */
  saveTextAs(defaultPath: string, text: string): Promise<string | null>;
  /* Diagrams (issue #54, `src-tauri/src/diagrams.rs`). */
  /** Project files read for the dependency diagram (paths relative to `root`), without MSBuild. */
  diagramProjects(root: string, projects: string[]): Promise<ProjectFacts[]>;
  /** Asks where to save a binary file (`data` in base64: a PNG) and writes it; false: cancelled. */
  saveBase64(defaultName: string, data: string): Promise<boolean>;
  /* Unit tests (issue #45, `src-tauri/src/testing.rs`), driven by store/tests.ts. */
  /**
   * Test projects of a root (workspace or attached folder) with their tests from the sources
   * (cached per file: cheap to call again after a change or a build).
   */
  testsDiscover(root: string, request: TestDiscoverRequest): Promise<TestProject[]>;
  /**
   * Tests that `--list-tests` finds in a built .NET project besides those of `project.tests`
   * (names cached per build); slow (it starts the test host).
   */
  testsList(root: string, project: TestProject, configuration?: string): Promise<TestCase[]>;
  /**
   * Command of a run and the folder of its report: started with `startProcess` (or handed to
   * a debugger), then read with `testsResults` once it has ended. With `request.coverage`,
   * coverlet.console may be downloaded first (progress to `tabId` through `onTestsEvent`).
   */
  testsCommand(root: string, request: TestRunRequest, tabId?: string): Promise<TestCommand>;
  /**
   * Report of an ended run (`output`: its text, read for Karma; `coverage`: its coverage
   * reports too, issue #77).
   */
  testsResults(
    root: string,
    project: TestProject,
    resultsDir: string,
    output: string | null,
    coverage?: boolean,
  ): Promise<TestRunReport>;
  /** Lines changed on the branch of a root's repository (diff coverage); `null` outside one. */
  coverageBranchChanges(root: string): Promise<BranchChanges | null>;
  /** Events of the test runs (`baku://tests`): coverlet.console being downloaded. */
  onTestsEvent(listener: (event: TestsEvent) => void): () => void;
  /* Entity Framework manager (ADR 0018, `src-tauri/src/ef.rs`). */
  /** Projects using EF (packages, contexts, migrations in the sources), `.edmx` files, tool. */
  efDiscover(root: string, projects: string[]): Promise<EfDiscovery>;
  /** Runs the probe on built assemblies (the startup project is built first by the UI). */
  efProbe(request: ProbeRequest): Promise<ProbeResult>;
  /** An `.edmx` file of the workspace, as a model. */
  efEdmxRead(root: string, path: string): Promise<EfModel>;
  /** Migrations of a context with their status (`dotnet ef migrations list --json`). */
  efMigrations(target: EfTarget): Promise<EfMigration[]>;
  /** Provider, server and database of a context (`dbcontext info`): never the password. */
  efContextInfo(target: EfTarget): Promise<EfContextInfo>;
  /** Starts an EF command for a tab (add, remove, script, update, scaffold, tool install). */
  efRun(tabId: string, target: EfTarget, operation: EfOperation): Promise<string>;
  /** Diagram positions of a context (`.baku/ef/<Context>.diagram.json`), `null` before any. */
  efDiagramRead(root: string, context: string): Promise<EfDiagramPositions | null>;
  efDiagramWrite(root: string, positions: EfDiagramPositions): Promise<void>;
  /* WF3 migration assistant (ADR 0020, `src-tauri/src/wf3.rs`). */
  /** The workflows of a WF3 project (absolute path), read statically by `Baku.Wf3`. */
  wf3Read(project: string): Promise<Wf3ReadResult>;
  /** Converts workflows (WF-M2): the files to write; nothing is written by the engine. */
  wf3Convert(request: Wf3ConvertRequest): Promise<Wf3Conversion>;
  /** The WF3 host code of the projects of a solution (WF-M4), for the migration report. */
  wf3Hosts(request: Wf3HostsRequest): Promise<Wf3HostsResult>;
  /* Language servers (issues #24–#26, `src-tauri/src/lsp.rs`), driven by src/editor/lsp.ts. */
  /**
   * Opens a document in the server of its language for a main tab; the server is started on
   * the first document (downloaded on first use): may take long, the editor never waits.
   * `root`: workspace folder; `workspace`: what the tab opened (folder, solution, project).
   */
  lspOpen(
    tabId: string,
    language: string,
    root: string,
    workspace: string,
    path: string,
    version: number,
    text: string,
  ): Promise<void>;
  /** Incremental changes of an open document; ignored while its server does not run. */
  lspChange(
    tabId: string,
    language: string,
    path: string,
    version: number,
    changes: LspTextChange[],
  ): Promise<void>;
  lspSaved(tabId: string, language: string, path: string): Promise<void>;
  lspClose(tabId: string, language: string, path: string): Promise<void>;
  /**
   * LSP request (`textDocument/…`, `completionItem/resolve`) about a document at `version`:
   * the engine adds `textDocument`, and a relative `path` next to every URI of the answer.
   * `null` while the server is not ready. `requestId` (unique) is what `lspCancel` takes.
   */
  lspRequest(
    tabId: string,
    language: string,
    path: string | null,
    version: number | null,
    method: string,
    params: unknown,
    requestId: number,
  ): Promise<unknown>;
  lspCancel(requestId: number): Promise<void>;
  /** `capabilities` of the running server (trigger characters, token legend), or `null`. */
  lspCapabilities(tabId: string, language: string): Promise<unknown>;
  /** Stops the server and forgets its failure: the next document starts it again. */
  lspRestart(tabId: string, language: string): Promise<void>;
  /** Cancels the download that starts a server. */
  lspCancelStart(tabId: string, language: string): Promise<void>;
  /** Stops the servers of a tab (closed). */
  lspStop(tabId: string): Promise<void>;
  /** States, progress, diagnostics of every server. Returns the function that stops listening. */
  onLspEvent(listener: (event: LspEvent) => void): () => void;
  /** Tools downloaded on first use, and whether they are installed. */
  toolsStatus(): Promise<ToolStatus[]>;
  /** Asks the user for an offline bundle of the tools (`npm run tools:bundle`); `null`: cancelled. */
  pickToolsBundle(): Promise<string | null>;
  /** Installs the tools of an offline bundle; returns their names. */
  importTools(path: string): Promise<string[]>;

  /* Debugging (issues #42, #43, `src-tauri/src/debug.rs`), driven by store/debug.ts. */
  /**
   * Starts a debug session for a main tab under the id the UI chose (unique; its adapter,
   * netcoredbg or js-debug, downloaded on first use, progress through `download` events);
   * resolves with that id once the program runs. The program's output comes through
   * `onProcessEvent` with the session id as process id, that of its child sessions too. js-debug
   * spawns child sessions (a Node process, a page): `started` events with their `parentId`.
   * `node-missing` without a recent enough Node.js, `browser-missing` without the browser.
   */
  debugStart(tabId: string, sessionId: string, config: DebugConfig): Promise<string>;
  /** Cancels what the starting sessions of a tab wait for (a download, a dev server). */
  debugCancelStart(tabId: string): Promise<void>;
  /** Stops a session (a launched program ends, an attached one is detached); `ended` follows. */
  debugStop(sessionId: string): Promise<void>;
  /** Stops the sessions of a tab (closed). */
  debugStopTab(tabId: string): Promise<void>;
  /**
   * A DAP request to a session (`stackTrace`, `scopes`, `variables`, `evaluate`, `continue`,
   * `next`, `stepIn`, `stepOut`, `pause`, `threads`, `exceptionInfo`…): its body as it is, paths
   * absolute. `requestId` (unique) is what `debugCancel` takes.
   */
  debugRequest(
    sessionId: string,
    command: string,
    args: unknown,
    requestId: number,
  ): Promise<unknown>;
  debugCancel(requestId: number): Promise<void>;
  /** Starts a CPU profile of a JavaScript session (js-debug, a Node process or a page). */
  debugProfileStart(sessionId: string): Promise<void>;
  /** Stops it and reads the profile (the `.cpuprofile` js-debug wrote), in the Profiler's shape. */
  debugProfileStop(sessionId: string): Promise<CpuProfile>;
  /** File of a module of a session (a frame's `moduleId`), `null` when unknown (ADR 0015). */
  debugModulePath(sessionId: string, moduleId: string): Promise<string | null>;
  /** Replaces the breakpoints of a file (absolute path) in a running session. */
  debugSetBreakpoints(
    sessionId: string,
    path: string,
    breakpoints: SourceBreakpointSpec[],
  ): Promise<{ breakpoints: DapBreakpoint[] }>;
  /** Launch profiles of a project (absolute path of its project file). */
  launchProfiles(project: string): Promise<LaunchProfile[]>;
  /** State of the HTTPS development certificate (`dotnet dev-certs`); changes nothing. */
  devCertificate(): Promise<DevCertificate>;
  /** Processes of the machine (owner, session, kind), for "attach to a process". */
  listProcesses(): Promise<ProcessInfo[]>;
  /** Waits until a web server answers (`timeout` after three minutes), then resolves. */
  debugWaitServer(url: string): Promise<void>;
  /** Launch configurations of a workspace (`.baku/launch.json`; empty when absent). */
  readLaunchConfigurations(root: string): Promise<LaunchFile>;
  writeLaunchConfigurations(root: string, file: LaunchFile): Promise<void>;
  /** Chrome and Edge on this machine, found or not. */
  listBrowsers(): Promise<BrowserInfo[]>;
  /** Events of every debug session. Returns the function that stops listening. */
  onDebugEvent(listener: (event: DebugEvent) => void): () => void;

  /* NuGet package manager (issue #35, `src-tauri/src/nuget.rs`, shapes in lib/nuget/types.ts). */
  /**
   * A `nuget/*` method of the tab's workspace host (started if needed): sources, search,
   * versions, details, installed packages, edits. `requestId` (unique) is what `nugetCancel`
   * takes; a cancelled call fails with `cancelled`.
   */
  nugetCall<M extends NugetMethod>(
    tabId: string,
    solutionPath: string,
    method: M,
    params: NugetMethods[M]['params'],
    requestId: number,
  ): Promise<NugetMethods[M]['result']>;
  nugetCancel(requestId: number): Promise<void>;
  /**
   * Restores packages as a process of the tab (output through `onProcessEvent`): `dotnet
   * restore` of the solution, or the host's restore of `packages.config` projects (paths
   * relative to the workspace root). Returns the process id.
   */
  nugetRestore(
    tabId: string,
    solutionPath: string,
    kind: NugetRestoreKind,
    projects: string[],
  ): Promise<string>;

  /* Retargeting of the solution (issue #36, `src-tauri/src/retarget.rs`, lib/retarget/types.ts). */
  /** Frameworks of projects (paths relative to the root), where each is defined, `global.json`. */
  retargetFrameworks(
    tabId: string,
    solutionPath: string,
    projects: string[],
  ): Promise<FrameworksFacts>;
  /** New frameworks, package updates and `global.json` in one operation, all or nothing. */
  retarget(tabId: string, solutionPath: string, request: RetargetRequest): Promise<RetargetResult>;

  /* File nesting and the .NET resource editors (issues #61, #62, src-tauri/src/resources.rs). */
  /** `.filenesting.json` of the root and of the projects (relative paths), their `DependentUpon`. */
  nestingRead(root: string, projects: string[]): Promise<NestingInfo>;
  /** A file of the workspace in base64 (8 MB at most): image previews of the `.resx` editor. */
  readBase64(root: string, path: string): Promise<string>;
  /** Creates a binary file of the workspace from base64 (a pasted image, issue #74; 8 MB). */
  createBase64(root: string, path: string, data: string): Promise<void>;
  /**
   * Regenerates the `Designer.cs` of a saved `.resx` (path relative to `root`) by the tab's
   * workspace host, when its project asks for it (`Generator`, `StronglyTypedLanguage`).
   */
  generateResxDesigner(tabId: string, root: string, path: string): Promise<GeneratedFiles>;
  /** After a `.settings` is saved: `App.config` / `Web.config` and `Settings.Designer.cs`. */
  generateSettings(tabId: string, root: string, path: string): Promise<GeneratedFiles>;

  /* Pattern templates (issue #55, lib/templates/). */
  /** Folder of the user's own templates (`<app config>/templates`), created if missing. */
  templatesUserDir(): Promise<string>;

  /* Plugins (ADR 0010, issue #53, `src-tauri/src/plugins.rs`), driven by src/plugins/. */
  plugins: PluginBackend;

  /* AI chat panel (issue #58, `src-tauri/src/ai.rs`, lib/ai/backend.ts), driven by store/aiChat.ts. */
  ai: AiBackend;

  /* Git state and the Gitsune hand-off (issue #75, `src-tauri/src/git.rs`, lib/git/backend.ts). */
  git: GitBackend;
  /* Formatters, JSON schemas and exclusions (issue #72, lib/languages/backend.ts). */
  languages: LanguagesBackend;
  /* Documents of assemblies and their SourceLink sources (issue #78, `src-tauri/src/
     decompiled.rs`, lib/decompiled.ts). */
  decompiled: DecompiledBackend;
  /* Boards of the Arduino ecosystem (ADR 0019, `src-tauri/src/arduino.rs`, lib/boards/backend.ts). */
  boards: BoardsBackend;
  /* Serial Monitor (ADR 0019, E-M2, `src-tauri/src/serial.rs`, lib/serial/backend.ts). */
  serial: SerialBackend;
  /* USB devices and hotplug (ADR 0019, E-M2, `src-tauri/src/usb.rs`, nusb). */
  usb: UsbBackend;
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// React tip: a top-level `await` in a module is resolved before any component that imports it
// renders, so components can use `backend` synchronously, without a context provider.
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;

export const inDemo = !isTauri;
