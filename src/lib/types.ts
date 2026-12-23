/*
 * Types of the contract between the UI and the engine (`src/lib/backend/index.ts`). Rust types
 * are serialised in camelCase, enums in kebab-case.
 */

/** Information about the running application (`app_info`). */
export interface AppInfo {
  version: string;
  platform: 'windows' | 'macos' | 'linux' | 'web';
}

/** What was opened (`baku_core::workspace::WorkspaceKind`). */
export type WorkspaceKind = 'folder' | 'sln' | 'slnx' | 'project';

/**
 * `web-site`: a Visual Studio "Web Site" (WCF services, ASP.NET sites without a project file):
 * its path is its folder (`Site/`).
 */
export type ProjectKind = 'c-sharp' | 'f-sharp' | 'visual-basic' | 'web-site' | 'other';

/** Node of the solution tree, in file order; paths relative to the workspace root, `/` separators. */
export type SolutionNode =
  | { type: 'folder'; name: string; children: SolutionNode[] }
  | { type: 'project'; name: string; path: string; kind: ProjectKind }
  | { type: 'file'; path: string };

export interface Solution {
  nodes: SolutionNode[];
  /** `Debug|Any CPU`… */
  configurations: string[];
}

/** What the user decided for a folder (ADR 0023, `baku_core::trust`). */
export type TrustDecision = 'trusted' | 'restricted';

/** Trust of a folder, the nearest decision above it included; `unknown`: never decided. */
export type TrustStatus = TrustDecision | 'unknown';

/** A folder of the user's decisions (Settings › General). */
export interface TrustedFolder {
  path: string;
  decision: TrustDecision;
}

/**
 * A folder attached to a workspace (issue #38, `baku_core::workspace::AttachedFolder`): saved by
 * Baku per workspace in its application data, never in the solution. Its files are addressed
 * as `@<id>/<path>` in the UI (src/lib/locations.ts).
 */
export interface AttachedFolder {
  /** Stable id: letters, digits, `-`, `_`. */
  id: string;
  /** Label shown in the explorer (the folder name, or renamed). */
  name: string;
  /** Absolute path. */
  path: string;
}

/** An opened workspace (`workspace_open`). */
export interface Workspace {
  kind: WorkspaceKind;
  name: string;
  /** What the user opened. */
  path: string;
  /** Root directory (the folder, or the directory of the file). */
  root: string;
  /** Empty for a folder: the explorer then shows the Files view. */
  solution: Solution;
  /** Attached folders, in display order. */
  attached: AttachedFolder[];
}

/** Entry of the Files view (`files_list`), one directory level at a time. */
export interface FileEntry {
  name: string;
  /** Relative to the workspace root, `/` separators. */
  path: string;
  isDir: boolean;
  /** Excluded by `.gitignore` (listed only when ignored files are shown). */
  ignored: boolean;
}

/** A version of a file in its local history (`baku_core::local_history::Entry`). */
export interface HistoryEntry {
  id: string;
  /** Milliseconds since the Unix epoch. */
  time: number;
  /** Bytes of the text. */
  size: number;
  /** `original`: the disk's version before Baku's first save; `restore`: saved after a restore. */
  label: HistoryLabel;
}

export type HistoryLabel = 'save' | 'original' | 'restore';

/** A path Baku was asked to open (`baku_core::launch_args::LaunchPath`). */
export interface LaunchPath {
  path: string;
  isDir: boolean;
}

/** A recent workspace of the Jump List or the Dock menu (`baku_core::jump_list::JumpListEntry`). */
export interface JumpListEntry {
  path: string;
  name: string;
  /** A folder (folder icon); otherwise a solution or a project (Baku's icon). */
  isFolder: boolean;
}

/** A note on the disk (`baku_core::notes::NoteFile`). */
export interface NoteFile {
  id: string;
  /** Size of the text, in bytes. */
  size: number;
  /** Last write, in milliseconds since the Unix epoch. */
  modifiedMs: number;
  /** First non-empty line, trimmed and shortened. */
  preview: string;
}

/** "Open in Baku" in the file manager (`baku_core::shell_integration::ShellIntegration`). */
export interface ShellIntegration {
  supported: boolean;
  installed: boolean;
}

/** Settings of another IDE of the machine (`baku_core::ide_import::ImportSource`). */
export interface ImportSource {
  ide: 'vscode' | 'rider' | 'visual-studio';
  /** Product and version: `Visual Studio Code`, `Rider 2025.2`, `Visual Studio 17.0`. */
  name: string;
  /** Its settings folder, read with `readFile`. */
  root: string;
  /** Files of the folder that exist (relative, `/` separators). */
  files: string[];
}

/** A file found by "Go to file" (`files_find`, issue #41). */
export interface FoundFile {
  /** Root it belongs to (the main root of a workspace, or an attached folder's path). */
  root: string;
  /** Relative to `root`, `/` separators. */
  path: string;
  score: number;
  /** Matched characters of `path` (UTF-16 indices), to highlight them. */
  positions: number[];
}

/** Answer of `files_find`. */
export interface FindFilesResult {
  /** Best matches first. */
  matches: FoundFile[];
  /** A root is still being indexed: asking again later finds more. */
  indexing: boolean;
}

/** Newer Baku version published on the downloads website (Bestiaire), `update_check`. */
export interface UpdateInfo {
  current: string;
  version: string;
  date: string | null;
  /** Release notes (Markdown). */
  notes: string;
  prerelease: boolean;
  /** Installer for this system; `null`: nothing to download here (website page). */
  file: { name: string; size: number } | null;
  /** The installer will be checked by signature (on top of its SHA-256 digest). */
  signed: boolean;
  /** In-place installation then restart (Windows, AppImage); otherwise the file is opened. */
  installs: boolean;
  pageUrl: string;
}

/** Download progress of an update (`update_download` channel), in bytes. */
export interface DownloadProgress {
  received: number;
  /** 0 when unknown. */
  total: number;
}

/** Outcome of the installation: restart, or file opened by the system. */
export type InstallOutcome = 'restarting' | 'opened';
/* ── Integrated terminal ─────────────────────────────────────────────────── */

/** Family of a shell (`baku_core::shells::ShellKind`). */
export type ShellKind =
  | 'cmd'
  | 'windows-powershell'
  | 'pwsh'
  | 'git-bash'
  | 'wsl'
  | 'bash'
  | 'zsh'
  | 'fish'
  | 'sh'
  | 'other';

/** A shell detected on the machine (`terminal_shells`). */
export interface Shell {
  /** Stable id, saved in the settings (`pwsh`, `git-bash`, `wsl:Ubuntu`, `zsh`…). */
  id: string;
  /** Product name, not translated. */
  name: string;
  program: string;
  args: string[];
  kind: ShellKind;
  /** Shell used when none is chosen. */
  isDefault: boolean;
}

/** Event of a terminal (`baku://terminal`): output text, or the end of the shell. */
export type TerminalEvent =
  { kind: 'data'; id: string; data: string } | { kind: 'exit'; id: string; code: number | null };
// ── Find in files (issue #19, `baku_core::search`) ──────────────────────────────────────────

/** What to search (`search_start`). Globs use the `.gitignore` syntax (`*.cs`, `src/**`). */
export interface SearchOptions {
  query: string;
  /** `query` is a regular expression; otherwise a literal text. */
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  /** Files to search; empty: all. */
  include: string[];
  /** Files and folders to skip. */
  exclude: string[];
  /** Also search what `.gitignore` excludes. */
  includeIgnored: boolean;
  /** Matches kept at most (engine default: 20 000). */
  maxResults?: number;
  /** Larger files are skipped, in bytes (engine default: 4 MiB). */
  maxFileSize?: number;
}

/** One match; columns and lengths in UTF-16 code units (JavaScript strings, editor). */
export interface LineMatch {
  /** 1-based. */
  line: number;
  /** 1-based column in the full line. */
  column: number;
  length: number;
  /** Preview of the line around the match (trimmed, `…` where cut). */
  text: string;
  /** Offset of the match in `text`. */
  start: number;
}

/** Matches of one file, in line order. */
export interface FileMatches {
  /** Relative to the searched root, `/` separators. */
  path: string;
  matches: LineMatch[];
}

/** Summary of a finished search. */
export interface SearchStats {
  /** Files with at least one match. */
  files: number;
  matches: number;
  /** Files read. */
  searched: number;
  /** The match limit was reached: other matches may exist. */
  limitHit: boolean;
  cancelled: boolean;
  elapsedMs: number;
}

/** What a running search reports: a batch of files, then its end (summary or error). */
export type SearchUpdate =
  { files: FileMatches[] } | { done: true; stats?: SearchStats; error?: unknown };
// ── Replace in files (issue #71, `baku_core::replace`) ──────────────────────────────────────

/** A file to preview: its editor text when open (unsaved edits), else read from disk. */
export interface ReplaceInput {
  path: string;
  text?: string;
}

/** One match and its replacement (1-based line, UTF-16 column and length). */
export interface ReplaceOccurrence {
  line: number;
  column: number;
  length: number;
  /** The replacement: regex groups expanded, line ends of the file. */
  text: string;
  /** The line without its end, cut around the match in a very long line. */
  lineText: string;
  /** UTF-16 offset of `lineText` in the line. */
  lineStart: number;
}

/** The occurrences of one file. */
export interface FileReplacements {
  path: string;
  /** Fingerprint of the text the occurrences were computed on. */
  digest: string;
  occurrences: ReplaceOccurrence[];
}

/** A text edit (1-based lines, UTF-16 columns, end excluded). */
export interface ReplaceEdit {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  text: string;
}

/** A file written by a replace: its new fingerprint and the edits that undo it. */
export interface ReplaceApplied {
  digest: string;
  undo: ReplaceEdit[];
}
/** Encoding of a text file (`baku_core::files::Encoding`), kept when it is saved. */
export type TextEncoding = 'utf8' | 'utf8-bom' | 'utf16le' | 'utf16be';

/** A text file read for the editor (`files_read`). */
export interface TextFile {
  /** Content without the byte order mark; line endings unchanged. */
  text: string;
  encoding?: TextEncoding;
  /** Above the large-file threshold (5 MB): read-only plain text, without highlighting. */
  tooLarge?: boolean;
}

/**
 * A batch of changes on the disk of a main tab's workspace (`baku://fs`, `src-tauri/src/watch.rs`).
 * Paths are relative to the workspace root, with `/`; `null` means "too many": everything may
 * have changed.
 */
export interface FsEvent {
  tabId: string;
  /** Directories whose listing changed (`''` is the root). */
  dirs: string[] | null;
  /** Files and folders created, deleted, renamed or written. */
  files: string[] | null;
}

// ── .NET workspace host (MSBuild evaluation, `src-tauri/src/dotnet_host.rs`) ──────────────

/** MSBuild found by the host in the installed .NET SDK. */
export interface MsbuildInfo {
  /** `17.8.43`. */
  version: string;
  /** `8.0.133`. */
  sdkVersion: string;
  path: string;
}

/** .NET on this machine and the host of a tab (`dotnet_status`); never starts the host. */
export interface DotnetStatus {
  /** A `dotnet` with at least one SDK was found. */
  sdkFound: boolean;
  dotnetPath: string | null;
  /** Installed SDK versions, oldest first. */
  sdks: string[];
  /** The host is installed with Baku (`npm run dotnet:build` in development). */
  hostAvailable: boolean;
  hostRunning: boolean;
  msbuild: MsbuildInfo | null;
}

/** Package reference after evaluation. */
export interface EvaluatedPackage {
  name: string;
  /** `VersionOverride`, `Version` or the central `PackageVersion`. */
  version?: string;
  /** Version from central package management (`Directory.Packages.props`). */
  central: boolean;
  /** Added by the SDK (`NETStandard.Library`…). */
  implicit: boolean;
}

/** An assembly or COM reference written in the workspace (issue #65). */
export interface EvaluatedAssembly {
  /** As written (`System.Web`, `Newtonsoft.Json, Version=…`): what removes it. */
  include: string;
  /** Relative to the project directory, `/` separators. */
  hintPath?: string;
  /** A COM reference (legacy projects). */
  com: boolean;
  /** Written in the project file (removable), not in an import. */
  inProject: boolean;
}

/** A project evaluated by MSBuild. */
export interface EvaluatedProject {
  /** As requested: relative to the solution directory, `/` separators. */
  path: string;
  /** Why the evaluation failed; the other fields are then empty. */
  error?: string;
  sdk?: string;
  /** Evaluated framework (single-target project). */
  targetFramework?: string;
  targetFrameworks: string[];
  outputType?: string;
  /** `ProjectTypeGuids` of a legacy project (`{349c5851-…}`: ASP.NET web application, #67). */
  projectTypeGuids?: string;
  assemblyName?: string;
  /** Absolute path of the output assembly (`TargetPath`), what the debugger launches. */
  targetPath?: string;
  rootNamespace?: string;
  langVersion?: string;
  nullable?: string;
  packageReferences: EvaluatedPackage[];
  /** Relative to the project directory, `/` separators. */
  projectReferences: string[];
  /** Assembly and COM references (issue #65); absent when there is none. */
  assemblyReferences?: EvaluatedAssembly[];
  /** Absent for the outer evaluation of a multi-targeted project. */
  items?: { compile: number; none: number; content: number };
  /** Imported files outside the SDK (`Directory.Build.props`…), absolute paths. */
  imports: string[];
  /** Items with a `DependentUpon` parent (file nesting, issue #61), relative to the root. */
  dependentUpon?: DependentFile[];
  durationMs: number;
  /** Served from the disk cache. */
  cached: boolean;
}

/** Result of `dotnet_evaluate_projects`, one project per requested path, in order. */
export interface DotnetEvaluation {
  projects: EvaluatedProject[];
  msbuild: MsbuildInfo | null;
  durationMs: number;
}

// ── Properties window (issue #33) and solution editing (issue #34): the workspace host's
// `project/properties`, `project/setProperties`, `solution/edit` (dotnet/Baku.WorkspaceHost/Model.cs)

/**
 * Where a property's value comes from: the project file, a file of the workspace it imports
 * (`Directory.Build.props`…), the SDK (a default), a global or environment property, or nowhere.
 */
export type PropertyOriginKind = 'project' | 'import' | 'sdk' | 'global' | 'environment' | 'none';

export interface PropertyOrigin {
  kind: PropertyOriginKind;
  /** Absolute path of the defining file. */
  file?: string;
  /** 1-based line of the definition. */
  line?: number;
  /** Conditions of the definition (element and property group). */
  condition?: string;
}

/** A property in one configuration. */
export interface PropertyValue {
  /** Evaluated value. */
  value?: string;
  /** Text written in the defining file of the workspace (`$(DefineConstants);FOO`): what is edited. */
  raw?: string;
  origin: PropertyOrigin;
}

/** A property of the window; `configurations` for those that depend on the build type. */
export interface ProjectProperty extends PropertyValue {
  name: string;
  configurations?: Record<string, PropertyValue>;
}

export interface ProjectReferenceInfo {
  /** Relative to the project directory, `/` separators. */
  path: string;
  /** Written in the project file (removable), not in an import. */
  inProject: boolean;
}

export interface ProjectPackage {
  name: string;
  version?: string;
  central: boolean;
  implicit: boolean;
}

/** Properties of a project (`dotnet_project_properties`). */
export interface ProjectProperties {
  /** Absolute path of the project file. */
  path: string;
  /** SDK-style project; a legacy one (`packages.config`…) is edited too. */
  sdkStyle: boolean;
  sdk?: string;
  /** Build types (`Debug`, `Release`…). */
  configurations: string[];
  properties: ProjectProperty[];
  projectReferences: ProjectReferenceInfo[];
  packages: ProjectPackage[];
  /** Packages read from `packages.config`. */
  packagesConfig: boolean;
  /** Files of the workspace imported by the project, absolute. */
  imports: string[];
  durationMs: number;
}

/**
 * Properties of a file of a project (`dotnet_file_properties`): the type and the metadata of its
 * MSBuild item. Absent values are not set.
 */
export interface FileProperties {
  /** Absolute path of the project file. */
  project: string;
  /** Relative to the project directory, `/` separators. */
  file: string;
  sdkStyle: boolean;
  /** `Compile`, `EmbeddedResource`…; absent: the project does not include the file. */
  buildAction?: string;
  /** Build actions the project offers. */
  actions: string[];
  /** `Never`, `Always`, `PreserveNewest`… */
  copyToOutputDirectory?: string;
  /** Custom tool (`PublicResXFileCodeGenerator`). */
  generator?: string;
  customToolNamespace?: string;
  /** Name set for the embedded resource, instead of the one of its path. */
  logicalName?: string;
  /** Name its path gives an embedded resource; absent when it depends on more than the path. */
  defaultManifestName?: string;
  /** Name in the assembly (`GetManifestResourceStream`), for an embedded resource. */
  manifestName?: string;
  dependentUpon?: string;
  /** What includes the file: the project file, an import, or the SDK (its globs). */
  origin: PropertyOrigin;
}

/** Metadata the file properties window writes. */
export type FileMetadata =
  'CopyToOutputDirectory' | 'Generator' | 'CustomToolNamespace' | 'LogicalName';

/** What it saves (`dotnet_set_file_properties`): the changed values only. */
export interface FilePropertiesEdit {
  /** `''`: out of the project; absent: unchanged. */
  buildAction?: string;
  /** `null` removes a value. */
  metadata?: Partial<Record<FileMetadata, string | null>>;
}

export interface FilePropertiesResult {
  /** Absolute paths of the files written. */
  written: string[];
  properties: FileProperties;
}

/** One property to write: `value` null removes it; `configuration`: that build type only. */
export interface PropertyChange {
  name: string;
  value: string | null;
  configuration?: string;
  /** File to write to (absolute: the project or one of its imports); where it is defined when absent. */
  file?: string;
}

/** What the window saves (`dotnet_set_project_properties`). */
export interface ProjectEdit {
  changes: PropertyChange[];
  /** Project references to add / remove, relative to the project directory. */
  addReferences: string[];
  removeReferences: string[];
  /** Assembly files to reference (issue #65): absolute, or relative to the project directory. */
  addAssemblies?: string[];
  /** Assembly or COM references to remove (their `include`). */
  removeAssemblies?: string[];
}

/** Answer of a save: files written (absolute) and the properties evaluated again. */
export interface ProjectEditResult {
  written: string[];
  properties: ProjectProperties;
}

/**
 * A change of a solution (`dotnet_solution_edit`), applied in order. Folders are solution folder
 * paths (`/src/Shared/`), projects and files relative to the solution directory; `to` absent:
 * the root of the solution.
 */
export type SolutionOperation =
  | { op: 'addProject'; project: string; to?: string }
  | { op: 'removeProject'; project: string }
  | { op: 'addFolder'; folder: string }
  | { op: 'renameFolder'; folder: string; name: string }
  | { op: 'removeFolder'; folder: string }
  | { op: 'move'; project: string; to?: string }
  | { op: 'move'; folder: string; to?: string }
  | { op: 'addFile'; folder: string; file: string }
  | { op: 'removeFile'; folder: string; file: string }
  /** Visual Studio's "Project Dependencies": every project `project` is built after. */
  | { op: 'setDependencies'; project: string; dependencies: string[] };

/** What a folder holds for a solution (`files_scan_folder`). */
export interface FolderScan {
  name: string;
  /** Relative to the workspace root (`''`: the root itself), absolute when it is elsewhere. */
  base: string;
  /** Project files, relative to the folder. */
  projects: string[];
  /** Files outside the folders of these projects, relative to the folder. */
  files: string[];
  /** There are more files than listed. */
  truncated: boolean;
}

/** A file or folder copied into the workspace (`files_import`), paths relative to the root. */
export interface ImportedEntry {
  path: string;
  isDir: boolean;
  /** Every file added. */
  files: string[];
}

/** A project of a solution as the workspace host reads it (`solution/load`). */
export interface SolutionProjectInfo {
  /** Relative to the solution directory, `/` separators. */
  path: string;
  name: string;
  /**
   * Projects it is built after, set in the solution (`ProjectDependencies`, `BuildDependency`);
   * its project references are not listed.
   */
  dependencies: string[];
}

/** A project template of `dotnet new` (`dotnet new list --type project`). */
export interface ProjectTemplate {
  name: string;
  shortName: string;
  /** Default language first. */
  languages: string[];
  tags: string[];
}

/** A new project from a template (`dotnet_new_project`). */
export interface NewProjectSpec {
  template: string;
  name: string;
  /** Folder of the project, relative to the workspace root. */
  directory: string;
  language?: string;
  /** Solution folder it goes in; the root when absent. */
  folder?: string;
}

// ── Tasks, builds and output (issues #21, #22, #23, `baku_core::process`, `baku_core::tasks`) ──

/** Colours of a part of an output line (UTF-16 units): `AnsiSpan` of `@bestiaire/log-render`. */
export interface OutputSpan {
  start: number;
  end: number;
  /** Palette index (0 to 255) or `#rrggbb`. */
  fg?: number | string;
  bg?: number | string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/** What to run (`process_start`). Paths are absolute; `env` is added to Baku's environment. */
/** Options of a .NET build (issue #73). */
export interface BuildOptions {
  /** Target framework of a multi-targeted project (`dotnet build -f`). */
  framework?: string;
}

export interface ProcessSpec {
  program: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  /** Output profile of the kit: `dotnet-build`, `tsc`, `npm`; otherwise raw text. */
  profile?: string;
}

/**
 * One line of output, decoded by the log engine of the kit (`bestiaire-logparse`): a `LogLine`
 * of `@bestiaire/log-render`, plus the fields of a diagnostic (Error List).
 */
export interface OutputEntry {
  /** Text without its ANSI sequences. */
  text: string;
  ansi?: OutputSpan[];
  stderr?: boolean;
  /** Common level: `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL`. */
  level?: string;
  /** Location of a diagnostic, as printed by the tool (absolute, or relative to `cwd`). */
  file?: string;
  line?: number;
  column?: number;
  /** `CS1002`, `TS2322`, `NG8002`… */
  code?: string;
  /** Project of an MSBuild diagnostic (absolute path of the project file). */
  project?: string;
  /** Message of a diagnostic, without its location and code. */
  message?: string;
}

/** How a process ended. */
export interface ExitInfo {
  /** `null` when ended by a signal. */
  code: number | null;
  /** Stopped by Baku (stop, restart, tab closed). */
  killed: boolean;
  durationMs: number;
}

/** Event of a process (`baku://process`): a batch of output, or its end. */
export type ProcessEvent = { id: string; entries: OutputEntry[] } | { id: string; exit: ExitInfo };

/* Structured logs (issue #57, `baku_core::logs`). */

/** Filters of a log document; empty fields keep everything. */
export interface LogQuery {
  /** Common levels shown; empty: all. Events without a level count as INFO. */
  levels: string[];
  /** Category prefix (sub-categories included), without case. */
  category: string;
  /** Text searched in the event and all its values, without case. */
  text: string;
  /** Only the events of this request (its `TraceId`, `RequestId`, `CorrelationId`…). */
  correlation: string | null;
}

/** A log document: an Output channel in the structured view, or a log file. */
export interface LogInfo {
  id: string;
  /** Profile of the kit used (`json`, `aspnetcore`, `serilog-console`…). */
  profile: string;
  /** The profile was detected rather than chosen. */
  detected: boolean;
  total: number;
  matched: number;
  lines: number;
  /** Sources of the view (files, files of the followed folders, network streams). */
  sources: number;
}

/** New data in a document (`baku://logs` for a followed file, the answer of `appendLog`). */
export interface LogUpdate {
  id: string;
  total: number;
  matched: number;
  /** First position of the filtered view that changed. */
  from: number;
  /** Everything changed (format detected again, file truncated or rotated). */
  reset: boolean;
  profile: string;
  /** Sources of the view: read again when the count changes (a new file in a folder). */
  sources: number;
}

export interface LogProperty {
  name: string;
  value: string;
}

/** An event of a log document, ready to be drawn. */
export interface LogRow {
  /** Index of the event in its source (stable while it grows). */
  index: number;
  /** Source of the event in a view of several sources (`LogSourceInfo.index`). */
  source?: number;
  line: number;
  lineCount: number;
  /** Milliseconds (UTC), when the format has a time. */
  ts?: number;
  /** Time as written. */
  time: string;
  /** Common level. */
  level?: string;
  category: string;
  /** Message, without the exception that follows it. */
  message: string;
  exception?: string;
  correlation?: string;
  properties: LogProperty[];
  /** Matches of the text filter in the message (UTF-16 ranges). */
  highlights?: [number, number][];
}

export interface LogCount {
  name: string;
  count: number;
}

/** Levels (common ones in order, then `""` without level) and the most frequent categories. */
export interface LogFacets {
  levels: LogCount[];
  categories: LogCount[];
}

/* Log sources, network reception and traces (issue #60, `baku_core::logs_view`). */

export type LogSourceKind = 'channel' | 'file' | 'folder' | 'stream';

/** A source to add to a log view. */
export interface LogSourceSpec {
  kind: LogSourceKind;
  /** File or folder (relative to the root, or absolute), or stream name. */
  path: string;
  /** Folder: file name patterns (`*.log;*.txt`). */
  pattern?: string;
  recursive?: boolean;
  profile?: string | null;
  /** Clock offset of the source, in minutes. */
  offsetMinutes?: number;
}

export interface LogSourceInfo {
  index: number;
  kind: LogSourceKind;
  name: string;
  path: string;
  folder?: number;
  profile: string;
  detected: boolean;
  events: number;
  offsetMinutes: number;
  /** The file or the stream is gone: the events read stay. */
  missing: boolean;
  first?: number;
  last?: number;
}

export interface LogFolderInfo {
  index: number;
  path: string;
  pattern: string;
  recursive: boolean;
  offsetMinutes: number;
  files: number;
}

export interface LogSources {
  sources: LogSourceInfo[];
  folders: LogFolderInfo[];
}

export interface TraceSpan {
  source: number;
  index: number;
  /** Position in the filtered view, when kept by the filters. */
  position?: number;
  spanId: string;
  parentSpanId: string;
  name: string;
  service: string;
  kind: string;
  operation: string;
  status: string;
  level?: string;
  /** Start (ms UTC, offset included) and duration (ms). */
  start: number;
  duration: number;
  attributes: LogProperty[];
}

export interface TraceLog {
  source: number;
  index: number;
  position?: number;
  spanId: string;
  ts?: number;
  level?: string;
  message: string;
}

/** The events of one trace id, in every source of a view. */
export interface LogTrace {
  traceId: string;
  spans: TraceSpan[];
  logs: TraceLog[];
  truncated: boolean;
}

/** Reception settings: one port per protocol (`null`: off), loopback unless `network`. */
export interface IngestSettings {
  http: number | null;
  udp: number | null;
  syslog: number | null;
  otlp: number | null;
  /** Accept other machines (all interfaces). */
  network: boolean;
  /** Size of each stream in memory (MB). */
  maxMb: number;
}

export interface IngestFailure {
  protocol: 'http' | 'otlp' | 'udp' | 'syslog';
  address: string;
  inUse: boolean;
  denied: boolean;
  detail: string;
}

/** Ports listening (`host:port`), and the ones that could not open. */
export interface IngestStatus {
  http: string | null;
  udp: string | null;
  syslog: string | null;
  syslogTcp: string | null;
  otlp: string | null;
  error: string | null;
  failures: IngestFailure[];
}

/** A stream received by the network (one per sender). */
export interface LogStreamInfo {
  name: string;
  /** `stream://name`. */
  path: string;
  format: string;
  /** `http`, `udp`, `tcp` or `otlp`. */
  protocol: string;
  remote: string;
  events: number;
  bytes: number;
  firstSeen: number;
  lastSeen: number;
}

/** A .NET process the profiler can attach to. */
export interface DotnetProcessInfo {
  pid: number;
  name: string;
  commandLine: string;
}

/** A run of Loginu's .NET companion: a profiler, or an application with SQL capture. */
export interface CompanionSession {
  id: number;
  kind: 'profiler' | 'sql';
  name: string;
  pid?: number;
  target?: string;
  stream: string;
  console?: string;
  running: boolean;
  message: string;
}

export interface SqlLaunchRequest {
  target: string;
  args: string[];
  console: boolean;
  profile: boolean;
}

export type PackageManager = 'npm' | 'pnpm' | 'yarn';

/* Unit tests (issue #45): their own file, next to their logic. */
export type * from './tests/types';

/** The scripts of one `package.json` (`tasks_discover`). */
/** A .NET process the profiler can attach to (ADR 0012). */
export interface DiagProcess {
  pid: number;
  name: string;
  commandLine: string;
  /** Resident memory (working set), in bytes, from the system. */
  memory?: number;
  /** Start, in ms since the Unix epoch, from the system. */
  started?: number;
}

/** What a project builds with in one configuration of the solution (configuration manager). */
export interface ConfigurationCell {
  /** Solution build type and platform (`Debug`, `Any CPU`). */
  buildType: string;
  platform: string;
  projectBuildType?: string | null;
  projectPlatform?: string | null;
  build: boolean;
  deploy: boolean;
}

/** A project of the configuration manager: what its file declares, and its mapping. */
export interface ProjectConfigurations {
  /** Relative to the solution's folder, `/` separators. */
  path: string;
  name: string;
  buildTypes: string[];
  platforms: string[];
  cells: ConfigurationCell[];
}

/** The configuration manager's view of a solution. */
export interface SolutionConfigurations {
  buildTypes: string[];
  platforms: string[];
  projects: ProjectConfigurations[];
}

/**
 * An operation of the configuration manager: a build type or platform added (copying another,
 * created in the projects too with `createInProjects`), renamed or removed, or a project's
 * mapping in one solution configuration.
 */
export type ConfigurationOperation =
  | {
      op: 'addBuildType' | 'addPlatform';
      name: string;
      copyFrom?: string | null;
      createInProjects?: boolean;
    }
  | { op: 'removeBuildType' | 'removePlatform'; name: string }
  | { op: 'renameBuildType' | 'renamePlatform'; name: string; to: string }
  | {
      op: 'setProject';
      project: string;
      buildType: string;
      platform: string;
      projectBuildType?: string;
      projectPlatform?: string;
      build?: boolean;
      deploy?: boolean;
    };

/** A SQL command of a request: EF Core's (`ef`) or SqlClient's (`ado`); times in ms. */
export interface RequestSql {
  text: string;
  duration: number;
  /** From the start of the request. */
  offset: number;
  rows?: number | null;
  source: 'ef' | 'ado';
  error?: string | null;
}

/** An outgoing HTTP call of a request (`HttpClient`). */
export interface RequestHttp {
  method: string;
  uri: string;
  /** `OK`, `NotFound`… or how the call ended (`Faulted`). */
  status?: string | null;
  duration: number;
  offset: number;
}

/** An exception thrown during a request; `unhandled`: it reached ASP.NET Core. */
export interface RequestException {
  type: string;
  message: string;
  offset: number;
  unhandled: boolean;
}

/** A log of a request (`Microsoft.Extensions.Logging` levels: 0 trace … 5 critical). */
export interface RequestLog {
  level: number;
  category: string;
  message: string;
  offset: number;
}

/** A finished request of an ASP.NET Core process (ADR 0012, "Requests" view). */
export interface TracedRequest {
  /** Order of the session, from 1. */
  seq: number;
  method: string;
  path: string;
  query: string;
  status?: number | null;
  /** Unix ms. */
  start: number;
  duration: number;
  traceId?: string | null;
  sql: RequestSql[];
  http: RequestHttp[];
  exceptions: RequestException[];
  logs: RequestLog[];
  /** Calls beyond the 300 kept per kind. */
  dropped: number;
}

export interface RequestsRead {
  requests: TracedRequest[];
  ended: boolean;
  error: unknown;
}

/** Why a .NET process cannot be profiled (`baku_core::profiler_processes`). */
export type DiagUnsupportedReason =
  'netfx' | 'other-user' | 'diagnostics-disabled' | 'container' | 'other-tmpdir' | 'unreachable';

/** A .NET process the profiler sees but cannot follow, with why (ADR 0012). */
export interface DiagUnsupported {
  pid: number;
  name: string;
  commandLine: string;
  reason: DiagUnsupportedReason;
  /** The process's `TMPDIR` (`other-tmpdir`). */
  detail?: string;
}

/** An error of a diagnostics session (the kit's code: `processNotFound`, `attachFailed`…). */
export interface DiagError {
  code: string;
  subject?: string;
  detail?: string;
}

/** A live counter series: `[unix seconds, value]` points, the last ones. */
export interface CounterSeries {
  provider: string;
  name: string;
  displayName: string;
  unit: string;
  kind: string;
  /** Tags of a meter's series (`http.route=/api/orders,…`), empty without. */
  tags?: string;
  points: [number, number][];
}

export interface CounterRead {
  series: CounterSeries[];
  ended: boolean;
  error?: DiagError;
  notices: DiagError[];
}

export interface CpuStatus {
  samples: number;
  windows: number;
  seconds: number;
  ended: boolean;
  error?: DiagError;
}

/** A CPU sampling session's result: folded stacks (`root;…;leaf`), heaviest first. */
export interface CpuProfile {
  process: string;
  pid: number;
  samples: number;
  windows: number;
  seconds: number;
  stacks: { frames: string; samples: number; weight: number }[];
  error?: DiagError;
}

/** The GPU's load (`baku_core::gpu`): the process's own on Windows, else the whole GPU's. */
export interface GpuSample {
  percent: number;
  perProcess: boolean;
  memoryMb?: number;
  source: 'windows' | 'nvidia' | 'amd' | 'macos';
}

/** A GC heap snapshot: the heaviest types first. */
export interface HeapSnapshot {
  path: string;
  process: string;
  pid: number;
  timeUtc: string;
  totalBytes: number;
  objects: number;
  sampled: boolean;
  types: { type: string; module: string; count: number; bytes: number }[];
}

/** An assembly read by the assembly explorer (ADR 0015, the diagnostics host's decompiler). */
export interface AssemblyInfo {
  /** Absolute path of the file. */
  path: string;
  name: string;
  version: string;
  /** `Shop.Api, Version=1.0.0.0, Culture=neutral, PublicKeyToken=null`. */
  fullName: string;
  /** `v4.0.30319`. */
  metadataVersion: string;
  /** `.NETCoreApp,Version=v8.0`, `.NETFramework,Version=v4.8`, or empty. */
  targetFramework: string;
  /** `System.Runtime, Version=8.0.0.0`. */
  references: string[];
  types: AssemblyType[];
  /** The debugging symbols Baku generated for it, while their PDB is still Baku's. */
  symbols?: AssemblySymbols;
}

/**
 * Debugging symbols Baku generated for an assembly without its own (ADR 0015): a PDB of the
 * decompiled assembly written next to it, its C# sources in Baku's cache. The debug sessions
 * started afterwards stop at breakpoints set in those sources.
 */
export interface AssemblySymbols {
  /** Path of the assembly. */
  assembly: string;
  name: string;
  version: string;
  /** The PDB written next to the assembly. */
  pdb: string;
  pdbSize: number;
  /** Last write of the PDB (ms since the epoch). */
  pdbWritten: number;
  /** `ICSharpCode.Decompiler 11.2.0.10050`. */
  decompiler: string;
  /** Number of source files. */
  documents: number;
  /** Folder of the sources. */
  folder: string;
}

/** A decompiled document written: its absolute path, and the member's line when known. */
export interface DecompiledFile {
  path: string;
  line?: number | null;
}

export type AssemblyTypeKind =
  | 'class'
  | 'static-class'
  | 'record'
  | 'struct'
  | 'record-struct'
  | 'interface'
  | 'enum'
  | 'delegate';

export type AssemblyVisibility = 'public' | 'protected' | 'internal' | 'private';

/** A type of an assembly; `fullName` is its reflection name (`N.List`1+Node`), its key. */
export interface AssemblyType {
  fullName: string;
  namespace: string;
  /** `List<T>`, `Node`. */
  name: string;
  kind: AssemblyTypeKind;
  visibility: AssemblyVisibility;
  /** Reflection name of the type it is nested in. */
  declaringType?: string;
}

export type AssemblyMemberKind =
  'constructor' | 'method' | 'operator' | 'property' | 'event' | 'field' | 'constant';

/** A member of a type: `token` is its metadata token, the key of a decompiled member. */
export interface AssemblyMember {
  token: number;
  name: string;
  /** `Order Place(Cart, CancellationToken)`. */
  signature: string;
  kind: AssemblyMemberKind;
  visibility: AssemblyVisibility;
  isStatic: boolean;
}

/** A debugger frame without source, decompiled (`assemblyFrame`): its document and method. */
export interface FrameDocument {
  /** Absolute path of the document written (a `decompiled:` location). */
  path: string;
  /** Reflection name of the type. */
  type: string;
  member?: string | null;
  /** 1-based line of the method in the document. */
  line?: number | null;
}

/** A member found by `assemblySearch`, with its assembly and type. */
export interface AssemblySearchHit {
  path: string;
  type: AssemblyType;
  member: AssemblyMember;
}

/** C# or IL. */
export type DecompileLanguage = 'csharp' | 'il';

/** A Cargo workspace (`baku_core::cargo`, ADR 0021). */
export interface CargoWorkspace {
  /** Its root `Cargo.toml`, relative to the workspace. */
  manifest: string;
  /** Its folder (`''`: the root), where cargo runs. */
  dir: string;
  packages: CargoPackage[];
}

export interface CargoPackage {
  name: string;
  version: string;
  manifest: string;
  edition: string;
  targets: CargoTarget[];
  dependencies: CargoDependency[];
}

export interface CargoTarget {
  name: string;
  /** `bin`, `lib`, `example`, `test`, `bench`, `build-script`, `proc-macro`… */
  kind: string;
  src: string;
}

export interface CargoDependency {
  name: string;
  req: string;
  kind?: 'dev' | 'build';
  optional?: boolean;
  local?: boolean;
}

/** A CMake source folder and its visible presets (`baku_core::cmake`). */
export interface CmakeProject {
  dir: string;
  name?: string;
  configure: CmakePreset[];
  build: CmakePreset[];
  test: CmakePreset[];
}

export interface CmakePreset {
  name: string;
  displayName?: string;
  configurePreset?: string;
}

/** Rust and C/C++ projects of a workspace (Tasks panel). */
export interface NativeProjects {
  cargo: CargoWorkspace[];
  /** `Cargo.toml` files found but unreadable (`native-tool-missing`: no cargo). */
  cargoError?: unknown;
  cmake: CmakeProject[];
}

export interface PackageTasks {
  /** The `package.json`, relative to the root, `/` separators. */
  path: string;
  /** Its folder, relative to the root (`''`: the root). */
  dir: string;
  name?: string;
  manager: PackageManager;
  scripts: { name: string; command: string }[];
}

/** A task defined by the user, stored in the workspace (`.baku/tasks.json`). */
export interface CustomTask {
  id: string;
  name: string;
  command: string;
  args: string[];
  /** Folder relative to the root (`''`: the root). */
  cwd: string;
  env: Record<string, string>;
  /** Output profile; absent: guessed from the command. */
  profile?: string;
}

/** What a .NET build does (`dotnet_build`). */
export type BuildAction = 'build' | 'rebuild' | 'clean';

/** Why the compile check skips a project (`baku_core::dotnet::netfx::SkipReason`). */
export type CompileCheckSkip = 'ssdt' | 'cpp' | 'windows-desktop-missing' | 'workflow-targets';

/**
 * Windows Workflow Foundation 3 content of a project (ADR 0020, `baku_core::dotnet::wf3`), as
 * written in its file: found with the compile check's plan when a workspace opens.
 */
export interface Wf3Project {
  /** `.xoml` workflows. */
  xoml: number;
  /** Workflows (or composite activities) written in code only by the designer. */
  codeOnly: number;
  /** `.rules` files (rule sets, declarative conditions). */
  rules: number;
}

/** A project of a compile check (`baku_core::dotnet::netfx::CheckedProject`). */
export interface CompileCheckProject {
  /** Absolute path of the project file. */
  path: string;
  name: string;
  /** Not SDK-style. */
  legacy: boolean;
  /** .NET Framework target frameworks (`net48`). */
  frameworks: string[];
  netfx: boolean;
  skipped?: CompileCheckSkip;
  /** Windows Workflow Foundation 3 project (absent for another project). */
  wf3?: Wf3Project;
}

/** Setting "MSBuild for .NET Framework" (issue #69, `baku_core::dotnet::netfx::NetfxSetting`). */
export type NetfxBuild = 'auto' | 'visual-studio' | 'compile-check' | 'dotnet';

/**
 * .NET Framework projects of a build target (`dotnet_compile_check`): built by the compile check
 * (issue #37: the .NET SDK alone, outputs in Baku's cache) or by Visual Studio's MSBuild
 * (issue #69, Windows).
 */
/** Stamp of a project's inputs (`baku_core::dotnet::uptodate`, the fast up-to-date check). */
export interface BuildStamp {
  /** `null`: the inputs could not all be read (the build runs). */
  hash: string | null;
  outputsExist: boolean;
  files: number;
}

export interface CompileCheck {
  target: string;
  projects: CompileCheckProject[];
  builder: 'compile-check' | 'visual-studio';
  /** `MSBuild.exe` of Visual Studio; absent with `visual-studio`: chosen but not found. */
  msbuild?: string;
}

/** Life of a language server (`baku_core::lsp::ServerState`). */
export type LspServerState =
  'downloading' | 'starting' | 'loading' | 'ready' | 'restarting' | 'failed' | 'stopped';

/** Progress of a tool installation (`baku_core::tools::InstallProgress`). */
export interface InstallProgress {
  phase: 'download' | 'unpack';
  received: number;
  total: number;
}

/** .NET Framework diagnostic of a workspace (`netfx::Diagnosis`, Settings › Prerequisites). */
export interface NetfxDiagnosis {
  /** .NET Framework projects built (skipped ones apart), of which legacy (not SDK-style). */
  projects: number;
  legacy: number;
  frameworks: {
    /** `net46`. */
    moniker: string;
    /** Folder of the Developer Pack installed on Windows. */
    developerPack?: string;
    /** Baku downloaded its reference assemblies. */
    downloaded: boolean;
  }[];
  skipped: { name: string; reason: CompileCheckSkip }[];
  /** Packages of the `packages.config` files, and those missing from the `packages` folder. */
  packages: number;
  missingPackages: string[];
  packagesFolder: string;
  msbuild?: string;
  textTransform?: string;
  /** Visual Studio's T4 include folders (`EF.Utility.CS.ttinclude`…). */
  t4Includes: number;
  iisExpress?: string;
  /** The .NET SDK given to MSBuild for SDK-style projects: `<folder> (<newest version>)`. */
  dotnetSdk?: string;
}

/** Visual Studio's T4 tools (`netfx::msbuild::VisualStudioT4`). */
export interface VisualStudioT4 {
  /** `TextTransform.exe`; absent without the "Text Template Transformation" component. */
  textTransform?: string;
  /** Folders of the `.ttinclude` files Visual Studio's templates include (Entity Framework…). */
  includeFolders: string[];
}

/** Events of the language servers (`baku://lsp`, `baku_core::lsp::LspEvent`). */
export type LspEvent =
  | {
      kind: 'state';
      tabId: string;
      language: string;
      state: LspServerState;
      /** `Roslyn`, or the tool being downloaded; empty when unknown. */
      server: string;
      /** Engine error of `failed`. */
      error?: unknown;
      /** A new process replaces a crashed one: its documents must be opened again. */
      restarted: boolean;
      download?: InstallProgress;
    }
  | {
      /** Work done progress of the server (`$/progress`: loading projects, restore…). */
      kind: 'progress';
      tabId: string;
      language: string;
      token: string;
      title: string;
      message?: string;
      percentage?: number;
      done: boolean;
    }
  | {
      /** LSP `Diagnostic[]` of a document, `path` relative to the workspace root. */
      kind: 'diagnostics';
      tabId: string;
      language: string;
      path: string;
      diagnostics: unknown[];
    }
  | {
      /**
       * Problems of the latest project load (Roslyn: a missing reference, an import that
       * failed); empty when every project loaded cleanly.
       */
      kind: 'load-problems';
      tabId: string;
      language: string;
      problems: LspLoadProblem[];
    }
  | { kind: 'refresh'; tabId: string; language: string; what: string };

/** A problem of a language server while loading a project (`baku_core::lsp::LoadProblem`). */
export interface LspLoadProblem {
  /** Project file, relative to the workspace root (absolute outside it). */
  project: string;
  /** The project is not loaded at all (else: loaded without something). */
  error: boolean;
  message: string;
}

/** Incremental change of a document: 0-based lines and UTF-16 columns (LSP). */
export interface LspTextChange {
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
  text: string;
}

/** A tool downloaded on first use (`tools_status`). */
export interface ToolStatus {
  name: string;
  displayName: string;
  version: string;
  license: string;
  installed: boolean;
  /** An archive exists for this platform. */
  available: boolean;
  /** Download size, in bytes. */
  size: number;
}

// ── Debugging (issue #42, `baku_core::dap`) ──────────────────────────────────────────────────

/** A line breakpoint as the engine takes it (`baku_core::dap::SourceBreakpoint`), 1-based. */
export interface SourceBreakpointSpec {
  line: number;
  column?: number;
  condition?: string;
  /** `5` (the fifth hit), `>= 5`, `% 5` (every fifth): done by Baku when the adapter cannot. */
  hitCondition?: string;
  /** Logpoint: `total = {total}` printed instead of stopping. */
  logMessage?: string;
}

/**
 * Debug adapter of a session: netcoredbg (.NET), js-debug (Node.js, Chrome, Edge) or probe-rs (a
 * sketch on a board, through a probe: E-M4).
 */
export type DebugType = 'dotnet' | 'node' | 'chrome' | 'msedge' | 'arduino';

/** What to debug (`baku_core::dap::DebugConfig`); paths absolute. */
export interface DebugConfig {
  /** Profile or process name, shown in the UI. */
  name: string;
  /** `dotnet` when absent. */
  type?: DebugType;
  request: 'launch' | 'attach';
  /** Launch: the program (.NET: an `.dll` is started by `dotnet`; Node: the script). */
  program?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** Attach: the process. */
  processId?: number;
  stopAtEntry?: boolean;
  justMyCode?: boolean;
  breakpoints: { path: string; breakpoints: SourceBreakpointSpec[] }[];
  functionBreakpoints: { name: string; condition?: string }[];
  /** netcoredbg: `all` (thrown), `user-unhandled`; js-debug: `all`, `uncaught`. */
  exceptionFilters: string[];
  /**
   * Filters with a condition (issue #73): exception types for netcoredbg
   * (`System.InvalidOperationException, System.FormatException`, `!` first: all but these), a
   * JavaScript expression for js-debug. Sent as `filterOptions` (both adapters support them).
   */
  exceptionFilterOptions?: { filterId: string; condition?: string }[];
  /** Node: the runtime (`npm` for an npm script, Node.js found by Baku when absent); browser: its executable. */
  runtimeExecutable?: string;
  runtimeArgs?: string[];
  /** Browser: the page to open. */
  url?: string;
  /** Browser: the folder the dev server serves (source maps). */
  webRoot?: string;
  /** Browser: served paths and their folders (js-debug's `pathMapping`; Karma's page, issue #48). */
  pathMapping?: Record<string, string>;
  /** Attach (Node, browser): the inspector's port and host. */
  port?: number;
  address?: string;
  /** js-debug: the workspace root (where compiled scripts and their source maps are found). */
  workspaceFolder?: string;
  /** Browser launch: waits until the `url`'s server answers (a dev server of the same compound). */
  waitForServer?: boolean;
  /**
   * Arduino: the sketch folder and its board; with no `program`, the engine reads the ELF and
   * the chip from `arduino-cli debug --info` (the sketch compiled for that board just before).
   */
  sketch?: string;
  fqbn?: string;
  /** Arduino: the probe-rs name of the chip (`RP2040`); found from the board when absent. */
  chip?: string;
  /** Arduino: the probe, `VID:PID` or `VID:PID:serial` (the only one connected when absent). */
  probe?: string;
  /** Arduino: the probe's speed in kHz. */
  speed?: number;
  /** Arduino: hold the reset line while the probe connects. */
  connectUnderReset?: boolean;
  /** Arduino: the board's SVD file (peripheral registers). */
  svdFile?: string;
}

/** A configuration of `.baku/launch.json` (`baku_core::dap::configurations`); paths relative to the root. */
export interface LaunchConfiguration {
  name: string;
  type: DebugType;
  /** `launch` when absent. */
  request?: 'launch' | 'attach';
  /** .NET: the project to build and launch, and its launch profile. */
  project?: string;
  profile?: string;
  /** Node: a script, or an npm script of the `package.json` of `cwd`. */
  program?: string;
  npmScript?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  runtimeExecutable?: string;
  runtimeArgs?: string[];
  /** Browser: the page to open, the folder served. */
  url?: string;
  webRoot?: string;
  /** Attach: the inspector. */
  port?: number;
  address?: string;
  stopAtEntry?: boolean;
  /** Arduino: the sketch folder (the title bar's sketch when absent) and its board (the title bar's when absent). */
  sketch?: string;
  fqbn?: string;
  /** Arduino: the chip (probe-rs name), the probe (`VID:PID[:serial]`), its speed in kHz. */
  chip?: string;
  probe?: string;
  speed?: number;
  connectUnderReset?: boolean;
}

/** Configurations started together (the API, its front-end's dev server, the browser). */
export interface CompoundConfiguration {
  name: string;
  configurations: string[];
  /** Stopping or ending one stops the others (`true` when absent). */
  stopAll?: boolean;
}

/** `.baku/launch.json`. */
export interface LaunchFile {
  version: number;
  configurations: LaunchConfiguration[];
  compounds: CompoundConfiguration[];
}

/** A browser of the machine (`baku_core::browsers::BrowserInfo`); no path: not installed. */
export interface BrowserInfo {
  type: 'chrome' | 'msedge';
  path?: string;
}

/** A pattern of the C# editor checked by .NET (`regex/check`). */
export interface RegexCheckResult {
  ok: boolean;
  /** Where .NET stopped reading the pattern. */
  offset?: number;
  /** `RegexParseError` (`InsufficientClosingParentheses`…). */
  error?: string;
  message?: string;
}

/** Hashes of a file (`baku_core::hashing`), for the developer toolbox. */
export interface FileHashes {
  size: number;
  /** Algorithm (`SHA-256`…) and lower-case hexadecimal digest, in the order asked. */
  hashes: [string, string][];
}

/**
 * State of the HTTPS development certificate of ASP.NET Core: `missing` (an application on HTTPS
 * does not start), `untrusted` (it starts, the browser warns), `unknown` (no SDK).
 */
export type DevCertificate = 'trusted' | 'untrusted' | 'missing' | 'unknown';

/** A launch profile of a project (`Properties/launchSettings.json`). */
export interface LaunchProfile {
  name: string;
  /** `Project`, `Executable`, `IISExpress`, `Docker`…: Baku launches the first two. */
  commandName: string;
  commandLineArgs?: string;
  environmentVariables: Record<string, string>;
  /** `https://localhost:7043;http://localhost:5043`. */
  applicationUrl?: string;
  workingDirectory?: string;
  executablePath?: string;
  launchBrowser: boolean;
  launchUrl?: string;
}

/** What a process runs: `dotnet` (netcoredbg), `node` (js-debug), `other`. */
/** `netfx`: a .NET Framework process (Windows), which netcoredbg cannot debug (issue #73). */
export type ProcessKind = 'dotnet' | 'node' | 'netfx' | 'other';

/** A process of the machine, for "attach to a process" (`baku_core::dap::processes`). */
export interface ProcessInfo {
  pid: number;
  name: string;
  commandLine: string;
  /** Title of its main window (Windows); empty elsewhere. */
  title: string;
  /** `DOMAIN\\name` (Windows) or login name; empty when the system does not tell. */
  user: string;
  /** Run by the user running Baku. */
  mine: boolean;
  /** Windows: session number; Linux: session id; macOS: terminal. Empty without. */
  session: string;
  /** `dotnet`: `dotnet`, a `.dll` started by it, or (Linux) a process with the CoreCLR loaded. */
  kind: ProcessKind;
}

/** DAP `Source`: `path` absolute. */
export interface DapSource {
  name?: string;
  path?: string;
  /** `decompiled`: a source of the symbols Baku generated (ADR 0015), outside the workspace. */
  origin?: string;
}

/** DAP `StackFrame` (frame ids start at 0 with netcoredbg). */
export interface DapStackFrame {
  id: number;
  name: string;
  source?: DapSource;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  presentationHint?: 'normal' | 'label' | 'subtle';
  /** Module of the frame (netcoredbg): its file decompiles a frame without source (ADR 0015). */
  moduleId?: string | number;
}

export interface DapThread {
  id: number;
  name: string;
}

export interface DapScope {
  name: string;
  variablesReference: number;
  expensive?: boolean;
  namedVariables?: number;
}

/** DAP `Variable`: `variablesReference` > 0 has children. */
export interface DapVariable {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
  evaluateName?: string;
  namedVariables?: number;
  indexedVariables?: number;
}

/** Answer of `evaluate`. */
export interface DapEvaluation {
  result: string;
  type?: string;
  variablesReference: number;
}

/** DAP `Breakpoint` (answer of `setBreakpoints`, `breakpoint` events). */
export interface DapBreakpoint {
  id?: number;
  verified: boolean;
  line?: number;
  message?: string;
  source?: DapSource;
}

/** Events of the debug sessions (`baku://debug`, `baku_core::dap::DebugEvent`). */
export type DebugEvent =
  | { kind: 'download'; tabId: string; sessionId: string; progress?: InstallProgress }
  | {
      kind: 'started';
      sessionId: string;
      tabId: string;
      /** js-debug's child sessions (a Node process, a page): the session that spawned it. */
      parentId?: string;
      name: string;
      type: DebugType;
      capabilities: Record<string, unknown>;
    }
  | {
      kind: 'stopped';
      sessionId: string;
      tabId: string;
      /** `breakpoint`, `step`, `exception`, `pause`, `entry`… */
      reason: string;
      threadId?: number;
      allThreadsStopped: boolean;
      description?: string;
      text?: string;
    }
  | {
      kind: 'continued';
      sessionId: string;
      tabId: string;
      threadId?: number;
      allThreadsContinued: boolean;
    }
  | {
      /** Debug console: adapter messages (`console`, `important`) and logpoints (`logpoint`). */
      kind: 'output';
      sessionId: string;
      tabId: string;
      category: string;
      output: string;
    }
  | {
      kind: 'breakpoint';
      sessionId: string;
      tabId: string;
      reason: string;
      breakpoint: DapBreakpoint;
    }
  | { kind: 'thread'; sessionId: string; tabId: string; reason: string; threadId: number }
  /** The program's process id (DAP `process` event), followed by "Debug with the profiler". */
  | { kind: 'process'; sessionId: string; tabId: string; pid: number }
  | { kind: 'ended'; sessionId: string; tabId: string; exitCode?: number; error?: unknown };

/**
 * A project file as the dependency diagram reads it (issue #54, `baku_core::diagrams`): without
 * MSBuild, references resolved against the workspace root.
 */
export interface ProjectFacts {
  path: string;
  sdk: string | null;
  targetFrameworks: string[];
  outputType: string | null;
  /** Referenced projects, relative to the workspace root. */
  references: string[];
  packages: { name: string; version: string | null }[];
  /** Unreadable file: drawn without its edges. */
  error: unknown;
}

// ── File nesting and the .NET resource editors (issues #61, #62, src-tauri/src/resources.rs) ──

/** A file and its MSBuild parent (`DependentUpon`), relative to the workspace root. */
export interface DependentFile {
  file: string;
  parent: string;
}

/** Nesting sources read by `nesting_read` (`baku_core::nesting`). */
export interface NestingInfo {
  /** Text of the root's `.filenesting.json`. */
  solutionRules?: string;
  projects: { path: string; rules?: string; dependentUpon: DependentFile[] }[];
}

/**
 * What a generator of the workspace host wrote (`resx/generate`, `settings/generate`): files
 * relative to the workspace root; `reason` when nothing was generated (`no-generator`,
 * `unsupported-language`, `no-project`).
 */
export interface GeneratedFiles {
  written: string[];
  reason?: string;
}

/** A tool Baku or the projects need (`baku_core::prerequisites`). */
export interface PrerequisiteProbe {
  id:
    | 'dotnet'
    | 'node'
    | 'npm'
    | 'yarn'
    | 'pnpm'
    | 'git'
    | 'docker'
    | 'dotnet-ef'
    | 'dotnet-t4'
    | 'iis-express'
    | 'wsl'
    // Rust and C/C++ (ADR 0021).
    | 'cargo'
    | 'cmake'
    | 'cpp'
    | 'rust-analyzer'
    | 'clangd';
  found: boolean;
  version?: string;
  path?: string;
  /** The installed .NET SDKs. */
  versions?: string[];
}

/* C# scratches and the SQL console (`baku_core::scratch`, dotnet/Baku.Scratch). */

/** What a kernel runs in: a built application (its assembly), or nothing (the runtime alone). */
export interface ScratchSpec {
  app?: string | null;
  /** The project's folder (its appsettings). */
  workingDir: string;
}

/** A kernel's `initialize` answer: what its scratches see. */
export interface ScratchInfo {
  /** `.NET 9.0.1`. */
  runtime: string;
  /** Name of the application, `null` without one. */
  app: string | null;
  efVersion?: string | null;
  contexts: { name: string; fullName: string }[];
  /** Names of `ConnectionStrings` in the application's appsettings. */
  connections: string[];
  /** Namespaces imported in its scratches. */
  usings: string[];
  /** Why the DbContexts could not be listed. */
  contextError?: string | null;
}

/** A value shown by `.Dump()` or a result set (dotnet/Baku.Scratch/Dumper.cs). */
export type DumpNode =
  | { k: 'null' }
  | { k: 's'; t: string; v: string }
  | { k: 'o'; t: string; props: { n: string; v: DumpNode }[] }
  | {
      k: 'l';
      t: string;
      count: number;
      more?: boolean;
      sql?: string;
      cols?: string[];
      colTypes?: string[];
      rows?: DumpNode[][];
      items?: DumpNode[];
    }
  | { k: 'x'; t: string; message: string; stack: string }
  | { k: 'cycle' | 'deep'; t: string };

/** An event of a kernel (`baku://scratch`). */
export type ScratchEvent =
  | { kernel: string; event: 'dump'; run: number; title?: string; node: DumpNode }
  | { kernel: string; event: 'console'; run: number; text: string; stderr: boolean }
  | { kernel: string; event: 'exit' };

export interface ScratchDiagnostic {
  severity: 'error' | 'warning';
  id: string;
  message: string;
  /** 1-based, 0: not in the user's code. */
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

/** Answer of `run`. */
export interface ScratchRunResult {
  /** Compiled (it may still have failed while running). */
  success: boolean;
  /** Ended by an exception (dumped). */
  failed?: boolean;
  diagnostics?: ScratchDiagnostic[];
  compileMs?: number;
  durationMs?: number;
}

/** Answer of `sql`. */
export interface SqlRunResult {
  resultSets: number;
  recordsAffected: number;
  provider: string;
  database: string;
  durationMs: number;
}

export interface ScratchCompletion {
  label: string;
  kind: string;
  detail?: string;
  overloads: number;
}

/* npm package manager (`baku_core::npm`). */

export interface NpmSearchHit {
  name: string;
  version: string;
  description?: string;
  publisher?: string;
  date?: string;
  keywords: string[];
}

/** The registries and `.npmrc` files of a folder (`baku_core::npm::sources`). */
export interface NpmSources {
  registry: string;
  scopes: Record<string, string>;
  /** Registries with a token (never the token). */
  authenticated: string[];
  files: string[];
}

/** Versions of a package: newest first, dist-tags, deprecated ones with their message. */
export interface NpmVersions {
  name: string;
  versions: string[];
  distTags: Record<string, string>;
  deprecated: Record<string, string>;
  registry: string;
  error?: string;
}

/** One version of a package. */
export interface NpmVersionDetails {
  name: string;
  version: string;
  description?: string;
  license?: string;
  homepage?: string;
  repository?: string;
  author?: string;
  maintainers: string[];
  keywords: string[];
  deprecated?: string;
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  /** `engines.node`. */
  node?: string;
  registry: string;
}

/** A known vulnerability (the registry's advisories, as `npm audit`). */
export interface NpmAdvisory {
  title: string;
  severity: 'low' | 'moderate' | 'high' | 'critical';
  vulnerableVersions: string;
  url?: string;
}
