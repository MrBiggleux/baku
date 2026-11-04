// Plugins (ADR 0010, issue #53): what the engine says about the installed plugins, and the
// engine calls of the plugin host (`backend.plugins`, src-tauri/src/plugins.rs, mirrored by the
// demo engine in lib/backend/demoPlugins.ts). Types only: the engines import this module.
import type {
  DeviceFlowRequest,
  FindingsBatch,
  GitRepository,
  HttpRequest,
  HttpResponse,
  Permissions,
  PluginManifest,
} from '@baku/plugin-api';

export type PluginSource = 'builtin' | 'user';

/** A plugin as the engine lists it (`baku_core::plugins::PluginInfo`). */
export interface PluginInfo {
  manifest: PluginManifest;
  source: PluginSource;
  dir: string;
  /** Enabled for the user. */
  enabled: boolean;
  /** Choice of the workspace asked about; `null`: it follows the user's. */
  workspaceEnabled: boolean | null;
  /** Enabled there, with its permissions approved. */
  active: boolean;
  approved: Permissions | null;
  /** The manifest asks for more than was approved. */
  needsApproval: boolean;
  settings: Record<string, unknown>;
  locales: Record<string, Record<string, string>>;
}

export interface BrokenPlugin {
  dir: string;
  source: PluginSource;
  error: { code: string; subject?: string; detail?: string };
}

export interface PluginList {
  plugins: PluginInfo[];
  broken: BrokenPlugin[];
}

/** Who asks the engine: the plugin the host routes for, and the workspace of the request. */
export interface PluginCall {
  id: string;
  /** What the main tab opened (enablement per workspace). */
  workspace: string | null;
  /** Its root folder. */
  root: string | null;
}

export interface DeviceStart {
  flowId: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  interval: number;
  expiresIn: number;
}

export type DeviceState = 'pending' | 'slow-down' | 'done' | 'denied' | 'expired';

export type DismissReason = 'false-positive' | 'wont-fix' | 'used-in-tests' | 'other';

/** A finding dismissed locally (`.baku/analysis.json`). */
export interface Dismissal {
  fingerprint: string;
  /** `<plugin id>/<collection>`. */
  collection: string;
  ruleId: string;
  path: string;
  reason: DismissReason;
  comment?: string;
  date: string;
}

export interface PluginProcessSpec {
  program: string;
  args: string[];
  cwd?: string;
  env: Record<string, string>;
  secretEnv: Record<string, string>;
  profile?: string;
}

export interface PluginFileEntry {
  name: string;
  path: string;
  isDir: boolean;
}

/** Notification of a plugin's native side (`baku://plugin`). */
export interface PluginEvent {
  pluginId: string;
  method: string;
  params: unknown;
}

/**
 * Engine calls of the plugin host. Management calls (list, install, enable, settings, secrets
 * typed by the user) are made by Settings › Plugins only; the others on behalf of a plugin's
 * worker, which the engine checks against its approved permissions.
 */
export interface PluginBackend {
  list(workspace: string | null): Promise<PluginList>;
  /** Asks for a plugin folder or a `.bakuplugin` file (system dialog); `null`: cancelled. */
  pick(kind: 'folder' | 'file'): Promise<string | null>;
  install(path: string): Promise<PluginInfo>;
  uninstall(id: string): Promise<void>;
  /** `workspace` null: for the user; `enabled` null in a workspace: follow the user's choice. */
  setEnabled(
    id: string,
    workspace: string | null,
    enabled: boolean | null,
    approve: boolean,
  ): Promise<PluginInfo>;
  setSettings(id: string, values: Record<string, unknown>): Promise<void>;
  secretSet(id: string, name: string, value: string): Promise<void>;
  secretHas(id: string, name: string): Promise<boolean>;
  secretDelete(id: string, name: string): Promise<void>;
  /** Patterns of `workspaceContains:` activation events found in a root. */
  workspaceContains(root: string, patterns: string[]): Promise<string[]>;
  entry(call: PluginCall): Promise<string>;
  stop(id: string): Promise<void>;
  cacheDir(call: PluginCall): Promise<string>;
  fetch(call: PluginCall, request: HttpRequest): Promise<HttpResponse>;
  deviceStart(call: PluginCall, request: DeviceFlowRequest): Promise<DeviceStart>;
  devicePoll(id: string, flowId: string): Promise<DeviceState>;
  deviceCancel(flowId: string): Promise<void>;
  /** Returns the process id; its output comes through `onProcessEvent`. */
  processStart(call: PluginCall, tabId: string, spec: PluginProcessSpec): Promise<string>;
  nativeRequest(
    call: PluginCall,
    method: string,
    params: unknown,
    requestId: number,
  ): Promise<unknown>;
  nativeNotify(call: PluginCall, method: string, params: unknown): Promise<void>;
  cancel(requestId: number): Promise<void>;
  /** Cancelled by `cancel(requestId)` (the plugin's `CancellationToken`). */
  serviceCall(
    call: PluginCall,
    service: string,
    method: string,
    params: unknown,
    requestId: number,
  ): Promise<unknown>;
  readFile(call: PluginCall, area: 'workspace' | 'cache', path: string): Promise<string>;
  writeFile(
    call: PluginCall,
    area: 'workspace' | 'cache',
    path: string,
    text: string,
  ): Promise<void>;
  listFiles(call: PluginCall, dir: string): Promise<PluginFileEntry[]>;
  onEvent(listener: (event: PluginEvent) => void): () => void;
  dismissalsRead(root: string): Promise<Dismissal[]>;
  dismissalsWrite(root: string, dismissed: Dismissal[]): Promise<void>;
  /** Branch and remotes of a workspace's Git repository (`workspace.current`, API 1.1). */
  repository(root: string): Promise<GitRepository>;
}

/** `sarif.read` service answer. */
export type SarifBatch = FindingsBatch & { truncated: boolean };
