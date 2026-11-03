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
  actions?: { id: string; title: string; icon?: IconName }[];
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
  actions?: { id: string; title: string; icon?: IconName }[];
}

/** Content of a view, by its kind. */
export type ViewData =
  | { kind: 'tree'; items: ViewItem[]; message?: string }
  | { kind: 'table'; columns: TableColumn[]; rows: TableRow[]; message?: string }
  | { kind: 'markdown'; markdown: string };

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
}

export interface StatusItem {
  text: string;
  tooltip?: string;
  icon?: IconName;
  tone?: Tone;
  /** Command of the plugin run by a click. */
  command?: string;
}

/** Events a plugin can follow (`events.on`, activation `onEvent:<name>`). */
export interface EventMap {
  'workspace.opened': { name: string; kind: string };
  'file.saved': { path: string };
  'build.finished': {
    workspace: string;
    action: string;
    target: string;
    status: 'succeeded' | 'failed' | 'cancelled';
    errors: number;
    warnings: number;
    durationMs: number;
  };
  'tests.finished': {
    workspace: string;
    passed: number;
    failed: number;
    skipped: number;
    durationMs: number;
    cancelled: boolean;
  };
  'debug.finished': { workspace: string; name: string; target: string };
  'task.finished': { workspace: string; label: string; exitCode: number | null };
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
