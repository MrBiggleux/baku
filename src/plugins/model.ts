// Pure helpers of the plugin host: the plugin's own texts, activation events, contribution ids,
// hosts of the permissions. Tested in model.test.ts.
import type { Permissions, PluginManifest } from '@baku/plugin-api';
import type { Translate } from '../i18n';
import type { PluginInfo } from './types';

/** The plugin's texts for a language: English, overridden by that language. */
export function pluginMessages(info: PluginInfo, language: string): Record<string, string> {
  return { ...info.locales.en, ...info.locales[language] };
}

/** A text of the manifest: `%key%` looked up in the plugin's texts, else as written. */
export function manifestText(info: PluginInfo, text: string | undefined, language: string): string {
  if (!text) return '';
  const key = /^%([^%]+)%$/.exec(text)?.[1];
  if (!key) return text;
  return info.locales[language]?.[key] ?? info.locales.en?.[key] ?? key;
}

export const pluginName = (info: PluginInfo, language: string) =>
  manifestText(info, info.manifest.name, language);

/** Id of a plugin's command in Baku's registry (palette, shortcuts). */
export const commandId = (pluginId: string, command: string) => `plugin:${pluginId}:${command}`;

/** Key of a plugin's output channel in a tab (`store/output.ts`). */
export const channelKey = (pluginId: string, channel: string) => `plugin:${pluginId}:${channel}`;

/** Key of a collection of findings: `<plugin id>/<collection>`. */
export const collectionKey = (pluginId: string, collection: string) => `${pluginId}/${collection}`;

/** Language id of a document from its path (activation `onLanguage:<id>`). */
export function languageOfPath(path: string): string | null {
  const name = path.split('/').pop()?.toLowerCase() ?? '';
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  const byExt: Record<string, string> = {
    cs: 'csharp',
    csx: 'csharp',
    fs: 'fsharp',
    fsx: 'fsharp',
    vb: 'vb',
    ts: 'typescript',
    mts: 'typescript',
    cts: 'typescript',
    tsx: 'typescriptreact',
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'javascriptreact',
    json: 'json',
    html: 'html',
    htm: 'html',
    cshtml: 'razor',
    razor: 'razor',
    css: 'css',
    scss: 'scss',
    md: 'markdown',
    xml: 'xml',
    csproj: 'xml',
    props: 'xml',
    targets: 'xml',
    yml: 'yaml',
    yaml: 'yaml',
    sql: 'sql',
    properties: 'properties',
  };
  return byExt[ext] ?? null;
}

/** Values of an activation event kind (`onLanguage` → `['csharp']`). */
export function activationValues(manifest: PluginManifest, kind: string): string[] {
  const prefix = `${kind}:`;
  return manifest.activationEvents
    .filter((e) => e.startsWith(prefix))
    .map((e) => e.slice(prefix.length));
}

/** Whether `event` (`onCommand:run`…) activates the plugin. */
export const activatedBy = (manifest: PluginManifest, event: string) =>
  manifest.activationEvents.includes(event);

/** An item of a `list` setting (API 1.1): its `id` and the values of its fields. */
export type ListItem = { id: string } & Record<string, unknown>;

/** A new item id: `[a-z0-9][a-z0-9_-]{0,31}`, as `is_item_id` of the engine. */
export function newItemId(): string {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Values of `setting:<key>`: the setting, or the field of every item of a `list` setting when
 * the key is `<list>.<field>` (`setting_values` of the engine).
 */
export function settingValues(settings: Record<string, unknown>, key: string): string[] {
  const value = settings[key];
  if (value !== undefined) return typeof value === 'string' ? [value] : [];
  const dot = key.indexOf('.');
  if (dot < 0) return [];
  const list = settings[key.slice(0, dot)];
  const field = key.slice(dot + 1);
  return Array.isArray(list)
    ? list
        .map((item) => (item as Record<string, unknown> | null)?.[field])
        .filter((v): v is string => typeof v === 'string')
    : [];
}

/** A keychain name is one of `permissions.secrets` (`sites.*.token`: any item of `sites`). */
export function secretAllowed(permissions: Permissions | null | undefined, name: string): boolean {
  return (permissions?.secrets ?? []).some((entry) => {
    const star = entry.indexOf('.*.');
    if (star < 0) return entry === name;
    const prefix = `${entry.slice(0, star)}.`;
    const suffix = `.${entry.slice(star + 3)}`;
    const id =
      name.startsWith(prefix) && name.endsWith(suffix)
        ? name.slice(prefix.length, name.length - suffix.length)
        : '';
    return /^[a-z0-9][a-z0-9_-]{0,31}$/.test(id);
  });
}

/**
 * Whether a URL's host is one of the declared `network` hosts (or the host of a URL the user
 * typed in a `setting:` entry). The engine checks the requests themselves; this decides if
 * `window.openUrl` needs to ask first.
 */
export function hostAllowed(
  permissions: Permissions | null | undefined,
  url: string,
  settings: Record<string, unknown>,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return (permissions?.network ?? []).some((entry) => {
    if (entry.startsWith('setting:'))
      return settingValues(settings, entry.slice('setting:'.length)).some((value) => {
        try {
          return new URL(value).hostname.toLowerCase() === host;
        } catch {
          return false;
        }
      });
    const pattern = entry.split(':')[0];
    return pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern;
  });
}

/**
 * Programs whose arguments the core checks (`permissions.rs`, same list): their approval says no
 * more than their name. Any other one can run anything: "full access".
 */
export const CHECKED_PROGRAMS: readonly string[] = ['codeql', 'git', 'sonar-scanner'];

/** What a permission grants, as lines for the approval dialog (keys of the `plugins` zone). */
export type PermissionLine =
  | { kind: 'processes'; value: string }
  | { kind: 'processesFull'; value: string }
  | { kind: 'network'; value: string }
  | { kind: 'networkSetting'; value: string }
  | { kind: 'workspace'; value: 'read' | 'write' }
  | { kind: 'secrets'; value: string }
  | { kind: 'services'; value: string }
  | { kind: 'findings' }
  | { kind: 'decorations' }
  | { kind: 'native'; value: string };

export function permissionLines(manifest: PluginManifest): PermissionLine[] {
  const p = manifest.permissions ?? {};
  const lines: PermissionLine[] = [];
  for (const value of p.processes ?? [])
    lines.push(
      value.startsWith('setting:')
        ? { kind: 'processes', value: `⚙ ${value.slice(8)}` }
        : { kind: CHECKED_PROGRAMS.includes(value) ? 'processes' : 'processesFull', value },
    );
  for (const value of p.network ?? [])
    lines.push(
      value.startsWith('setting:')
        ? { kind: 'networkSetting', value: value.slice(8) }
        : { kind: 'network', value },
    );
  if (p.workspace) lines.push({ kind: 'workspace', value: p.workspace });
  for (const value of p.secrets ?? []) lines.push({ kind: 'secrets', value });
  for (const value of p.services ?? []) lines.push({ kind: 'services', value });
  if (p.findings) lines.push({ kind: 'findings' });
  if (p.decorations) lines.push({ kind: 'decorations' });
  if (manifest.native) lines.push({ kind: 'native', value: manifest.native.command });
  return lines;
}

/** Lines of `requested` that `approved` did not grant (an update asking for more). */
export function addedPermissions(
  manifest: PluginManifest,
  approved: Permissions | null,
): PermissionLine[] {
  if (!approved) return permissionLines(manifest);
  const before = new Set(
    permissionLines({ ...manifest, native: undefined, permissions: approved }).map((l) =>
      JSON.stringify(l),
    ),
  );
  return permissionLines(manifest).filter(
    (l) => l.kind !== 'native' && !before.has(JSON.stringify(l)),
  );
}

/** Core services with their own permission text (`baku_core::plugins::services`). */
export const KNOWN_SERVICES = [
  'sarif',
  'codeql',
  'sonar',
  'github',
  'jira',
  'confluence',
  'webhooks',
] as const;

/** Text of a permission line (also used by the approval dialog). */
export function permissionText(line: PermissionLine, t: Translate): string {
  switch (line.kind) {
    case 'findings':
    case 'decorations':
      return t(`plugins.permissions.${line.kind}`);
    case 'workspace':
      return t(`plugins.permissions.workspace.${line.value}`);
    case 'services':
      // Baku's own services say what they reach (the GitHub plugin's accounts…).
      return (KNOWN_SERVICES as readonly string[]).includes(line.value)
        ? t(`plugins.permissions.service.${line.value as (typeof KNOWN_SERVICES)[number]}`)
        : t('plugins.permissions.services', { value: line.value });
    default:
      return t(`plugins.permissions.${line.kind}`, { value: line.value });
  }
}
