// WF3 host code (ADR 0020, WF-M4, decision W8): where a solution runs its Windows Workflow
// Foundation 3 workflows, found statically by `Baku.Wf3 hosts` (Roslyn, no build), mirrored from
// `crates/baku-core/src/wf3/` (camelCase, enums in kebab-case). Keep the three aligned. The UI
// says what replaces each usage for each conversion target, and writes the migration report of
// the solution.

/** What to scan: every C# project of the solution (absolute paths), WF3 or not. */
export interface Wf3HostsRequest {
  projects: string[];
}

export interface Wf3HostsResult {
  /** Output format of `Baku.Wf3` (1). */
  formatVersion: number;
  usages: Wf3HostUsage[];
  /** What the SQL services need (absent without them): tables and scripts to know about. */
  persistence?: Wf3Persistence;
  /** Files that could not be read, with why. */
  problems: { file: string; message: string }[];
  durationMs: number;
}

/**
 * Kinds of host code, in kebab-case:
 * - `runtime`: `new WorkflowRuntime(…)` (or a `workflowRuntime` configuration section, `config`);
 * - `start-runtime`, `stop-runtime`: `StartRuntime()`, `StopRuntime()` / `Dispose`;
 * - `create-workflow`: `CreateWorkflow(typeof(X), …)` (`workflow`: X's full name when known);
 * - `start-instance`, `instance-control`: `WorkflowInstance.Start()`, and `Suspend`, `Resume`,
 *   `Terminate`, `Abort`, `Unload`, `Load`, `GetWorkflowDefinition`;
 * - `runtime-event`: a handler of `WorkflowCompleted`, `WorkflowTerminated`, `WorkflowIdled`,
 *   `WorkflowSuspended`, `WorkflowAborted`… (`detail`: the event);
 * - `add-service`: `AddService(…)` of another service (`detail`: its type);
 * - `external-data-exchange`: `ExternalDataExchangeService` and the local services added to it
 *   (`detail`: the service type);
 * - `local-service-event`: a local service raising one of its `[ExternalDataExchange]` events
 *   (`detail`: `Interface.Event`);
 * - `sql-persistence`, `sql-tracking`: `SqlWorkflowPersistenceService`, `SqlTrackingService`
 *   (`detail`: the connection string or its name, never a password: masked);
 * - `scheduler`: `ManualWorkflowSchedulerService` / `DefaultWorkflowSchedulerService`;
 * - `dynamic-update`: `WorkflowChanges`, `ApplyWorkflowChanges`;
 * - `config`: a `<workflowRuntime>` (or `WorkflowRuntime`) section of an `.config` file;
 * - `wcf-workflow`: `WorkflowServiceHost`, `ReceiveActivity` hosting (System.WorkflowServices).
 */
export type Wf3HostKind =
  | 'runtime'
  | 'start-runtime'
  | 'stop-runtime'
  | 'create-workflow'
  | 'start-instance'
  | 'instance-control'
  | 'runtime-event'
  | 'add-service'
  | 'external-data-exchange'
  | 'local-service-event'
  | 'sql-persistence'
  | 'sql-tracking'
  | 'scheduler'
  | 'dynamic-update'
  | 'config'
  | 'wcf-workflow';

export interface Wf3HostUsage {
  kind: Wf3HostKind;
  /** The project (absolute path of its file) and the file (absolute), 1-based line and column. */
  project: string;
  file: string;
  line: number;
  column: number;
  /** The source line, trimmed (secrets in connection strings masked as `••••••`). */
  code: string;
  /** Full name of the workflow it concerns, when known (`create-workflow`). */
  workflow?: string;
  /** A type, an event, a connection string name: shown as is. */
  detail?: string;
}

export interface Wf3Persistence {
  /** The SQL persistence service is used (instances may be persisted in production). */
  persistence: boolean;
  /** The SQL tracking service is used. */
  tracking: boolean;
  /** Names of the connection strings they use (from code or `.config`), never their values. */
  connectionStrings: string[];
}
