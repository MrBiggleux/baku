// Data a plugin gives Baku to render: findings (SARIF-shaped), views (trees, tables, Markdown),
// editor decorations and comment threads, status items. Baku draws them with its own components,
// so they follow the themes, the keyboard and the translations of the app.

/** SARIF `level`. */
export type FindingLevel = 'error' | 'warning' | 'note' | 'none';

/** A place in a workspace file: `path` relative to the workspace root, `/` separators, 1-based. */
export interface FindingLocation {
  path: string;
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
  /** What happens there (a step of a code flow). */
  message?: string;
}

/** One SARIF thread flow, flattened: the source → sink steps. */
export interface CodeFlow {
  message?: string;
  steps: FindingLocation[];
}

/** SARIF `reportingDescriptor`. */
export interface FindingRule {
  id: string;
  name?: string;
  shortDescription?: string;
  /** Help of the rule (SARIF `help.markdown`, or its text). */
  helpMarkdown?: string;
  helpUri?: string;
  tags?: string[];
  /** SARIF property `security-severity` (0 to 10, as CVSS). */
  securitySeverity?: number;
  /** Default level of its results. */
  level?: FindingLevel;
}

/** SARIF `result`, with what Baku needs to show and dismiss it. */
export interface Finding {
  /** Unique in its collection. */
  id: string;
  ruleId: string;
  /** Default: the rule's level, else `warning`. */
  level?: FindingLevel;
  message: string;
  /** Overrides the rule's `security-severity`. */
  securitySeverity?: number;
  /** The first one is the primary location. */
  locations: FindingLocation[];
  codeFlows?: CodeFlow[];
  /** SARIF `partialFingerprints` / `fingerprints`: keep a dismissal when the code moves. */
  fingerprints?: Record<string, string>;
  /** Link to the finding on its server (a code scanning alert, a Sonar issue). */
  url?: string;
  /** State on its server (`open`, `confirmed`…), shown as a badge. */
  status?: string;
  /** Ids of `findingActions` offered on it (all those of its collection when absent). */
  actions?: string[];
}

export interface FindingsBatch {
  rules: FindingRule[];
  findings: Finding[];
}

/** Icons a plugin may name (drawn by Baku with its icon set). */
export const ICON_NAMES = [
  'alert',
  'bug',
  'check',
  'clock',
  'comment',
  'file',
  'folder',
  'git-branch',
  'git-pull-request',
  'info',
  'issue',
  'link',
  'play',
  'refresh',
  'shield',
  'sparkles',
  'star',
  'tag',
  'user',
  'x',
] as const;
export type IconName = (typeof ICON_NAMES)[number];

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

/** What happens when an item is opened (Enter, double click). */
export interface ItemTarget {
  /** A place of the workspace. */
  location?: { path: string; line?: number; column?: number };
  /** An `https://` address, opened in the browser. */
  url?: string;
  /** A command of the plugin, run with `args`. */
  command?: string;
  args?: unknown;
}

/** A button of an item or of its detail, run by the `action` of its view provider. */
export interface ItemAction {
  id: string;
  title: string;
  icon?: IconName;
}

export interface ViewItem extends ItemTarget {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  icon?: IconName;
  badge?: { text: string; tone?: Tone };
  /** Children: given at once, or `true` to ask for them when the item is expanded. */
  children?: ViewItem[] | true;
  /** The plugin can give a Markdown detail of the item (`detail` of its view provider). */
  detail?: boolean;
  /** Buttons of the item, run by the `action` of its view provider. */
  actions?: ItemAction[];
}

export interface TableColumn {
  id: string;
  title: string;
  /** Initial width in pixels; the last column takes the rest. */
  width?: number;
}

export interface TableRow extends ItemTarget {
  id: string;
  cells: Record<string, string>;
  detail?: boolean;
  actions?: ItemAction[];
}

/** A list of choices above a view (API 1.1): what it shows (`My issues`, `Pull requests`…). */
export interface ViewChoice {
  id: string;
  title: string;
  options: { value: string; title: string }[];
  /** The chosen value; Baku keeps the user's choice while the view is shown. */
  value: string;
}

/**
 * The bar of a view (API 1.1): choices and a search field, drawn by Baku. What the user picks
 * or types comes back in the `query` of the next `data` call (searches debounced).
 */
export interface ViewToolbar {
  choices?: ViewChoice[];
  /** A search field; `placeholder` may change with the choices (a JQL query, a text). */
  search?: { placeholder?: string; value?: string };
}

/** The user's choices and search of a view's bar (API 1.1). */
export interface ViewQuery {
  choices: Record<string, string>;
  search: string;
}

/** Content of a view, by its kind. */
export type ViewData =
  | { kind: 'tree'; items: ViewItem[]; message?: string; toolbar?: ViewToolbar }
  | {
      kind: 'table';
      columns: TableColumn[];
      rows: TableRow[];
      message?: string;
      toolbar?: ViewToolbar;
    }
  | { kind: 'markdown'; markdown: string };

/**
 * Detail of an item: Markdown, or (API 1.1) Markdown with buttons drawn above it, run by the
 * `action` of the view provider like the item's own (`Change status…`, `Comment…`).
 */
export type ItemDetail = string | { markdown: string; actions?: ItemAction[] };

/** A choice of `window.pick` (API 1.1). */
export interface PickItem {
  id: string;
  label: string;
  description?: string;
}

/**
 * A line of an output channel (API 1.1): its text, and what Baku's log engine would have read
 * in it (level, location of a diagnostic), so that a plugin can show a decoded log.
 */
export interface OutputLine {
  text: string;
  /** `ERROR`, `WARN`, `INFO`, `DEBUG`… */
  level?: string;
  /** A location in the workspace (relative to its root), opened by a click. */
  file?: string;
  line?: number;
  column?: number;
  /** Diagnostic code (`CS1002`). */
  code?: string;
}

/** A range of a document, 1-based; the whole line when the columns are absent. */
export interface TextRange {
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
}

export interface Decoration {
  path: string;
  range: TextRange;
  kind: 'info' | 'warning' | 'error' | 'highlight';
  hoverMarkdown?: string;
}

export interface Comment {
  id: string;
  author: string;
  bodyMarkdown: string;
  /** ISO date. */
  date?: string;
}

/** A review comment thread on lines of a file (a pull request's). */
export interface CommentThread {
  id: string;
  path: string;
  line: number;
  endLine?: number;
  resolved?: boolean;
  comments: Comment[];
  /** Baku offers "Reply" (sent to the plugin's `onReply`). */
  canReply?: boolean;
  /** Baku offers "Resolve" or "Reopen" (sent to the plugin's `onResolve`, API 1.1). */
  canResolve?: boolean;
}

/**
 * The editor when a command runs from the palette: the argument `{ editor }` of the handler
 * (`null` without an open document). Paths are relative to the workspace root, lines 1-based.
 */
export interface EditorContext {
  path: string;
  /** Line of the cursor, and its text. */
  line: number;
  lineText: string;
  /** Selected text (`''`: none). */
  selection: string;
}

export interface StatusItem {
  text: string;
  tooltip?: string;
  icon?: IconName;
  tone?: Tone;
  /** Command of the plugin run by a click. */
  command?: string;
}

/**
 * Events a plugin can follow (`events.on`, activation `onEvent:<name>`). The ends of runs carry
 * `workspacePath` (API 1.1): what was opened (the solution or folder path), for a plugin with
 * the `workspace` permission only (`null` otherwise).
 */
export interface EventMap {
  'workspace.opened': { name: string; kind: string };
  'file.saved': { path: string };
  'build.finished': {
    workspace: string;
    workspacePath?: string | null;
    action: string;
    target: string;
    status: 'succeeded' | 'failed' | 'cancelled';
    errors: number;
    warnings: number;
    durationMs: number;
  };
  'tests.finished': {
    workspace: string;
    workspacePath?: string | null;
    passed: number;
    failed: number;
    skipped: number;
    durationMs: number;
    cancelled: boolean;
  };
  'debug.finished': {
    workspace: string;
    workspacePath?: string | null;
    name: string;
    target: string;
  };
  'task.finished': {
    workspace: string;
    workspacePath?: string | null;
    label: string;
    exitCode: number | null;
  };
}
export type EventName = keyof EventMap;
export const EVENT_NAMES: readonly EventName[] = [
  'workspace.opened',
  'file.saved',
  'build.finished',
  'tests.finished',
  'debug.finished',
  'task.finished',
];

/**
 * A document a plugin offers to the AI panel (`aiContext`, API 1.2): a result of its
 * provider's `search`, shown in the picker. Nothing is fetched until the user picks it.
 */
export interface AiContextItem {
  /** Opaque to Baku: given back to `fetch` and `comment`. */
  id: string;
  title: string;
  description?: string;
  icon?: IconName;
  /** Where the document lives (shown, opened in the browser). */
  url?: string;
}

/** A document fetched for the AI panel: Markdown, sent as context (redacted, budgeted). */
export interface AiContextDocument {
  title: string;
  markdown: string;
  url?: string;
  /** Characters of the whole document when `markdown` was cut by the plugin. */
  size?: number;
}

/** What `comment` answers: the address of the comment, when the service gives it. */
export interface AiContextComment {
  url?: string | null;
}
