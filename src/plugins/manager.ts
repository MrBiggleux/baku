// Plugin host of the window (ADR 0010), loaded after start-up by PluginsHost.tsx: one worker per
// enabled plugin, started on its first activation event (never at start-up), the message
// router (the API's handlers below), the plugins' commands in the palette, and the events of
// Baku forwarded to the plugins that follow them.
//
// Trust: this module is the only one that talks to a plugin's worker, and it names the plugin
// it routes for in every engine call (`PluginCall.id`): a worker cannot act as another plugin.
// The engine checks processes, network, workspace, secrets and services against what the user
// approved; the contributions drawn by the UI only (findings, decorations) are checked here.
import type {
  DeviceFlowRequest,
  EventMap,
  EventName,
  FindingsBatch,
  HttpRequest,
  InputOptions,
  OutputLine,
  PickItem,
  PluginError,
  ProcessRequest,
  ProcessResult,
  StatusItem,
} from '@baku/plugin-api';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { currentEditorContext } from './editorContext';
import { registerCommands, type Command } from '../lib/commands';
import { askConfirm } from '../lib/confirm';
import { useBuild } from '../store/build';
import { useDebug } from '../store/debug';
import { useEditors } from '../store/editors';
import { useLayout } from '../store/layout';
import { useOutput } from '../store/output';
import { useSettings } from '../store/settings';
import { useTests } from '../store/tests';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { useFindings } from './findings/store';
import {
  activatedBy,
  activationValues,
  channelKey,
  collectionKey,
  commandId,
  hostAllowed,
  languageOfPath,
  manifestText,
  pluginMessages,
  pluginName,
} from './model';
import { migrateIntegrations } from './migrate';
import { showPluginView, viewsOf } from './views';
import { asPluginError, browserWorker, PluginRuntime, type WorkerFactory } from './runtime';
import { askInput, askPick, useEditorContributions, usePluginDialogs, usePlugins } from './store';
import type { PluginCall, PluginInfo } from './types';
import { handOff } from '../lib/git/handoff';
import { ensureGitsune } from '../store/git';

interface Entry {
  id: string;
  runtime: PluginRuntime;
  /** Events the plugin follows (`events.on`). */
  events: Set<string>;
}

const entries = new Map<string, Entry>();
const starting = new Map<string, Promise<Entry | null>>();
let createWorker: WorkerFactory = browserWorker;
let nextRequest = 1;

/** Tests: an in-process worker instead of a Web Worker. */
export function setWorkerFactory(factory: WorkerFactory) {
  createWorker = factory;
}

const infoOf = (id: string) => usePlugins.getState().list.plugins.find((p) => p.manifest.id === id);

function activeTab() {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId) ?? tabs[0];
}

function callOf(id: string): PluginCall {
  const workspace = activeTab()?.workspace ?? null;
  return { id, workspace: workspace?.path ?? null, root: workspace?.root ?? null };
}

/** Values of a plugin's settings, with the defaults of its manifest. */
export function settingsOf(info: PluginInfo): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const s of info.manifest.contributes?.settings ?? [])
    if (s.type !== 'secret' && s.default !== undefined) values[s.key] = s.default;
  return { ...values, ...info.settings };
}

const error = (code: string, subject?: string, detail?: string): PluginError => ({
  code,
  ...(subject ? { subject } : {}),
  ...(detail ? { detail } : {}),
});

const language = () => useSettings.getState().language;

/** Starts and activates a plugin (once, even when asked twice at the same time). */
export function ensureActive(id: string, reason: string): Promise<Entry | null> {
  const existing = entries.get(id);
  if (existing && existing.runtime.state === 'active') return Promise.resolve(existing);
  const pending = starting.get(id);
  if (pending) return pending;
  const info = infoOf(id);
  if (!info?.active) return Promise.resolve(null);
  const promise = (async () => {
    usePlugins.getState().setRuntime(id, { state: 'starting', reason });
    let runtime: PluginRuntime | null = null;
    try {
      const source = await backend.plugins.entry(callOf(id));
      const entry: Entry = { id, runtime: null as unknown as PluginRuntime, events: new Set() };
      runtime = new PluginRuntime({
        id,
        version: info.manifest.version,
        language: language(),
        messages: pluginMessages(info, language()),
        settings: settingsOf(info),
        source,
        createWorker,
        handle: (method, params, signal) => handle(entry, method, params, signal),
        notify: (method, params) => note(entry, method, params),
        onFailure: (e) => failed(id, e),
        onError: (message) => log(id, [`⚠ ${message}`]),
      });
      entry.runtime = runtime;
      entries.set(id, entry);
      await runtime.start();
      await runtime.activate(reason);
      usePlugins.getState().setRuntime(id, { state: 'active', reason });
      return entry;
    } catch (e) {
      const coded = asPluginError(e);
      if (runtime && runtime.state !== 'failed') runtime.fail(coded);
      else if (!runtime) failed(id, coded);
      return null;
    } finally {
      starting.delete(id);
    }
  })();
  starting.set(id, promise);
  return promise;
}

/** A worker crashed, hung or could not start: stopped, its core side too, then reported. */
function failed(id: string, e: PluginError) {
  entries.delete(id);
  void backend.plugins.stop(id).catch(() => {});
  const reason = usePlugins.getState().runtime[id]?.reason;
  usePlugins.getState().setRuntime(id, { state: 'failed', error: e, reason });
  const info = infoOf(id);
  notify.error(t('plugins.failed', { name: info ? pluginName(info, language()) : id }), e);
}

/** Stops a plugin's worker and forgets what it contributed. */
export async function stopPlugin(id: string) {
  const entry = entries.get(id);
  entries.delete(id);
  await entry?.runtime.stop();
  await backend.plugins.stop(id).catch(() => {});
  usePlugins.getState().forget(id);
  useEditorContributions.getState().forget(id);
  useFindings.getState().clearPlugin(id);
  usePlugins.getState().setRuntime(id, { state: 'inactive' });
}

/** Activates the enabled plugins that wait for `event` (`onView:findings`…). */
export function trigger(event: string) {
  for (const info of usePlugins.getState().list.plugins)
    if (info.active && activatedBy(info.manifest, event))
      void ensureActive(info.manifest.id, event);
}

/** Asks a plugin (activated by `reason` first if needed). */
export async function pluginRequest<T>(
  id: string,
  reason: string,
  call: (runtime: PluginRuntime) => Promise<T>,
): Promise<T | null> {
  const entry = await ensureActive(id, reason);
  return entry ? call(entry.runtime) : null;
}

export async function runPluginCommand(id: string, command: string, args?: unknown) {
  try {
    await pluginRequest(id, `onCommand:${command}`, (r) =>
      r.request('command.run', { command, args }, { timeoutMs: 0 }),
    );
  } catch (e) {
    const info = infoOf(id);
    notify.error(t('plugins.commandFailed', { name: info ? pluginName(info, language()) : id }), e);
  }
}

/**
 * Sends a Baku event to the plugins that follow it (activating those waiting for it). The path
 * of the workspace (`workspacePath`) only reaches a plugin with the `workspace` permission.
 */
export function dispatchEvent<E extends EventName>(name: E, data: EventMap[E]) {
  for (const info of usePlugins.getState().list.plugins) {
    if (!info.active) continue;
    const id = info.manifest.id;
    const own =
      'workspacePath' in data && !info.approved?.workspace
        ? { ...data, workspacePath: null }
        : data;
    const entry = entries.get(id);
    if (entry?.events.has(name)) entry.runtime.notify('event', { name, data: own });
    else if (activatedBy(info.manifest, `onEvent:${name}`))
      void ensureActive(id, `onEvent:${name}`).then((e) =>
        e?.runtime.notify('event', { name, data: own }),
      );
  }
}

/** Lines of `output.append`: text, or the decoded fields of a line (API 1.1), nothing else. */
export function outputLines(lines: unknown): OutputLine[] {
  if (!Array.isArray(lines)) return [];
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return lines.slice(0, 100_000).map((line): OutputLine => {
    if (typeof line === 'string') return { text: line };
    const l = (line ?? {}) as Record<string, unknown>;
    const out: OutputLine = { text: text(l.text) ?? '' };
    const level = text(l.level);
    if (level) out.level = level.toUpperCase();
    const file = text(l.file);
    if (file) {
      out.file = file;
      if (number(l.line)) out.line = number(l.line);
      if (number(l.column)) out.column = number(l.column);
    }
    if (text(l.code)) out.code = text(l.code);
    return out;
  });
}

/* ── Output ──────────────────────────────────────────────────────────────── */

function outputChannel(info: PluginInfo, channel?: string) {
  const declared = info.manifest.contributes?.outputChannels ?? [];
  const found = declared.find((c) => c.id === channel) ?? declared[0];
  const id = found?.id ?? 'main';
  const label = `${pluginName(info, language())}${found ? ` · ${manifestText(info, found.title, language())}` : ''}`;
  return { key: channelKey(info.manifest.id, id), label };
}

function log(id: string, lines: (string | OutputLine)[], channel?: string) {
  const info = infoOf(id);
  const tab = activeTab();
  if (!info || !tab) return;
  const { key, label } = outputChannel(info, channel);
  useOutput.getState().append(tab.id, key, label, outputLines(lines));
}

/* ── Router: requests and notifications of a worker ──────────────────────── */

function need(condition: unknown, subject: string, permission: string) {
  if (!condition) throw error('plugin-denied', subject, permission);
}

function note(entry: Entry, method: string, params: unknown) {
  const info = infoOf(entry.id);
  if (!info) return;
  const p = (params ?? {}) as Record<string, unknown>;
  const id = entry.id;
  const tab = activeTab();
  switch (method) {
    case 'output.append':
      log(id, outputLines(p.lines), p.channel as string | undefined);
      break;
    case 'output.clear':
      if (tab) useOutput.getState().clear(tab.id, outputChannel(info, p.channel as string).key);
      break;
    case 'output.show':
      if (tab) {
        useOutput.getState().activate(tab.id, outputChannel(info, p.channel as string).key);
        useLayout.getState().show('output');
      }
      break;
    case 'status.set': {
      const declared = info.manifest.contributes?.statusItems?.some((s) => s.id === p.id);
      if (declared)
        usePlugins.getState().setStatus(id, p.id as string, (p.item as StatusItem | null) ?? null);
      break;
    }
    case 'views.refresh':
      usePlugins.getState().bumpView(id, p.view as string);
      break;
    case 'views.reveal':
      if (info.manifest.contributes?.views?.some((v) => v.id === p.view)) {
        usePlugins.getState().revealItem(id, String(p.view), String(p.item ?? ''));
        useLayout.getState().show('pluginViews');
      }
      break;
    case 'editor.decorations':
      if (info.approved?.decorations)
        useEditorContributions
          .getState()
          .setDecorations(id, String(p.key), (p.decorations as never[]) ?? []);
      break;
    case 'editor.commentThreads':
      if (info.approved?.decorations)
        useEditorContributions.getState().setThreads(id, (p.threads as never[]) ?? []);
      break;
    case 'events.subscribe':
      entry.events = new Set((p.names as string[]) ?? []);
      break;
    case 'native.notify':
      void backend.plugins.nativeNotify(callOf(id), p.method as string, p.params).catch(() => {});
      break;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function handle(entry: Entry, method: string, params: unknown, signal: AbortSignal) {
  const id = entry.id;
  const info = infoOf(id);
  if (!info?.active) throw error('plugin-disabled', id);
  const p = (params ?? {}) as Record<string, unknown>;
  const call = callOf(id);
  const name = pluginName(info, language());
  switch (method) {
    case 'window.showMessage': {
      const text = t('plugins.prefixed', { name, text: String(p.text ?? '') });
      const detail = p.detail as string | undefined;
      if (p.level === 'error') notify.error(text, detail);
      else if (p.level === 'warning') notify.warning(text, detail);
      else if (p.level === 'success') notify.success(text, detail);
      else notify.info(text, detail);
      return null;
    }
    case 'window.openUrl': {
      const url = String(p.url ?? '');
      if (!/^https?:\/\//.test(url)) throw error('plugin-denied', url, 'openUrl');
      const allowed =
        hostAllowed(info.approved, url, settingsOf(info)) ||
        (await askConfirm({
          title: t('plugins.openUrl', { name }),
          message: url,
          confirmLabel: t('plugins.open'),
        }));
      if (allowed) await backend.openUrl(url);
      return allowed;
    }
    case 'window.confirm':
      return askConfirm({
        title: t('plugins.prefixed', { name, text: String(p.title ?? '') }),
        message: p.message as string | undefined,
        confirmLabel: String(p.confirmLabel ?? t('common.confirm')),
      });
    case 'window.pick': {
      const items = (Array.isArray(p.items) ? (p.items as PickItem[]) : [])
        .slice(0, 5000)
        .map((item) => ({
          id: String(item.id),
          label: String(item.label ?? item.id),
          ...(item.description ? { description: String(item.description) } : {}),
        }));
      const dismiss = () => usePluginDialogs.getState().pick?.resolve(null);
      signal.addEventListener('abort', dismiss, { once: true });
      return askPick(id, items, {
        title: t('plugins.prefixed', { name, text: String(p.title ?? '') }),
        placeholder: p.placeholder as string | undefined,
      }).finally(() => signal.removeEventListener('abort', dismiss));
    }
    case 'window.input': {
      const options = p as unknown as InputOptions;
      const dismiss = () => usePluginDialogs.getState().input?.resolve(null);
      signal.addEventListener('abort', dismiss, { once: true });
      return askInput(id, {
        title: t('plugins.prefixed', { name, text: String(options.title ?? '') }),
        prompt: options.prompt,
        value: options.value,
        placeholder: options.placeholder,
        multiline: !!options.multiline,
        confirmLabel: options.confirmLabel,
      }).finally(() => signal.removeEventListener('abort', dismiss));
    }
    case 'window.copyText':
      await navigator.clipboard?.writeText(String(p.text ?? ''));
      // Never silently: what is pasted next would not be what the user copied.
      notify.flash(t('plugins.copied', { name }));
      return null;
    // Gitsune (API 1.3, issue #75): the hand-off of lib/git/handoff.ts, copy as the fallback.
    case 'git.gitsune':
      return ensureGitsune();
    case 'git.createBranch': {
      const name = String(p.name ?? '');
      const tab = activeTab();
      const how = tab ? await handOff(tab.id, { action: 'branch', name, create: true }) : 'failed';
      if (how === 'gitsune') return how;
      if (how === 'failed') {
        await navigator.clipboard?.writeText(name);
        notify.info(t('git.gitsune.copied.branch', { text: name }));
      }
      return 'copied';
    }
    case 'secrets.has':
      return backend.plugins.secretHas(id, String(p.name));
    case 'secrets.set':
      return backend.plugins.secretSet(id, String(p.name), String(p.value ?? ''));
    case 'secrets.delete':
      return backend.plugins.secretDelete(id, String(p.name));
    case 'network.fetch':
      return backend.plugins.fetch(call, params as HttpRequest);
    case 'auth.deviceFlow':
      return deviceFlow(id, call, params as DeviceFlowRequest, signal);
    case 'processes.run':
      return runProcess(info, call, params as ProcessRequest, signal);
    case 'native.request': {
      const requestId = nextRequest++;
      const abort = () => void backend.plugins.cancel(requestId).catch(() => {});
      signal.addEventListener('abort', abort, { once: true });
      try {
        return await backend.plugins.nativeRequest(call, String(p.method), p.params, requestId);
      } finally {
        signal.removeEventListener('abort', abort);
      }
    }
    case 'services.call': {
      // Long calls (a SonarQube task, a list of alerts) stop with the plugin's token.
      const requestId = nextRequest++;
      const abort = () => void backend.plugins.cancel(requestId).catch(() => {});
      signal.addEventListener('abort', abort, { once: true });
      try {
        return await backend.plugins.serviceCall(
          call,
          String(p.service),
          String(p.method),
          p.params,
          requestId,
        );
      } finally {
        signal.removeEventListener('abort', abort);
      }
    }
    case 'workspace.current': {
      const workspace = activeTab()?.workspace;
      if (!workspace) return null;
      const allowed = !!info.approved?.workspace;
      return {
        name: workspace.name,
        kind: workspace.kind,
        root: allowed ? workspace.root : null,
        path: allowed ? workspace.path : null,
        cacheDir: await backend.plugins.cacheDir(call),
        repository: allowed
          ? await backend.plugins.repository(workspace.root).catch(() => null)
          : null,
      };
    }
    case 'workspace.readFile':
      return backend.plugins.readFile(
        call,
        p.area === 'cache' ? 'cache' : 'workspace',
        String(p.path),
      );
    case 'workspace.writeFile':
      return backend.plugins.writeFile(
        call,
        p.area === 'cache' ? 'cache' : 'workspace',
        String(p.path),
        String(p.text ?? ''),
      );
    case 'workspace.listFiles':
      return backend.plugins.listFiles(call, String(p.dir ?? ''));
    case 'findings.set': {
      need(info.approved?.findings, 'findings', 'findings');
      const collection = info.manifest.contributes?.findings?.find((c) => c.id === p.collection);
      if (!collection) throw error('not-found', String(p.collection));
      if (!call.root) throw error('not-found', 'workspace');
      const label = `${name} · ${manifestText(info, collection.title, language())}`;
      const batch = params as FindingsBatch;
      useFindings.getState().set(call.root, collectionKey(id, collection.id), id, label, {
        rules: batch.rules ?? [],
        findings: batch.findings ?? [],
      });
      // New findings show the panel (as the Error List after a build with errors).
      if (batch.findings?.length) useLayout.getState().show('findings');
      return null;
    }
    case 'findings.clear':
      if (call.root)
        useFindings.getState().clear(call.root, collectionKey(id, String(p.collection)));
      return null;
    default:
      // Notifications sent as requests are accepted too.
      note(entry, method, params);
      return null;
  }
}

/** OAuth device flow: the dialog shows the code, the engine polls and keeps the token. */
async function deviceFlow(
  id: string,
  call: PluginCall,
  request: DeviceFlowRequest,
  signal: AbortSignal,
): Promise<boolean> {
  const start = await backend.plugins.deviceStart(call, request);
  let cancelled = false;
  const close = () => usePluginDialogs.setState({ device: null });
  const cancel = () => {
    cancelled = true;
    close();
    void backend.plugins.deviceCancel(start.flowId).catch(() => {});
  };
  signal.addEventListener('abort', cancel, { once: true });
  usePluginDialogs.setState({ device: { pluginId: id, start, state: 'waiting', cancel } });
  let interval = start.interval * 1000;
  const deadline = Date.now() + start.expiresIn * 1000;
  try {
    while (!cancelled && Date.now() < deadline) {
      await sleep(interval);
      if (cancelled) break;
      const state = await backend.plugins.devicePoll(id, start.flowId);
      if (state === 'done') {
        usePluginDialogs.setState((s) => ({ device: s.device && { ...s.device, state: 'done' } }));
        setTimeout(close, 1200);
        return true;
      }
      if (state === 'slow-down') interval += 5000;
      if (state === 'denied' || state === 'expired') break;
    }
  } catch (e) {
    close();
    throw e;
  }
  if (!cancelled)
    usePluginDialogs.setState((s) => ({ device: s.device && { ...s.device, state: 'failed' } }));
  return false;
}

/** Runs a program in the plugin's output channel; resolves at its end. */
function runProcess(
  info: PluginInfo,
  call: PluginCall,
  request: ProcessRequest,
  signal: AbortSignal,
): Promise<ProcessResult> {
  const tab = activeTab();
  if (!tab?.workspace || !call.root) return Promise.reject(error('not-found', 'workspace'));
  const { key, label } = outputChannel(info, request.channel);
  const captured: string[] = [];
  let size = 0;
  return new Promise<ProcessResult>((resolve, reject) => {
    void useOutput
      .getState()
      .run({
        tabId: tab.id,
        key,
        kind: 'task',
        label: request.label ? `${pluginName(info, language())} · ${request.label}` : label,
        cwd: call.root!,
        keepOutput: !!request.keepOutput,
        start: () =>
          backend.plugins.processStart(call, tab.id, {
            program: request.program,
            args: request.args ?? [],
            cwd: request.cwd,
            env: request.env ?? {},
            secretEnv: request.secretEnv ?? {},
            profile: request.profile,
          }),
        onEntries: (lines) => {
          if (!request.capture) return;
          for (const line of lines)
            if (size < 4 * 1024 * 1024) {
              captured.push(line.text);
              size += line.text.length + 1;
            }
        },
        onExit: (exit) => {
          if (!exit) return reject(error('cancelled', request.program));
          resolve({
            exitCode: exit.code,
            killed: exit.killed,
            durationMs: exit.durationMs,
            ...(request.capture ? { output: captured.join('\n') } : {}),
          });
        },
      })
      .then((startError) => {
        if (startError) reject(asPluginError(startError));
      });
    signal.addEventListener('abort', () => useOutput.getState().stop(tab.id, key), { once: true });
  });
}

/* ── Palette, activation events, Baku events ─────────────────────────────── */

let unregister: (() => void) | null = null;
let registered = '';

/** The commands of the enabled plugins in the palette (activating them on first use). */
function syncCommands() {
  const plugins = usePlugins.getState().list.plugins.filter((p) => p.active);
  const signature = `${language()}|${plugins.map((p) => `${p.manifest.id}@${p.manifest.version}`).join(',')}`;
  if (signature === registered) return;
  registered = signature;
  unregister?.();
  const commands: Command[] = plugins.flatMap((info) => [
    ...(info.manifest.contributes?.commands ?? []).map((c) => ({
      id: commandId(info.manifest.id, c.id),
      label: (tr: typeof t) =>
        tr('plugins.prefixed', {
          name: pluginName(info, language()),
          text: manifestText(info, c.title, language()),
        }),
      group: (tr: typeof t) => tr('plugins.group'),
      // The editor's context (issue #74): `{ editor }`, a selection or the line of a TODO.
      run: () => runPluginCommand(info.manifest.id, c.id, { editor: currentEditorContext() }),
    })),
    // Each view of the plugin: shown in the Plugin views panel.
    ...viewsOf(info, language()).map((v) => ({
      id: commandId(info.manifest.id, `view:${v.view}`),
      label: (tr: typeof t) => tr('plugins.views.show', { name: v.label }),
      group: (tr: typeof t) => tr('plugins.group'),
      run: () => showPluginView(v.pluginId, v.view),
    })),
  ]);
  unregister = commands.length ? registerCommands(...commands) : null;
}

/** Workers of plugins no longer enabled stop; the others get their new settings. */
function syncWorkers() {
  for (const [id, entry] of entries) {
    const info = infoOf(id);
    if (!info?.active) void stopPlugin(id);
    else entry.runtime.notify('settings.changed', { values: settingsOf(info) });
  }
}

/** Activation events of a workspace: files it contains, settings with a value. */
async function workspaceActivation(root: string) {
  const plugins = usePlugins.getState().list.plugins.filter((p) => p.active);
  for (const info of plugins)
    for (const key of activationValues(info.manifest, 'onSetting')) {
      const value = settingsOf(info)[key];
      if (value !== undefined && value !== '' && value !== false)
        void ensureActive(info.manifest.id, `onSetting:${key}`);
    }
  const patterns = [
    ...new Set(plugins.flatMap((p) => activationValues(p.manifest, 'workspaceContains'))),
  ];
  if (!patterns.length) return;
  const found = await backend.plugins.workspaceContains(root, patterns).catch(() => []);
  for (const pattern of found) trigger(`workspaceContains:${pattern}`);
}

let migration: Promise<boolean> | null = null;

/** Reads the plugins of the active workspace, then applies them. */
export async function refresh() {
  // The integrations of #49 turned on become enabled built-in plugins (once).
  migration ??= migrateIntegrations();
  await migration;
  const workspace = activeTab()?.workspace ?? null;
  await usePlugins.getState().load(workspace?.path ?? null);
  syncCommands();
  syncWorkers();
  if (workspace) await workspaceActivation(workspace.root);
}

let started = false;

/** Starts following the workspace, the editors and the runs (once, after start-up). */
export function startPluginHost() {
  if (started) return;
  started = true;
  let workspacePath: string | null | undefined;
  const onWorkspace = () => {
    const workspace = activeTab()?.workspace ?? null;
    if (workspace?.path === workspacePath) return;
    workspacePath = workspace?.path ?? null;
    void refresh().then(() => {
      if (workspace)
        dispatchEvent('workspace.opened', { name: workspace.name, kind: workspace.kind });
    });
  };
  onWorkspace();
  useWorkspace.subscribe(onWorkspace);
  useSettings.subscribe((s, previous) => {
    if (s.language !== previous.language) syncCommands();
  });

  // Documents opened (onLanguage) and saved (file.saved).
  const seen = new Set<string>();
  useEditors.subscribe((state, previous) => {
    if (state.tabs === previous.tabs) return;
    for (const [tabId, tab] of Object.entries(state.tabs)) {
      const before = previous.tabs[tabId];
      for (const doc of tab.docs) {
        const key = `${tabId}\n${doc.path}`;
        if (!seen.has(key)) {
          seen.add(key);
          const lang = languageOfPath(doc.path);
          if (lang) trigger(`onLanguage:${lang}`);
        }
        const old = before?.docs.find((d) => d.path === doc.path);
        if (old?.dirty && !doc.dirty) dispatchEvent('file.saved', { path: doc.path });
      }
    }
  });
  const workspaceOf = (tabId: string) =>
    useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  const workspaceName = (tabId: string) => workspaceOf(tabId)?.name ?? '';
  const pathOf = (tabId: string) => workspaceOf(tabId)?.path ?? null;
  useBuild.subscribe((state, previous) => {
    for (const [tabId, build] of Object.entries(state.tabs)) {
      const result = build.result;
      if (result && result !== previous.tabs[tabId]?.result)
        dispatchEvent('build.finished', {
          workspace: workspaceName(tabId),
          workspacePath: pathOf(tabId),
          action: result.action,
          target: result.target,
          status: result.status,
          errors: result.errors,
          warnings: result.warnings,
          durationMs: result.durationMs,
        });
    }
  });
  useTests.subscribe((state, previous) => {
    for (const [tabId, tests] of Object.entries(state.tabs)) {
      const last = tests.last;
      if (last && last !== previous.tabs[tabId]?.last)
        dispatchEvent('tests.finished', {
          workspace: workspaceName(tabId),
          workspacePath: pathOf(tabId),
          ...last,
        });
    }
  });
  useDebug.subscribe((state, previous) => {
    for (const [tabId, debug] of Object.entries(previous.tabs))
      for (const session of debug.sessions)
        if (!state.tabs[tabId]?.sessions.some((s) => s.id === session.id) && !session.parentId)
          dispatchEvent('debug.finished', {
            workspace: workspaceName(tabId),
            workspacePath: pathOf(tabId),
            name: session.name,
            target: session.target,
          });
  });
  useOutput.subscribe((state, previous) => {
    for (const [tabId, output] of Object.entries(state.tabs))
      for (const channel of output.channels) {
        if (channel.kind !== 'task' || channel.key.startsWith('plugin:')) continue;
        const before = previous.tabs[tabId]?.channels.find((c) => c.key === channel.key);
        if (before?.status === 'running' && channel.status !== 'running')
          dispatchEvent('task.finished', {
            workspace: workspaceName(tabId),
            workspacePath: pathOf(tabId),
            label: channel.label,
            exitCode: channel.exit?.code ?? null,
          });
      }
  });
}
