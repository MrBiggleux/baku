// WF3 conversion (ADR 0020, WF-M2, decisions W6 to W8): what `Baku.Wf3 convert` generates for
// workflows of a project, mirrored from `crates/baku-core/src/wf3/` (camelCase, enums in
// kebab-case). Keep the three aligned. Nothing is written by the engine: the UI previews the
// files, then writes them, adds the new project to the solution and records the conversion in
// `.baku/wf3/migration.json`.

export type Wf3ConvertTarget = 'csharp' | 'corewf';

/** What to convert, and where. */
export interface Wf3ConvertRequest {
  /** The WF3 project (absolute path of its file). */
  project: string;
  /** Full names of the workflows to convert (all of the project when empty). */
  workflows: string[];
  target: Wf3ConvertTarget;
  /** The new SDK-style project (decision W6). */
  output: {
    /** Project name (`Tailspin.Intranet.Workflows.Modern`). */
    name: string;
    /** Folder of the new project (absolute). */
    directory: string;
    /** `net8.0` by default. */
    targetFramework: string;
    /** Root namespace of the generated code. */
    rootNamespace: string;
  };
}

export interface Wf3Conversion {
  /** Output format of `Baku.Wf3` (1). */
  formatVersion: number;
  target: Wf3ConvertTarget;
  /** The new project file (absolute path and text). */
  project: { path: string; text: string };
  /** Files to write (absolute paths, under the new project's folder). */
  files: Wf3GeneratedFile[];
  workflows: Wf3ConvertedWorkflow[];
  durationMs: number;
}

export interface Wf3GeneratedFile {
  path: string;
  text: string;
  /**
   * `workflow` (the converted workflow), `rules` (its rule sets and conditions as methods),
   * `events` (the events of its local services), `activity` (a custom activity to rewrite), or
   * `support` (shared by several workflows).
   */
  kind: 'workflow' | 'rules' | 'events' | 'activity' | 'support';
  /** Full name of the workflow it belongs to (absent for a shared file). */
  workflow?: string;
  /** The original file it comes from (absolute), shown on the left of the diff. */
  source?: string;
}

export interface Wf3ConvertedWorkflow {
  fullName: string;
  /** Full name of the generated class. */
  generatedName: string;
  /** Generated files of this workflow (absolute paths). */
  files: string[];
  /** What is left to do by hand, also written as `// TODO(wf3): …` in the files. */
  todos: Wf3Todo[];
}

/** A step left to the developer (decision W8): translated by the UI from its code. */
export interface Wf3Todo {
  /**
   * A finding code of the reader (`custom-activity`, `local-service`, `long-delay`,
   * `forward-chaining`, `unsupported-activity`…), or one of the conversion: `handler-body` (a
   * handler uses WF3 types and was commented out), `persistence` (the workflow waited long or for
   * events: its state is to be kept somewhere), `host` (the code that started it, to update).
   */
  code: string;
  /** Generated file and 1-based line of the `TODO(wf3)` comment. */
  file: string;
  line: number;
  /** The activity concerned (its name). */
  activity?: string;
  /** A type, a member, a duration, shown as is. */
  detail?: string;
}

/** `.baku/wf3/migration.json` of the workspace: which workflow was converted, how, when. */
export interface Wf3MigrationRecord {
  version: 1;
  conversions: {
    /** Location of the WF3 project and full name of the workflow. */
    project: string;
    workflow: string;
    target: Wf3ConvertTarget;
    /** Location of the generated project. */
    output: string;
    files: string[];
    /** ISO date. */
    convertedAt: string;
  }[];
}
