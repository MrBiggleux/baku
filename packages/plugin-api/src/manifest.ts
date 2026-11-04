// Manifest of a plugin: `baku-plugin.json` at the root of its folder (or of its `.bakuplugin`
// zip). JSON schema: `baku-plugin.schema.json`; validated by the core with coded errors
// (`crates/baku-core/src/plugins/manifest.rs`), which is the reference: keep both aligned.

/**
 * A text of the manifest: either the text itself, or `%key%`, looked up in the plugin's own
 * translations (`locales/<language>.json`, English as the fallback).
 */
export type ManifestText = string;

export interface PluginManifest {
  /** Unique id, lower case, at least two dot-separated parts: `baku.codeql`, `acme.lint`. */
  id: string;
  name: ManifestText;
  /** Semantic version of the plugin (`1.2.0`). */
  version: string;
  publisher?: string;
  description?: ManifestText;
  /** SPDX identifier of the plugin's licence (`MIT`, `Apache-2.0`…). */
  license: string;
  homepage?: string;
  engines: {
    /** Range of Baku versions (`>=0.2.0`). */
    baku: string;
    /** Range of the plugin API versions (`^1.0.0`), checked against `API_VERSION`. */
    api: string;
  };
  /** ES module run in the plugin's Web Worker, relative to the plugin folder. */
  main?: string;
  /** Native side, started by the core on the first `native.request` (JSON-RPC over stdio). */
  native?: NativeSide;
  /** When the plugin is activated (it never is at start-up). */
  activationEvents: ActivationEvent[];
  contributes?: Contributions;
  permissions?: Permissions;
}

export interface NativeSide {
  /**
   * A program of the plugin folder (`bin/server`, relative), or a runtime named in
   * `permissions.processes` (`dotnet`, `node`).
   */
  command: string;
  /** Arguments; `${pluginDir}` is replaced by the absolute plugin folder. */
  args?: string[];
}

/**
 * - `onLanguage:<language>`: a document of that language is opened (`csharp`, `typescript`…);
 * - `workspaceContains:<glob>`: the workspace has a matching file (`**\/sonar-project.properties`);
 * - `onCommand:<command id>`: one of its commands is run;
 * - `onView:<view id>`: one of its views is shown (the Findings panel: `onView:findings`);
 * - `onEvent:<event>`: an event of `EventName` happens (`onEvent:build.finished`);
 * - `onSetting:<key>`: one of its settings has a value (the user configured it).
 */
export type ActivationEvent = string;

export interface Contributions {
  commands?: CommandContribution[];
  settings?: SettingContribution[];
  statusItems?: StatusItemContribution[];
  outputChannels?: { id: string; title: ManifestText }[];
  views?: ViewContribution[];
  /** Collections of findings the plugin publishes (shown in the Findings panel). */
  findings?: { id: string; title: ManifestText }[];
  /** Actions offered on a finding of the plugin's collections (`Mark as false positive`). */
  findingActions?: { id: string; title: ManifestText; collections?: string[] }[];
  /** Patterns recognised in the editor (issue keys `ABC-123`), with hovers and links. */
  editorPatterns?: EditorPatternContribution[];
  /**
   * Code templates (design patterns, issue #55): folders of the plugin, each with a template
   * manifest and its files (placeholders, conditions), listed with the built-in templates.
   */
  templates?: TemplateContribution[];
  /**
   * Documents offered to the AI panel (API 1.2): Confluence pages, Jira issues… The plugin
   * answers `search` and `fetch` (`baku.aiContext.register`), and `comment` when declared.
   */
  aiContext?: AiContextContribution[];
}

export interface AiContextContribution {
  id: string;
  /** Kind of documents (`Confluence page`), shown in the + menu and on the chips. */
  title: ManifestText;
  /** Icon name of `IconName`. */
  icon?: string;
  /** Placeholder of the picker's search field (`Title, text or address`). */
  placeholder?: ManifestText;
  /** The plugin can post a Markdown comment on one of its documents (after confirmation). */
  comment?: boolean;
}

export interface TemplateContribution {
  id: string;
  title: ManifestText;
  /** Folder of the template, relative to the plugin folder. */
  path: string;
}

export interface CommandContribution {
  /** Unique in the plugin; shown in the palette as `<plugin name>: <title>`. */
  id: string;
  title: ManifestText;
  /** Icon name of `IconName`. */
  icon?: string;
}

export type SettingType = 'string' | 'url' | 'boolean' | 'number' | 'enum' | 'secret' | 'list';

export interface SettingContribution {
  key: string;
  type: SettingType;
  title: ManifestText;
  description?: ManifestText;
  default?: string | number | boolean | Record<string, unknown>[];
  /** `enum`: the choices. */
  options?: { value: string; title: ManifestText }[];
  /**
   * `list` (API 1.1): the fields of an item (any type but `list`), edited in Settings › Plugins.
   * The value is an array of objects with these fields and an `id` given by Baku
   * (`[a-z0-9][a-z0-9_-]{0,31}`). A `secret` field of item `x` is the keychain entry
   * `<key>.x.<field>`, allowed by `<key>.*.<field>` in `permissions.secrets`; a text field is
   * a host the user typed with `setting:<key>.<field>` in `permissions.network`.
   */
  fields?: SettingContribution[];
}

export interface StatusItemContribution {
  id: string;
  /** Accessible name and tooltip until the plugin sets its own. */
  title: ManifestText;
}

export interface ViewContribution {
  id: string;
  title: ManifestText;
  kind: 'tree' | 'table' | 'markdown';
}

export interface EditorPatternContribution {
  id: string;
  /** JavaScript regular expression (no flags: `g` is added; `u` always on). */
  regex: string;
  /** Languages it applies to (`*` or absent: all). */
  languages?: string[];
  hover?: boolean;
  link?: boolean;
  /** Only the matches the plugin confirms are linked (`editor.onVerify`, API 1.1). */
  verify?: boolean;
}

/**
 * What a plugin may do. Nothing is implicit: everything is shown to the user, approved when the
 * plugin is enabled, and approved again when an update asks for more. The core checks each
 * request against what was approved.
 */
export interface Permissions {
  /** Programs it may start (`codeql`, `dotnet`, `sonar-scanner`), by name, not path. */
  processes?: string[];
  /**
   * Hosts it may reach: `api.github.com`, `*.atlassian.net` (any sub-domain), or
   * `setting:<key>` for the host of a URL the user types in one of its settings.
   */
  network?: string[];
  /** The open workspace: `read`, or `write` (which includes reading). */
  workspace?: 'read' | 'write';
  /**
   * Names of its own keychain entries (stored as `plugin:<id>:<name>`), or `<list>.*.<field>`
   * for a secret field of the items of a `list` setting.
   */
  secrets?: string[];
  /** Core services it calls (`sarif`; connectors of the kit for built-in plugins). */
  services?: string[];
  /** Publishes findings and diagnostics (Findings panel, editor squiggles). */
  findings?: boolean;
  /** Decorates the editor: highlights, hovers, comment threads. */
  decorations?: boolean;
}
