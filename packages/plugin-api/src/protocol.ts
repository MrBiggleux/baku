// Messages between Baku (the host, in the window) and a plugin's Web Worker. Both sides send
// requests with an id (answered once, possibly with a coded error), notifications without one,
// and can cancel a request they sent. The first message of the worker is `ready` (version
// handshake); the host then sends `activate`. While active, the host pings the worker: a worker
// that stops answering is considered hung and stopped.
import type {
  AiContextComment,
  AiContextDocument,
  AiContextItem,
  CommentThread,
  Decoration,
  EventMap,
  EventName,
  Finding,
  FindingsBatch,
  ItemDetail,
  OutputLine,
  PickItem,
  StatusItem,
  ViewData,
  ViewQuery,
} from './data';

/** Version of the message protocol (not of the API): both sides must speak the same one. */
export const PROTOCOL = 1;

/** Version of the plugin API (semver): a plugin asks for a range in `engines.api`. */
export const API_VERSION = '1.3.0';

/** Coded error, as Baku's engine errors: `code`, what it is about, technical detail. */
export interface PluginError {
  code: string;
  subject?: string;
  detail?: string;
}

/** Messages of the worker. */
export type WorkerMessage =
  | { t: 'ready'; protocol: number; api: string; defined: boolean; pluginApi?: string }
  | { t: 'req'; id: number; method: string; params: unknown }
  | { t: 'note'; method: string; params: unknown }
  | { t: 'res'; id: number; ok: true; result: unknown }
  | { t: 'res'; id: number; ok: false; error: PluginError }
  | { t: 'cancel'; id: number }
  | { t: 'pong'; n: number };

/** Messages of the host. */
export type HostMessage =
  | { t: 'req'; id: number; method: string; params: unknown }
  | { t: 'note'; method: string; params: unknown }
  | { t: 'res'; id: number; ok: true; result: unknown }
  | { t: 'res'; id: number; ok: false; error: PluginError }
  | { t: 'cancel'; id: number }
  | { t: 'ping'; n: number };

export interface HttpRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  url: string;
  /**
   * Header values may hold `{secret:<name>}`: the core puts the secret there, so that the token
   * never reaches the worker (`Authorization: Bearer {secret:token}`).
   */
  headers?: Record<string, string>;
  body?: string;
  /** Default 30 s, at most 120 s. */
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  /** As text (at most 16 MiB). */
  body: string;
}

export interface DeviceFlowRequest {
  /** OAuth 2.0 device authorisation endpoint (RFC 8628), a host of `permissions.network`. */
  deviceUrl: string;
  /** Token endpoint, a host of `permissions.network`. */
  tokenUrl: string;
  clientId: string;
  scope?: string;
  /** Keychain entry where the core keeps the access token (one of `permissions.secrets`). */
  secret: string;
}

export interface ProcessRequest {
  /** A program of `permissions.processes`, by name. */
  program: string;
  args?: string[];
  /** Relative to the workspace root (default: the root); `${cache}` for the plugin's cache. */
  cwd?: string;
  env?: Record<string, string>;
  /**
   * Keeps the lines already in the channel (the steps of one command: `begin`, build, `end`);
   * by default a run replaces them.
   */
  keepOutput?: boolean;
  /** Environment variables taken from the plugin's keychain entries: `{ SONAR_TOKEN: 'token' }`. */
  secretEnv?: Record<string, string>;
  /** Output profile of Baku (`dotnet-build`, `tsc`, `npm`) for the Output panel. */
  profile?: string;
  /** Output channel of the plugin (`outputChannels`); default: the first one. */
  channel?: string;
  /** Title of the run in the Output panel. */
  label?: string;
  /** Keep the output text in the result (at most 4 MiB). */
  capture?: boolean;
}

export interface ProcessResult {
  exitCode: number | null;
  killed: boolean;
  durationMs: number;
  output?: string;
}

export interface WorkspaceInfo {
  name: string;
  kind: string;
  /** Absolute root folder (with the `workspace` permission). */
  root: string | null;
  /** What was opened: the solution or folder path (with the `workspace` permission, API 1.1). */
  path?: string | null;
  /** Absolute cache folder of the plugin for this workspace (databases, reports). */
  cacheDir: string;
  /**
   * Git repository of the workspace, read from its files (with the `workspace` permission,
   * API 1.1): checked-out branch, remotes, and the workspace root relative to the repository.
   */
  repository?: GitRepository | null;
}

export interface GitRepository {
  /** `null` when detached. */
  branch: string | null;
  remotes: { name: string; url: string }[];
  /** `''` when the workspace root is the repository root; `/` separators. */
  prefix: string;
}

/** Options of `window.pick` (API 1.1). */
export interface PickOptions {
  title: string;
  placeholder?: string;
}

/** Options of `window.input` (API 1.1). */
export interface InputOptions {
  title: string;
  /** Label of the field. */
  prompt?: string;
  value?: string;
  placeholder?: string;
  /** A text area (a comment in Markdown) instead of one line. */
  multiline?: boolean;
  /** Label of the button (default: OK). */
  confirmLabel?: string;
}

/** Requests of the worker to the host (`method` → params, result). */
export interface HostMethods {
  'window.showMessage': {
    params: { level: 'info' | 'success' | 'warning' | 'error'; text: string; detail?: string };
    result: void;
  };
  'window.openUrl': { params: { url: string }; result: boolean };
  'window.confirm': {
    params: { title: string; message?: string; confirmLabel: string };
    result: boolean;
  };
  'window.pick': { params: PickOptions & { items: PickItem[] }; result: string | null };
  'window.input': { params: InputOptions; result: string | null };
  'window.copyText': { params: { text: string }; result: void };
  /** API 1.3: Gitsune installed (its `gitsune:` links registered). */
  'git.gitsune': { params: void; result: boolean };
  /** API 1.3: a branch created in Gitsune (it confirms), else its name copied. */
  'git.createBranch': { params: { name: string }; result: 'gitsune' | 'copied' };
  'output.append': { params: { channel?: string; lines: (string | OutputLine)[] }; result: void };
  'output.clear': { params: { channel?: string }; result: void };
  'output.show': { params: { channel?: string }; result: void };
  'status.set': { params: { id: string; item: StatusItem | null }; result: void };
  'secrets.has': { params: { name: string }; result: boolean };
  'secrets.set': { params: { name: string; value: string }; result: void };
  'secrets.delete': { params: { name: string }; result: void };
  'network.fetch': { params: HttpRequest; result: HttpResponse };
  'auth.deviceFlow': { params: DeviceFlowRequest; result: boolean };
  'processes.run': { params: ProcessRequest; result: ProcessResult };
  'native.request': { params: { method: string; params?: unknown }; result: unknown };
  'native.notify': { params: { method: string; params?: unknown }; result: void };
  'services.call': {
    params: { service: string; method: string; params?: unknown };
    result: unknown;
  };
  'workspace.current': { params: void; result: WorkspaceInfo | null };
  'workspace.readFile': {
    params: { path: string; area?: 'workspace' | 'cache' };
    result: string;
  };
  'workspace.writeFile': {
    params: { path: string; text: string; area?: 'workspace' | 'cache' };
    result: void;
  };
  'workspace.listFiles': {
    params: { dir: string };
    result: { name: string; path: string; isDir: boolean }[];
  };
  'findings.set': { params: { collection: string } & FindingsBatch; result: void };
  'findings.clear': { params: { collection: string }; result: void };
  'views.refresh': { params: { view: string }; result: void };
  'views.reveal': { params: { view: string; item: string }; result: void };
  'editor.decorations': { params: { key: string; decorations: Decoration[] }; result: void };
  'editor.commentThreads': { params: { threads: CommentThread[] }; result: void };
  'events.subscribe': { params: { names: EventName[] }; result: void };
}
export type HostMethod = keyof HostMethods;

/** Requests of the host to the worker. */
export interface PluginMethods {
  activate: { params: { reason: string }; result: void };
  deactivate: { params: void; result: void };
  'command.run': { params: { command: string; args?: unknown }; result: unknown };
  'view.data': { params: { view: string; parent?: string; query?: ViewQuery }; result: ViewData };
  'view.detail': { params: { view: string; item: string }; result: ItemDetail | null };
  'view.action': { params: { view: string; item: string; action: string }; result: void };
  'editor.hover': {
    params: { pattern: string; match: string; path: string; line: number };
    result: string | null;
  };
  'editor.link': {
    params: { pattern: string; match: string };
    result: { url?: string; command?: string; args?: unknown } | null;
  };
  'comments.reply': { params: { thread: string; text: string }; result: void };
  'comments.resolve': { params: { thread: string; resolved: boolean }; result: void };
  'editor.verify': { params: { pattern: string; matches: string[] }; result: string[] };
  'findings.action': {
    params: { action: string; collection: string; finding: Finding };
    result: void;
  };
  /** API 1.2: documents of an `aiContext` provider matching the user's search. */
  'aiContext.search': { params: { provider: string; query: string }; result: AiContextItem[] };
  /** API 1.2: the document the user picked, as Markdown. */
  'aiContext.fetch': { params: { provider: string; item: string }; result: AiContextDocument };
  /** API 1.2: a Markdown comment posted on a document (the user confirmed it in Baku). */
  'aiContext.comment': {
    params: { provider: string; item: string; markdown: string };
    result: AiContextComment | null;
  };
}
export type PluginMethod = keyof PluginMethods;

/** Notifications of the host to the worker. */
export interface PluginNotifications {
  event: { name: EventName; data: EventMap[EventName] };
  'settings.changed': { values: Record<string, unknown> };
  'native.notification': { method: string; params: unknown };
}
