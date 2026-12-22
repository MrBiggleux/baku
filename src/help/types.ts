// From Gitsune ae9906a `src/help/types.ts`; differences: English comments, Baku topics and groups,
// texts of the dialog itself (title, search, release notes, what's new) in the `help` locale zone
// instead of the content, `gestures` for the shortcut table.
//
// Built-in help: topics, content blocks, and texts by language (`fr.ts`, `en.ts`, `sr.ts`).
//
// The content is data: every language provides every topic (TypeScript checks it) with the same
// blocks (help.test.ts). In the texts, `code`, **bold** and [link](#topic) are formatted, and
// `{key:commandPalette}` becomes the shortcut of the system (`lib/shortcuts.ts`: Ctrl+Shift+P,
// ⇧⌘P…), never a hard-coded "Ctrl+…".

/** Topics, in the order of the table of contents (group by group) and of the "next" buttons. */
export const HELP_TOPICS = [
  'start',
  'tabs',
  // Workspace trust and restricted mode (ADR 0023, trust.ts).
  'trust',
  'explorer',
  'projects',
  // .resx and .settings editors, effective configuration of appsettings (issue #62, resources.ts).
  'resources',
  'nuget',
  // npm, pnpm, Yarn and Bun packages (npm.ts).
  'npm',
  'retarget',
  'editor',
  // Editor groups, pinned tabs, language mode, minimap, restored editors (issue #71,
  // editorGroups.ts).
  'groups',
  // Hidden symbols, indentation and .editorconfig (issue #63, whitespace.ts).
  // Notes (a scratchpad) and "Open in Baku" in the file manager (notes.ts).
  'notes',
  'whitespace',
  'intelligence',
  // Decompiled sources and SourceLink (issue #78, decompiled.ts).
  'decompiled',
  // Outline panel (issue #70, outline.ts).
  'outline',
  // HTML, CSS, JSON, formatters and exclusions (issue #72, languages.ts).
  'languages',
  // Sass and Less: imports, Angular's component style, Web Compiler (styles.ts).
  'styles',
  'diagrams',
  // Live component preview, React templates and snippets (preview.ts).
  'preview',
  // Design pattern templates (issue #55, patterns.ts).
  'patterns',
  'markdown',
  'search',
  'panels',
  // Notification centre (issue #68, notifications.ts).
  'notifications',
  'terminal',
  'tasks',
  // Structured logs and log files (issue #57, logs.ts).
  'logs',
  // Log sources, network reception and traces (issue #60, logSources.ts).
  'logSources',
  'build',
  'netfx',
  // T4 text templates (t4.ts).
  't4',
  // IIS Express, configuration transforms, AngularJS navigation (legacy.ts).
  'legacy',
  // Windows Workflow Foundation 3: detection, compile check, retargeting (ADR 0020, wf3.ts).
  'wf3',
  'debug',
  // Stack trace analysis (stack.ts).
  'stack',
  // Developer toolbox (devtools.ts).
  'devtools',
  'tests',
  // Code coverage of the test runs (issue #77, coverage.ts).
  'coverage',
  // Entity Framework manager (ADR 0018, ef.ts).
  'ef',
  // C# scratches and the SQL console (scratch.ts).
  'scratch',
  // Boards of the Arduino ecosystem (ADR 0019, boards.ts).
  'boards',
  // Serial Monitor, Serial Plotter and USB devices (ADR 0019, E-M2, serial.ts).
  'serial',
  // Rust and C/C++: rust-analyzer, clangd, cargo and CMake tasks (ADR 0021, native.ts).
  'native',
  // Live counters, CPU flame graph, heap snapshots and AI analysis (ADR 0012, profiler.ts).
  'profiler',
  // .NET Aspire: the AppHost's resources, its dashboard, attaching to a service (aspire.ts).
  'aspire',
  // Jira, Confluence, GitHub and webhooks (issue #49, integrations.ts).
  'integrations',
  // Git state and the Gitsune hand-off (issue #75, gitsune.ts).
  'git',
  'plugins',
  // AI chat panel (issue #58, ai.ts).
  'ai',
  // CodeQL and SonarQube, the built-in analysis plugins (issue #52).
  'analysis',
  'commands',
  'appearance',
  // Settings, shortcuts, launch configurations and tasks of another IDE (migrate.ts).
  'migrate',
  // The tools Baku and the projects need (prerequisites.ts).
  'prerequisites',
  'shortcuts',
  'releases',
] as const;

export type HelpTopicId = (typeof HELP_TOPICS)[number];

/** Parts of the table of contents (titles in the `help.groups` locale zone). */
export const HELP_GROUPS = ['use', 'configure', 'reference'] as const;
export type HelpGroup = (typeof HELP_GROUPS)[number];

/** Part of the table of contents of each topic: daily work, settings, reference. */
export const TOPIC_GROUP: Record<HelpTopicId, HelpGroup> = {
  start: 'use',
  tabs: 'use',
  trust: 'use',
  explorer: 'use',
  projects: 'use',
  resources: 'use',
  nuget: 'use',
  npm: 'use',
  retarget: 'use',
  editor: 'use',
  groups: 'use',
  notes: 'use',
  whitespace: 'use',
  intelligence: 'use',
  decompiled: 'use',
  outline: 'use',
  languages: 'use',
  styles: 'use',
  diagrams: 'use',
  preview: 'use',
  patterns: 'use',
  markdown: 'use',
  search: 'use',
  panels: 'use',
  notifications: 'use',
  terminal: 'use',
  tasks: 'use',
  logs: 'use',
  logSources: 'use',
  build: 'use',
  netfx: 'use',
  t4: 'use',
  legacy: 'use',
  wf3: 'use',
  debug: 'use',
  stack: 'use',
  devtools: 'use',
  tests: 'use',
  coverage: 'use',
  ef: 'use',
  scratch: 'use',
  boards: 'use',
  serial: 'use',
  native: 'use',
  profiler: 'use',
  aspire: 'use',
  integrations: 'use',
  git: 'use',
  plugins: 'use',
  ai: 'use',
  analysis: 'use',
  commands: 'use',
  appearance: 'configure',
  migrate: 'configure',
  prerequisites: 'configure',
  shortcuts: 'reference',
  releases: 'reference',
};

export type HelpBlock =
  | { type: 'p'; text: string }
  /** Subheading. */
  | { type: 'h'; text: string }
  | { type: 'list'; items: string[] }
  /** Numbered steps. */
  | { type: 'steps'; items: string[] }
  /** Snippet to copy; `title`: file or context ("Terminal", ".editorconfig"). */
  | { type: 'code'; code: string; title?: string }
  /** Callout: advice or warning. */
  | { type: 'tip'; text: string }
  | { type: 'table'; head: string[]; rows: string[][] }
  /** Table of the keyboard shortcuts, built from `lib/shortcuts.ts`. */
  | { type: 'shortcuts' }
  /** Release notes, read from CHANGELOG.md (see `lib/releaseNotes.ts`). */
  | { type: 'releases' };

export interface HelpTopicContent {
  title: string;
  /** One sentence, under the title and as a tooltip in the table of contents. */
  summary: string;
  /** Extra words for the search. */
  keywords?: string;
  blocks: HelpBlock[];
}

export interface HelpContent {
  /**
   * Gestures without a named shortcut, after the shortcuts in their table: [action, gesture]
   * (the gesture may contain `{key:…}`).
   */
  gestures: [string, string][];
  topics: Record<HelpTopicId, HelpTopicContent>;
}
