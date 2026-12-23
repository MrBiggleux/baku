import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open, save } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type {
  EfContextInfo,
  EfDiagramPositions,
  EfDiscovery,
  EfMigration,
  EfModel,
  ProbeResult,
} from '../ef/types';
import type { Wf3Conversion } from '../wf3/conversion';
import type { Wf3HostsResult } from '../wf3/host';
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
  AppInfo,
  FileReplacements,
  ReplaceApplied,
  BuildStamp,
  CompileCheck,
  CustomTask,
  DapBreakpoint,
  BrowserInfo,
  DebugEvent,
  DotnetEvaluation,
  DotnetStatus,
  GeneratedFiles,
  NestingInfo,
  DownloadProgress,
  FileProperties,
  FilePropertiesResult,
  FolderScan,
  ImportedEntry,
  ProjectEditResult,
  ProjectFacts,
  ProjectProperties,
  ProjectTemplate,
  FileEntry,
  FileMatches,
  FindFilesResult,
  FsEvent,
  InstallOutcome,
  LaunchFile,
  LaunchProfile,
  DevCertificate,
  LogFacets,
  LogInfo,
  LogRow,
  LogUpdate,
  LogSources,
  LogStreamInfo,
  LogTrace,
  IngestStatus,
  DotnetProcessInfo,
  CompanionSession,
  LspEvent,
  NativeProjects,
  DiagProcess,
  DiagUnsupported,
  SolutionConfigurations,
  SolutionProjectInfo,
  RequestsRead,
  CounterRead,
  CpuStatus,
  CpuProfile,
  HeapSnapshot,
  GpuSample,
  AssemblyInfo,
  AssemblySymbols,
  DecompiledFile,
  AssemblyMember,
  FrameDocument,
  AssemblySearchHit,
  PackageTasks,
  ProcessEvent,
  ProcessSpec,
  ProcessInfo,
  SearchOptions,
  SearchStats,
  SearchUpdate,
  Shell,
  TerminalEvent,
  TestProject,
  TestCase,
  TestCommand,
  TestRunReport,
  BranchChanges,
  TestsEvent,
  TextFile,
  FileHashes,
  RegexCheckResult,
  ImportSource,
  HistoryEntry,
  LaunchPath,
  NoteFile,
  ShellIntegration,
  ToolStatus,
  UpdateInfo,
  VisualStudioT4,
  NetfxDiagnosis,
  TrustedFolder,
  TrustStatus,
  Workspace,
} from '../types';
import type { NugetMethods } from '../nuget/types';
import type {
  BranchInfo,
  FileBlame,
  FileHistory,
  GitEvent,
  GitInfo,
  GitStatus,
  LineChange,
} from '../git/types';
import type { FrameworksFacts, RetargetResult } from '../retarget/types';
import type { PluginBackend, PluginEvent } from '../../plugins/types';
import type { AiStreamChunk, DeviceCode } from '@bestiaire/ai';
import type { AiBackend } from '../ai/backend';
import type { LanguagesBackend } from '../languages/backend';
import type { ExternalDocument, SourceDocuments } from '../decompiled';
import type { Backend } from './index';
import type {
  ArduinoCore,
  ArduinoLibrary,
  ArduinoStatus,
  Board,
  BoardPort,
  BoardsBackend,
  BoardsEvent,
  Sketch,
} from '../boards/backend';
import type {
  SerialBackend,
  SerialEvent,
  SerialSession,
  UsbBackend,
  UsbDevice,
  UsbEvent,
} from '../serial/backend';

/**
 * Rust engine through the Tauri commands (`src-tauri/src/commands.rs`). Tauri converts
 * camelCase argument names into snake_case on the Rust side. Failures are structured errors
 * `{ code, subject?, detail? }` (`baku_core::Error`).
 */
export const tauriBackend: Backend = {
  appInfo: () => invoke<AppInfo>('app_info'),
  // Webview zoom (permission `core:webview:allow-set-webview-zoom`, capabilities/default.json).
  setZoom: (scale) => getCurrentWebview().setZoom(scale),
  openWorkspace: (path) => invoke<Workspace>('workspace_open', { path }),
  saveAttachedFolders: (path, attached) =>
    invoke<void>('workspace_save_attached', { path, attached }),
  trustStatus: (root, opened) => invoke<TrustStatus>('trust_status', { root, opened }),
  setTrust: (path, decision) => invoke<void>('trust_set', { path, decision }),
  listTrust: () => invoke<TrustedFolder[]>('trust_list'),
  pickWorkspace: async (kind) => {
    const picked = await open(
      kind === 'folder'
        ? { directory: true }
        : {
            filters: [
              { name: 'Solution', extensions: ['sln', 'slnx', 'csproj', 'fsproj', 'vbproj'] },
            ],
          },
    );
    return typeof picked === 'string' ? picked : null;
  },
  listFiles: (root, relative, exclusions, showIgnored) =>
    invoke<FileEntry[]>('files_list', { root, relative, exclusions, showIgnored }),
  checkUpdate: (prerelease) => invoke<UpdateInfo | null>('update_check', { prerelease }),
  downloadUpdate: (version, onProgress) => {
    // A channel streams the progress of this download only (no global event to filter).
    const channel = new Channel<DownloadProgress>();
    channel.onmessage = onProgress;
    return invoke<void>('update_download', { version, onProgress: channel });
  },
  installUpdate: () => invoke<InstallOutcome>('update_install'),
  // Permission `opener:allow-open-url` (https only, capabilities/default.json).
  // Integrated terminal (`src-tauri/src/terminal.rs`).
  listShells: () => invoke<Shell[]>('terminal_shells'),
  spawnTerminal: (tabId, shellId, cwd, cols, rows) =>
    invoke<string>('terminal_spawn', { tabId, shellId, cwd, cols, rows }),
  writeTerminal: (id, data) => invoke('terminal_write', { id, data }),
  resizeTerminal: (id, cols, rows) => invoke('terminal_resize', { id, cols, rows }),
  killTerminal: (id) => invoke('terminal_kill', { id }),
  killTabTerminals: (tabId) => invoke('terminal_kill_tab', { tabId }),
  onTerminalEvent: (listener) => {
    // `listen` is asynchronous: stopping before it is ready stops as soon as it is.
    const stop = listen<TerminalEvent>('baku://terminal', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // Permission `opener:allow-open-url` (http, https, mailto: capabilities/default.json).
  openUrl: (url) => openUrl(url),
  startSearch,
  // Replace in files (`search.rs`, issue #71).
  previewReplace: (root, options, replacement, files) =>
    invoke<FileReplacements[]>('search_replace_preview', { root, options, replacement, files }),
  applyReplace: (root, path, digest, edits) =>
    invoke<ReplaceApplied>('search_replace_apply', { root, path, digest, edits }),
  readFile: (root, path) => invoke<TextFile>('files_read', { root, path }),
  hashFile: (path, algorithms) => invoke<FileHashes>('tools_hash_file', { path, algorithms }),
  cancelHash: () => invoke<void>('tools_hash_cancel'),
  importSources: () => invoke<ImportSource[]>('import_sources'),
  takeLaunchPaths: () => invoke<LaunchPath[]>('launch_paths_take'),
  setJumpList: (category, entries) => invoke<string[]>('jump_list_set', { category, entries }),
  notes: {
    list: () => invoke<NoteFile[]>('notes_list'),
    read: (id) => invoke<string>('notes_read', { id }),
    write: (id, text) => invoke<void>('notes_write', { id, text }),
    remove: (id) => invoke<void>('notes_remove', { id }),
  },
  shellIntegration: () => invoke<ShellIntegration>('shell_integration_status'),
  setShellIntegration: (enabled, label) =>
    invoke<ShellIntegration>('shell_integration_set', { enabled, label }),
  historyRecord: (root, path, text, label) =>
    invoke<HistoryEntry | null>('history_record', { root, path, text, label }),
  historyList: (root, path) => invoke<HistoryEntry[]>('history_list', { root, path }),
  historyRead: (root, path, id) => invoke<string>('history_read', { root, path, id }),
  prerequisites: () => invoke<PrerequisiteProbe[]>('prerequisites_check'),
  npmSearch: (folder, query, size, from) =>
    invoke<NpmSearchHit[]>('npm_search', { folder, query, size, from }),
  npmSources: (folder) => invoke<NpmSources>('npm_sources', { folder }),
  npmMetadata: (folder, names) => invoke<NpmVersions[]>('npm_metadata', { folder, names }),
  npmVersion: (folder, name, version) =>
    invoke<NpmVersionDetails>('npm_version', { folder, name, version }),
  npmAdvisories: (folder, packages) =>
    invoke<Record<string, NpmAdvisory[]>>('npm_advisories', { folder, packages }),
  scratchStart: (id, spec) => invoke<ScratchInfo>('scratch_start', { id, spec }),
  scratchRequest: <T>(id: string, method: string, params: Record<string, unknown>) =>
    invoke<T>('scratch_request', { id, method, params }),
  scratchStop: (id) => invoke<void>('scratch_stop', { id }),
  onScratchEvent: (listener) => {
    const stop = listen<ScratchEvent>('baku://scratch', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  onOpenRequest: (listener) => {
    const stop = listen('baku://open', () => listener());
    return () => void stop.then((unlisten) => unlisten());
  },
  pickSettingsFile: async () => {
    const picked = await open({
      filters: [{ name: 'Settings', extensions: ['json', 'vssettings', 'xml'] }],
    });
    return typeof picked === 'string' ? picked : null;
  },
  writeFile: (root, path, text, encoding) =>
    invoke<void>('files_write', { root, path, text, encoding: encoding ?? null }),
  // File operations of the explorer (`commands.rs`, issue #31).
  createFile: (root, path, text) => invoke<void>('files_create', { root, path, text }),
  createFolder: (root, path) => invoke<void>('files_create_dir', { root, path }),
  renameFile: (root, from, to) => invoke<void>('files_rename', { root, from, to }),
  transferFiles: (root, sources, dir, copy) =>
    invoke<string[]>('files_transfer', { root, sources, dir, copy }),
  importFiles: (root, sources, dir) =>
    invoke<ImportedEntry[]>('files_import', { root, sources, dir }),
  scanFolder: (root, folder) => invoke<FolderScan>('files_scan_folder', { root, folder }),
  trashFiles: (root, paths) => invoke<void>('files_trash', { root, paths }),
  deleteFiles: (root, paths) => invoke<void>('files_delete', { root, paths }),
  // Revealed by the engine (path checked inside the root), not by the opener's JS API.
  revealFile: (root, path) => invoke<void>('files_reveal', { root, path }),
  dotnetStatus: (tabId) => invoke<DotnetStatus>('dotnet_status', { tabId }),
  evaluateProjects: (tabId, solutionPath, projectPaths, configuration) =>
    invoke<DotnetEvaluation>('dotnet_evaluate_projects', {
      tabId,
      solutionPath,
      projectPaths,
      configuration: configuration ?? null,
    }),
  dotnetStop: (tabId) => invoke<void>('dotnet_stop', { tabId }),
  // Properties window and solution editing (issues #33, #34), by the workspace host.
  projectProperties: (tabId, solutionPath, projectPath) =>
    invoke<ProjectProperties>('dotnet_project_properties', { tabId, solutionPath, projectPath }),
  setProjectProperties: (tabId, solutionPath, projectPath, edit) =>
    invoke<ProjectEditResult>('dotnet_set_project_properties', {
      tabId,
      solutionPath,
      projectPath,
      edit,
    }),
  fileProperties: (tabId, solutionPath, projectPath, file) =>
    invoke<FileProperties>('dotnet_file_properties', { tabId, solutionPath, projectPath, file }),
  setFileProperties: (tabId, solutionPath, projectPath, file, edit) =>
    invoke<FilePropertiesResult>('dotnet_set_file_properties', {
      tabId,
      solutionPath,
      projectPath,
      file,
      edit,
    }),
  includeFiles: async (tabId, solutionPath, projectPath, files) => {
    await invoke('dotnet_include_files', { tabId, solutionPath, projectPath, files });
  },
  editSolution: async (tabId, solutionPath, operations) => {
    await invoke('dotnet_solution_edit', { tabId, solutionPath, operations });
  },
  solutionProjects: (tabId, solutionPath) =>
    invoke<{ projects: SolutionProjectInfo[] }>('dotnet_solution_load', {
      tabId,
      solutionPath,
    }).then((solution) => solution.projects),
  checkRegexes: (tabId, solutionPath, patterns) =>
    invoke<RegexCheckResult[]>('dotnet_check_regexes', { tabId, solutionPath, patterns }),
  createKey: (tabId, solutionPath, projectPath, name) =>
    invoke<{ path: string; name: string }>('dotnet_create_key', {
      tabId,
      solutionPath,
      projectPath,
      name,
    }),
  solutionConfigurations: (tabId, solutionPath) =>
    invoke<SolutionConfigurations>('dotnet_solution_configurations', { tabId, solutionPath }),
  editConfigurations: (tabId, solutionPath, operations) =>
    invoke<SolutionConfigurations>('dotnet_edit_configurations', {
      tabId,
      solutionPath,
      operations,
    }),
  projectTemplates: (solutionPath) =>
    invoke<ProjectTemplate[]>('dotnet_project_templates', { solutionPath }),
  newProject: (tabId, solutionPath, spec) =>
    invoke<string>('dotnet_new_project', {
      tabId,
      solutionPath,
      template: spec.template,
      name: spec.name,
      directory: spec.directory,
      language: spec.language ?? null,
      folder: spec.folder ?? null,
    }),
  migrateSolution: (tabId, solutionPath) =>
    invoke<string>('dotnet_solution_migrate', { tabId, solutionPath }),
  pickFiles: async (root, kind) => {
    const picked = await open({
      multiple: true,
      defaultPath: root,
      filters:
        kind === 'project'
          ? [
              {
                name: 'Project',
                extensions: ['csproj', 'fsproj', 'vbproj', 'esproj', 'sqlproj', 'proj'],
              },
            ]
          : kind === 'assembly'
            ? [{ name: 'Assembly', extensions: ['dll', 'exe', 'winmd'] }]
            : undefined,
    });
    if (!picked) return null;
    return Array.isArray(picked) ? picked : [picked];
  },
  // File watchers, one per main tab (`src-tauri/src/watch.rs`).
  watchWorkspace: (tabId, root) => invoke<void>('watch_start', { tabId, root }),
  unwatchWorkspace: (tabId) => invoke<void>('watch_stop', { tabId }),
  findFiles: (roots, query, limit) =>
    invoke<FindFilesResult>('files_find', { roots, query, limit }),
  onFsEvent: (listener) => {
    const stop = listen<FsEvent>('baku://fs', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // Tasks, builds and output (`src-tauri/src/process.rs`).
  startProcess: (tabId, spec) => invoke<string>('process_start', { tabId, spec }),
  stopProcess: (id) => invoke<void>('process_stop', { id }),
  restartProcess: (id) => invoke<string>('process_restart', { id }),
  stopTabProcesses: (tabId) => invoke<void>('process_stop_tab', { tabId }),
  onProcessEvent: (listener) => {
    const stop = listen<ProcessEvent>('baku://process', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // Structured logs (`src-tauri/src/logs.rs`, issue #57).
  openLogFile: (tabId, root, path, profile) =>
    invoke<LogInfo>('logs_open_file', { tabId, root, path, profile }),
  createLog: (tabId, profile) => invoke<LogInfo>('logs_create', { tabId, profile }),
  appendLog: (id, lines) => invoke<LogUpdate>('logs_append', { id, lines }),
  queryLog: (id, query) => invoke<LogInfo>('logs_query', { id, query }),
  logRows: (id, start, count) => invoke<LogRow[]>('logs_rows', { id, start, count }),
  logFacets: (id) => invoke<LogFacets>('logs_facets', { id }),
  closeLog: (id) => invoke<void>('logs_close', { id }),
  closeTabLogs: (tabId) => invoke<void>('logs_close_tab', { tabId }),
  onLogEvent: (listener) => {
    const stop = listen<LogUpdate>('baku://logs', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  openLogs: (tabId, root, sources) => invoke<LogInfo>('logs_open', { tabId, root, sources }),
  addLogSource: (id, root, source) => invoke<LogUpdate>('logs_add_source', { id, root, source }),
  removeLogSource: (id, target) =>
    invoke<LogUpdate>('logs_remove_source', {
      id,
      source: 'source' in target ? target.source : null,
      folder: 'folder' in target ? target.folder : null,
    }),
  setLogOffset: (id, target, minutes) =>
    invoke<LogUpdate>('logs_set_offset', {
      id,
      source: 'source' in target ? target.source : null,
      folder: 'folder' in target ? target.folder : null,
      minutes,
    }),
  logSources: (id) => invoke<LogSources>('logs_sources', { id }),
  locateLog: (id, source, index) => invoke<number | null>('logs_locate', { id, source, index }),
  logTrace: (id, source, index) => invoke<LogTrace | null>('logs_trace', { id, source, index }),
  configureIngest: (settings) => invoke<IngestStatus>('logs_ingest_configure', { settings }),
  ingestStatus: () => invoke<IngestStatus>('logs_ingest_status'),
  logStreams: () => invoke<LogStreamInfo[]>('logs_streams'),
  removeLogStream: (name) => invoke<boolean>('logs_remove_stream', { name }),
  dotnetProcesses: (path) => invoke<DotnetProcessInfo[]>('logs_dotnet_processes', { path }),
  profileDotnet: (path, pid, name) =>
    invoke<CompanionSession>('logs_dotnet_profile', { path, pid, name }),
  launchWithSql: (path, request) =>
    invoke<CompanionSession>('logs_dotnet_launch', { path, request }),
  stopCompanion: (id) => invoke<void>('logs_dotnet_stop', { id }),
  companionSessions: () => invoke<CompanionSession[]>('logs_dotnet_sessions'),
  locateLoginu: () => invoke<string | null>('loginu_locate'),
  openInLoginu: (root, path) => invoke<void>('loginu_open', { root, path }),
  discoverTasks: (root) => invoke<PackageTasks[]>('tasks_discover', { root }),
  nativeProjects: (root) => invoke<NativeProjects>('native_projects', { root }),
  diagProcesses: () => invoke<DiagProcess[]>('diagnostics_processes'),
  diagRequestsStart: (pid) => invoke<{ id: string }>('diagnostics_requests_start', { pid }),
  diagRequestsRead: (id, since) => invoke<RequestsRead>('diagnostics_requests_read', { id, since }),
  diagRequestsStop: (id) => invoke<void>('diagnostics_requests_stop', { id }),
  tracedEnv: (service) => invoke<Record<string, string>>('traced_env', { service }),
  tracedStart: (service) => invoke<{ id: string }>('traced_start', { service }),
  tracedRead: (id, since) => invoke<RequestsRead>('traced_read', { id, since }),
  tracedStop: (id) => invoke<void>('traced_stop', { id }),
  diagUnsupported: (supported) =>
    invoke<DiagUnsupported[]>('diagnostics_unsupported', { supported }),
  diagCountersStart: (pid, meters) =>
    invoke<{ id: string }>('diagnostics_counters_start', { pid, meters: meters ?? null }),
  diagCountersRead: (id) => invoke<CounterRead>('diagnostics_counters_read', { id }),
  diagCountersStop: (id) => invoke<void>('diagnostics_counters_stop', { id }),
  diagCpuStart: (pid) => invoke<{ id: string }>('diagnostics_cpu_start', { pid }),
  diagCpuStatus: (id) => invoke<CpuStatus>('diagnostics_cpu_status', { id }),
  diagCpuStop: (id) => invoke<CpuProfile>('diagnostics_cpu_stop', { id }),
  diagGpu: (pid) => invoke<GpuSample | null>('diagnostics_gpu', { pid }),
  diagGcdump: (pid) => invoke<HeapSnapshot>('diagnostics_gcdump', { pid }),
  assemblyOutputs: (root, projects) => invoke<string[]>('decompiler_outputs', { root, projects }),
  assemblyLoad: (path) => invoke<AssemblyInfo>('decompiler_load', { path }),
  assemblyMembers: (path, typeName) =>
    invoke<AssemblyMember[]>('decompiler_members', { path, typeName }),
  assemblySearch: (paths, query) =>
    invoke<AssemblySearchHit[]>('decompiler_search', { paths, query }),
  assemblySaveProject: (path, directory) =>
    invoke<string>('decompiler_save_project', { path, directory }),
  assemblyFrame: (path, frame) => invoke<FrameDocument>('decompiler_frame', { path, frame }),
  assemblySymbols: (path) => invoke<AssemblySymbols>('decompiler_symbols', { path }),
  assemblySymbolsRemove: (path) => invoke<void>('decompiler_symbols_remove', { path }),
  assemblyDecompile: (path, typeName, language, member) =>
    invoke<DecompiledFile>('decompiler_open', {
      path,
      typeName,
      language,
      member: member?.token ?? null,
      memberName: member?.name ?? null,
    }),
  readCustomTasks: (root) => invoke<CustomTask[]>('tasks_custom_read', { root }),
  writeCustomTasks: (root, tasks) => invoke<void>('tasks_custom_write', { root, tasks }),
  dotnetBuild: (tabId, target, action, configuration, netfx, options) =>
    invoke<string>('dotnet_build', {
      tabId,
      target,
      action,
      configuration: configuration ?? null,
      netfx: netfx ?? null,
      options: options ?? null,
    }),
  killProcess: (pid) => invoke<void>('process_kill', { pid }),
  t4VisualStudio: () => invoke<VisualStudioT4 | null>('t4_visual_studio'),
  filesModified: (paths) => invoke<(number | null)[]>('files_modified', { paths }),
  dotnetBuildStamp: (projects, files, outputs) =>
    invoke<BuildStamp>('dotnet_build_stamp', { projects, files, outputs }),
  dotnetCompileCheck: (target, netfx) =>
    invoke<CompileCheck | null>('dotnet_compile_check', { target, netfx: netfx ?? null }),
  netfxDiagnose: (target) => invoke<NetfxDiagnosis | null>('netfx_diagnose', { target }),
  netfxRestore: (tabId, target) => invoke<string | null>('netfx_restore', { tabId, target }),
  saveText: async (defaultName, text) => {
    // Permission `dialog:allow-save` (capabilities/default.json).
    const path = await save({ defaultPath: defaultName });
    if (!path) return false;
    await invoke<void>('files_save_as', { path, text });
    return true;
  },
  saveTextAs: async (defaultPath, text) => {
    const path = await save({ defaultPath });
    if (!path) return null;
    await invoke<void>('files_save_as', { path, text });
    return path;
  },
  // Diagrams (`src-tauri/src/diagrams.rs`, issue #54).
  diagramProjects: (root, projects) =>
    invoke<ProjectFacts[]>('diagram_projects', { root, projects }),
  saveBase64: async (defaultName, data) => {
    const path = await save({ defaultPath: defaultName });
    if (!path) return false;
    await invoke<void>('files_save_base64', { path, data });
    return true;
  },
  // Unit tests (`src-tauri/src/testing.rs`, issue #45).
  testsDiscover: (root, request) => invoke<TestProject[]>('tests_discover', { root, request }),
  testsList: (root, project, configuration) =>
    invoke<TestCase[]>('tests_list', { root, project, configuration }),
  testsCommand: (root, request, tabId) =>
    invoke<TestCommand>('tests_command', { root, request, tabId }),
  testsResults: (root, project, resultsDir, output, coverage) =>
    invoke<TestRunReport>('tests_results', { root, project, resultsDir, output, coverage }),
  // Code coverage (issue #77, `src-tauri/src/testing.rs`).
  coverageBranchChanges: (root) =>
    invoke<BranchChanges | null>('coverage_branch_changes', { root }),
  // Entity Framework manager (ADR 0018, `src-tauri/src/ef.rs`).
  efDiscover: (root, projects) => invoke<EfDiscovery>('ef_discover', { root, projects }),
  efProbe: (request) => invoke<ProbeResult>('ef_probe', { request }),
  wf3Read: (project) => invoke<Wf3ReadResult>('wf3_read', { project }),
  wf3Convert: (request) => invoke<Wf3Conversion>('wf3_convert', { request }),
  wf3Hosts: (request) => invoke<Wf3HostsResult>('wf3_hosts', { request }),
  efEdmxRead: (root, path) => invoke<EfModel>('ef_edmx_read', { root, path }),
  efMigrations: (target) => invoke<EfMigration[]>('ef_migrations', { target }),
  efContextInfo: (target) => invoke<EfContextInfo>('ef_context_info', { target }),
  efRun: (tabId, target, operation) => invoke<string>('ef_run', { tabId, target, operation }),
  efDiagramRead: (root, context) =>
    invoke<EfDiagramPositions | null>('ef_diagram_read', { root, context }),
  efDiagramWrite: (root, positions) => invoke<void>('ef_diagram_write', { root, positions }),
  onTestsEvent: (listener) => {
    const stop = listen<TestsEvent>('baku://tests', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // Language servers and their tools (`src-tauri/src/lsp.rs`).
  lspOpen: (tabId, language, root, workspace, path, version, text) =>
    invoke<void>('lsp_open', { tabId, language, root, workspace, path, version, text }),
  lspChange: (tabId, language, path, version, changes) =>
    invoke<void>('lsp_change', { tabId, language, path, version, changes }),
  lspSaved: (tabId, language, path) => invoke<void>('lsp_saved', { tabId, language, path }),
  lspClose: (tabId, language, path) => invoke<void>('lsp_close', { tabId, language, path }),
  lspRequest: (tabId, language, path, version, method, params, requestId) =>
    invoke<unknown>('lsp_request', {
      tabId,
      language,
      path,
      version,
      method,
      params,
      requestId,
    }),
  lspCancel: (requestId) => invoke<void>('lsp_cancel', { requestId }),
  lspCapabilities: (tabId, language) => invoke<unknown>('lsp_capabilities', { tabId, language }),
  lspRestart: (tabId, language) => invoke<void>('lsp_restart', { tabId, language }),
  lspCancelStart: (tabId, language) => invoke<void>('lsp_cancel_start', { tabId, language }),
  lspStop: (tabId) => invoke<void>('lsp_stop', { tabId }),
  onLspEvent: (listener) => {
    const stop = listen<LspEvent>('baku://lsp', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  toolsStatus: () => invoke<ToolStatus[]>('tools_status'),
  pickToolsBundle: async () => {
    const picked = await open({ filters: [{ name: 'Baku tools', extensions: ['zip'] }] });
    return typeof picked === 'string' ? picked : null;
  },
  importTools: (path) => invoke<string[]>('tools_import', { path }),
  // Debugging (`src-tauri/src/debug.rs`).
  debugStart: (tabId, sessionId, config) =>
    invoke<string>('debug_start', { tabId, sessionId, config }),
  debugCancelStart: (tabId) => invoke<void>('debug_cancel_start', { tabId }),
  debugStop: (sessionId) => invoke<void>('debug_stop', { sessionId }),
  debugStopTab: (tabId) => invoke<void>('debug_stop_tab', { tabId }),
  debugProfileStart: (sessionId) => invoke<void>('debug_profile_start', { sessionId }),
  debugProfileStop: (sessionId) => invoke<CpuProfile>('debug_profile_stop', { sessionId }),
  debugModulePath: (sessionId, moduleId) =>
    invoke<string | null>('debug_module_path', { sessionId, moduleId }),
  debugRequest: (sessionId, command, args, requestId) =>
    invoke<unknown>('debug_request', { sessionId, command, arguments: args ?? {}, requestId }),
  debugCancel: (requestId) => invoke<void>('debug_cancel', { requestId }),
  debugSetBreakpoints: (sessionId, path, breakpoints) =>
    invoke<{ breakpoints: DapBreakpoint[] }>('debug_set_breakpoints', {
      sessionId,
      path,
      breakpoints,
    }),
  devCertificate: () => invoke<DevCertificate>('debug_dev_certificate'),
  launchProfiles: (project) => invoke<LaunchProfile[]>('debug_launch_profiles', { project }),
  listProcesses: () => invoke<ProcessInfo[]>('debug_processes'),
  debugWaitServer: (url) => invoke<void>('debug_wait_server', { url }),
  readLaunchConfigurations: (root) => invoke<LaunchFile>('debug_launch_read', { root }),
  writeLaunchConfigurations: (root, file) => invoke<void>('debug_launch_write', { root, file }),
  listBrowsers: () => invoke<BrowserInfo[]>('debug_browsers'),
  onDebugEvent: (listener) => {
    const stop = listen<DebugEvent>('baku://debug', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // NuGet package manager (issue #35, src-tauri/src/nuget.rs).
  nugetCall: <M extends keyof NugetMethods>(
    tabId: string,
    solutionPath: string,
    method: M,
    params: NugetMethods[M]['params'],
    requestId: number,
  ) =>
    invoke<NugetMethods[M]['result']>('nuget_call', {
      tabId,
      solutionPath,
      method,
      params,
      requestId,
    }),
  nugetCancel: (requestId) => invoke<void>('nuget_cancel', { requestId }),
  nugetRestore: (tabId, solutionPath, kind, projects) =>
    invoke<string>('nuget_restore', { tabId, solutionPath, kind, projects }),
  // Retargeting of the solution (issue #36, src-tauri/src/retarget.rs).
  retargetFrameworks: (tabId, solutionPath, projects) =>
    invoke<FrameworksFacts>('dotnet_retarget_frameworks', { tabId, solutionPath, projects }),
  retarget: (tabId, solutionPath, request) =>
    invoke<RetargetResult>('dotnet_retarget', { tabId, solutionPath, request }),
  // File nesting and the .NET resource editors (issues #61, #62, src-tauri/src/resources.rs).
  nestingRead: (root, projects) => invoke<NestingInfo>('nesting_read', { root, projects }),
  readBase64: (root, path) => invoke<string>('files_read_base64', { root, path }),
  createBase64: (root, path, data) => invoke<void>('files_create_base64', { root, path, data }),
  generateResxDesigner: (tabId, root, path) =>
    invoke<GeneratedFiles>('dotnet_resx_generate', { tabId, root, path }),
  generateSettings: (tabId, root, path) =>
    invoke<GeneratedFiles>('dotnet_settings_generate', { tabId, root, path }),
  // Pattern templates (issue #55): the user's folder, read with files_list / files_read.
  templatesUserDir: () => invoke<string>('templates_user_dir'),
  plugins: tauriPlugins(),
  ai: tauriAi(),
  // Git state and the Gitsune hand-off (src-tauri/src/git.rs, issue #75).
  git: {
    info: (root) => invoke<GitInfo | null>('git_info', { root }),
    status: (root, paths) => invoke<GitStatus>('git_status', { root, paths }),
    lineChanges: (root, path, content) =>
      invoke<LineChange[]>('git_line_changes', { root, path, content }),
    blame: (root, path, content) => invoke<FileBlame>('git_blame', { root, path, content }),
    branches: (root) => invoke<BranchInfo[]>('git_branches', { root }),
    checkout: (root, name) => invoke<void>('git_checkout', { root, name }),
    fileHistory: (root, path, limit) =>
      invoke<FileHistory>('git_file_history', { root, path, limit }),
    fileAt: (root, revision, path) =>
      invoke<string | null>('git_file_at', { root, revision, path }),
    watch: (key, root) => invoke<void>('git_watch_start', { key, root }),
    unwatch: (key) => invoke<void>('git_watch_stop', { key }),
    onEvent: (listener) => {
      const stop = listen<GitEvent>('baku://git', (event) => listener(event.payload));
      return () => void stop.then((unlisten) => unlisten());
    },
    gitsuneInstalled: () => invoke<boolean>('gitsune_installed'),
    openGitsune: (url) => invoke<void>('gitsune_open', { url }),
  },
  languages: tauriLanguages(),
  boards: tauriBoards(),
  serial: tauriSerial(),
  usb: tauriUsb(),
  decompiled: {
    read: (path) => invoke<ExternalDocument>('decompiled_read', { path }),
    sourceLinkDocuments: (tabId, root, origin) =>
      invoke<SourceDocuments>('source_link_documents', {
        tabId,
        root,
        assembly: origin.assembly,
        file: origin.file,
        typeName: origin.typeName,
      }),
    sourceLinkFetch: (url, name, origin) =>
      invoke<string>('source_link_fetch', { url, name, origin }),
    setDecompiledSources: (on) => invoke<void>('lsp_decompiled_sources', { on }),
  },
};

/** Formatters, JSON schemas and exclusions (issue #72, src-tauri/src/languages.rs, lsp.rs). */
/** Boards of the Arduino ecosystem (`src-tauri/src/arduino.rs`, ADR 0019). */
function tauriBoards(): BoardsBackend {
  return {
    configure: (privateData, additionalUrls) =>
      invoke<void>('arduino_configure', { privateData, additionalUrls }),
    status: () => invoke<ArduinoStatus>('arduino_status'),
    install: (tabId) => invoke<ArduinoStatus>('arduino_install', { tabId }),
    cancelInstall: (tabId) => invoke<void>('arduino_cancel_install', { tabId }),
    updateIndex: () => invoke<void>('arduino_update_index'),
    sketches: (root) => invoke<Sketch[]>('arduino_sketches', { root }),
    setDefaults: (sketchDir, defaults) =>
      invoke<void>('arduino_set_defaults', { sketchDir, defaults }),
    boards: () => invoke<Board[]>('arduino_boards'),
    cores: () => invoke<ArduinoCore[]>('arduino_cores'),
    coreSearch: () => invoke<ArduinoCore[]>('arduino_core_search'),
    ports: () => invoke<BoardPort[]>('arduino_ports'),
    coreRun: (tabId, action, core, cwd) =>
      invoke<string>('arduino_core_run', { tabId, action, core, cwd }),
    libraries: (fqbn) => invoke<ArduinoLibrary[]>('arduino_libraries', { fqbn }),
    librarySearch: (query) => invoke<ArduinoLibrary[]>('arduino_library_search', { query }),
    libraryRun: (tabId, action, name, version, cwd) =>
      invoke<string>('arduino_library_run', { tabId, action, name, version, cwd }),
    exampleCopy: (source, destRoot) => invoke<string>('arduino_example_copy', { source, destRoot }),
    debugCommand: (sketchDir, fqbn) =>
      invoke<ProcessSpec>('arduino_debug_command', { sketchDir, fqbn }),
    watch: (tabId) => invoke<void>('arduino_watch', { tabId }),
    unwatch: (tabId) => invoke<void>('arduino_unwatch', { tabId }),
    compile: (tabId, sketchDir, options, firstLine) =>
      invoke<string>('arduino_compile', { tabId, sketchDir, options, firstLine }),
    upload: (tabId, sketchDir, options, firstLine) =>
      invoke<string>('arduino_upload', { tabId, sketchDir, options, firstLine }),
    stopRun: (id) => invoke<void>('arduino_run_stop', { id }),
    stopTab: (tabId) => invoke<void>('arduino_stop_tab', { tabId }),
    onEvent: (listener) => {
      const stop = listen<BoardsEvent>('baku://boards', (event) => listener(event.payload));
      return () => void stop.then((unlisten) => unlisten());
    },
  };
}

/** Serial Monitor (`src-tauri/src/serial.rs`, ADR 0019, E-M2). */
function tauriSerial(): SerialBackend {
  return {
    sessions: () => invoke<SerialSession[]>('serial_sessions'),
    open: (tabId, port, settings) =>
      invoke<SerialSession>('serial_open', { tabId, port, settings }),
    write: (id, data) => invoke<void>('serial_write', { id, data }),
    configure: (id, settings) => invoke<SerialSession>('serial_configure', { id, settings }),
    setSignals: (id, dtr, rts) => invoke<void>('serial_set_signals', { id, dtr, rts }),
    close: (id) => invoke<void>('serial_close', { id }),
    closeTab: (tabId) => invoke<void>('serial_close_tab', { tabId }),
    onEvent: (listener) => {
      const stop = listen<SerialEvent>('baku://serial', (event) => listener(event.payload));
      return () => void stop.then((unlisten) => unlisten());
    },
  };
}

/** USB devices and hotplug (`src-tauri/src/usb.rs`, ADR 0019, E-M2). */
function tauriUsb(): UsbBackend {
  return {
    devices: () => invoke<UsbDevice[]>('usb_devices'),
    watch: (on) => invoke<void>('usb_watch', { on }),
    onEvent: (listener) => {
      const stop = listen<UsbEvent>('baku://usb', (event) => listener(event.payload));
      return () => void stop.then((unlisten) => unlisten());
    },
  };
}

function tauriLanguages(): LanguagesBackend {
  return {
    schemaDownloads: (on) => invoke<void>('lsp_schema_downloads', { on }),
    formatDetect: (root, path) => invoke('format_detect', { root, path }),
    formatPrettier: (root, path, text) =>
      invoke<string | null>('format_prettier', { root, path, text }),
    formatDotnet: (root, path, text, style) =>
      invoke<string>('format_dotnet', { root, path, text, style }),
    setExclusions: (root, patterns) => invoke<void>('files_set_exclusions', { root, patterns }),
  };
}

/** AI chat panel (issue #58, src-tauri/src/ai.rs): the kit's AI layer, keys in the keychain. */
function tauriAi(): AiBackend {
  return {
    policy: () => invoke('ai_policy'),
    keyStatus: () => invoke('ai_key_status'),
    setKey: (provider, key) => invoke('ai_set_key', { provider, key }),
    check: (provider, key) => invoke('ai_check', { provider, key }),
    models: (target, key) => invoke('ai_models', { target, key }),
    stream: (opId, target, request, onChunk) => {
      const onEvent = new Channel<AiStreamChunk>();
      onEvent.onmessage = onChunk;
      return invoke('ai_stream', { opId, target, request, onEvent });
    },
    cancel: (opId) => invoke('ai_cancel', { opId }),
    copilotStatus: () => invoke('copilot_status'),
    copilotLogin: (onCode) => {
      const channel = new Channel<DeviceCode>();
      channel.onmessage = onCode;
      return invoke('copilot_login', { onCode: channel });
    },
    copilotLoginCancel: () => invoke('copilot_login_cancel'),
  };
}

/** Plugins (issue #53, src-tauri/src/plugins.rs): every call checked by the engine. */
function tauriPlugins(): PluginBackend {
  return {
    list: (workspace) => invoke('plugins_list', { workspace }),
    pick: async (kind) => {
      const picked = await open(
        kind === 'folder'
          ? { directory: true }
          : { filters: [{ name: 'Baku plugin', extensions: ['bakuplugin', 'zip'] }] },
      );
      return typeof picked === 'string' ? picked : null;
    },
    install: (path) => invoke('plugins_install', { path }),
    uninstall: (id) => invoke('plugins_uninstall', { id }),
    setEnabled: (id, workspace, enabled, approve) =>
      invoke('plugins_set_enabled', { id, workspace, enabled, approve }),
    setSettings: (id, values) => invoke('plugins_set_settings', { id, values }),
    secretSet: (id, name, value) => invoke('plugins_secret_set', { id, name, value }),
    secretHas: (id, name) => invoke('plugins_secret_has', { id, name }),
    secretDelete: (id, name) => invoke('plugins_secret_delete', { id, name }),
    workspaceContains: (root, patterns) => invoke('plugins_workspace_contains', { root, patterns }),
    entry: (call) => invoke('plugins_entry', { call }),
    stop: (id) => invoke('plugins_stop', { id }),
    cacheDir: (call) => invoke('plugins_cache_dir', { call }),
    fetch: (call, request) => invoke('plugins_fetch', { call, request }),
    deviceStart: (call, request) => invoke('plugins_device_start', { call, request }),
    devicePoll: (id, flowId) => invoke('plugins_device_poll', { id, flowId }),
    deviceCancel: (flowId) => invoke('plugins_device_cancel', { flowId }),
    processStart: (call, tabId, spec) => invoke('plugins_process_start', { call, tabId, spec }),
    nativeRequest: (call, method, params, requestId) =>
      invoke('plugins_native_request', { call, method, params: params ?? null, requestId }),
    nativeNotify: (call, method, params) =>
      invoke('plugins_native_notify', { call, method, params: params ?? null }),
    cancel: (requestId) => invoke('plugins_cancel', { requestId }),
    serviceCall: (call, service, method, params, requestId) =>
      invoke('plugins_service_call', {
        call,
        service,
        method,
        params: params ?? null,
        requestId,
      }),
    readFile: (call, area, path) => invoke('plugins_read_file', { call, area, path }),
    writeFile: (call, area, path, text) => invoke('plugins_write_file', { call, area, path, text }),
    listFiles: (call, dir) => invoke('plugins_list_files', { call, dir }),
    onEvent: (listener) => {
      const stop = listen<PluginEvent>('baku://plugin', (event) => listener(event.payload));
      return () => void stop.then((unlisten) => unlisten());
    },
    dismissalsRead: (root) => invoke('findings_dismissals_read', { root }),
    dismissalsWrite: (root, dismissed) => invoke('findings_dismissals_write', { root, dismissed }),
    repository: (root) => invoke('git_repo_info', { root }),
  };
}

/** Payload of the `baku://search` events (`src-tauri/src/search.rs`). */
interface SearchEvent {
  searchId: number;
  files?: FileMatches[];
  done?: boolean;
  stats?: SearchStats;
  error?: unknown;
}

/**
 * Find in files: listens to `baku://search` before starting, so that no batch is lost; events
 * received before the id is known are kept and replayed. One listener per search, removed at
 * its end.
 */
async function startSearch(
  root: string,
  options: SearchOptions,
  onUpdate: (update: SearchUpdate) => void,
): Promise<() => void> {
  let id: number | null = null;
  let finished = false;
  const early: SearchEvent[] = [];
  const handle = (event: SearchEvent) => {
    if (finished || event.searchId !== id) return;
    if (event.files?.length) onUpdate({ files: event.files });
    if (event.done) {
      finished = true;
      unlisten();
      onUpdate({ done: true, stats: event.stats, error: event.error });
    }
  };
  const unlisten = await listen<SearchEvent>('baku://search', ({ payload }) => {
    if (id === null) early.push(payload);
    else handle(payload);
  });
  try {
    id = await invoke<number>('search_start', { root, options });
  } catch (error) {
    unlisten();
    throw error;
  }
  for (const event of early.splice(0)) handle(event);
  return () => {
    if (!finished) void invoke('search_cancel', { searchId: id });
  };
}
