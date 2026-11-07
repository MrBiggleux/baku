// Windows Workflow Foundation 3 migration assistant (ADR 0020, decision W4): the workflow model
// read statically by `dotnet/Baku.Wf3` (`Wf3Model`), mirrored from `crates/baku-core/src/wf3/`
// (camelCase, enums in kebab-case). Keep the three aligned. Every view and generator reads only
// this model.

/** What `wf3/read` gives for one project. */
export interface Wf3ReadResult {
  /** Output format of `Baku.Wf3` (1). */
  formatVersion: number;
  /** The project file read (absolute). */
  project: string;
  workflows: Wf3Workflow[];
  /** Custom activity types the workflows use: from source, or read from a referenced assembly. */
  customActivities: Wf3CustomActivity[];
  /** Files that could not be read, with why (the others are still read). */
  problems: Wf3Problem[];
  durationMs: number;
}

export type Wf3WorkflowKind = 'sequential' | 'state-machine' | 'activity';
export type Wf3Source = 'xoml' | 'code';
export type Wf3Target = 'csharp' | 'corewf';

export interface Wf3Workflow {
  /** Class name (`OrderWorkflow`). */
  name: string;
  /** With its namespace (`Contoso.Orders.Workflows.OrderWorkflow`). */
  fullName: string;
  /** Sequential or state machine workflow, or a composite custom activity built in the designer. */
  kind: Wf3WorkflowKind;
  source: Wf3Source;
  /** Definition: the `.xoml`, or the `.designer.cs` of a code-only workflow (absolute). */
  file: string;
  /** The code-beside (`.xoml.cs`) or the class file next to the designer file (absolute). */
  codeFile?: string;
  /** The `.rules` file of the workflow (absolute). */
  rulesFile?: string;
  root: Wf3Activity;
  /** Fields and dependency properties of the workflow class (its data). */
  fields: Wf3Field[];
  /** Rule sets of the `.rules` file (`Policy` activities). */
  ruleSets: Wf3RuleSet[];
  /** Declarative conditions of the `.rules` file (`RuleConditionReference`). */
  conditions: Wf3Condition[];
  findings: Wf3Finding[];
  /** Activities in the tree, the root included. */
  activityCount: number;
  /** 1 (trivial) to 5 (hard): activities, custom and unsupported ones, services, rules. */
  complexity: number;
  /** Target recommended by decision W1. */
  recommended: Wf3Target;
  /** Why (codes translated by the UI): `state-machine`, `long-delay`, `local-service`, `simple`… */
  recommendedBecause: string[];
}

export interface Wf3Activity {
  /** Its `Name` (unique in the workflow). */
  name: string;
  /** Short type name (`IfElseActivity`, `ApproveOrderActivity`). */
  type: string;
  /** Full type name when known (`System.Workflow.Activities.IfElseActivity`). */
  fullType?: string;
  /** What the activity is, for the views and the generators. */
  kind: Wf3ActivityKind;
  properties: Wf3Property[];
  children: Wf3Activity[];
  /** Where it is declared (designer file or XOML). */
  location?: Wf3Location;
}

/**
 * Known activities of `System.Workflow.Activities` / `ComponentModel` in kebab-case
 * (`if-else`, `if-else-branch`, `while`, `code`…), `custom` for a type of the solution or of a
 * referenced assembly, `unknown` for a type that cannot be resolved.
 */
export type Wf3ActivityKind =
  | 'sequential-workflow'
  | 'state-machine-workflow'
  | 'sequence'
  | 'code'
  | 'if-else'
  | 'if-else-branch'
  | 'while'
  | 'parallel'
  | 'replicator'
  | 'delay'
  | 'listen'
  | 'event-driven'
  | 'state'
  | 'state-initialization'
  | 'state-finalization'
  | 'set-state'
  | 'handle-external-event'
  | 'call-external-method'
  | 'policy'
  | 'invoke-workflow'
  | 'terminate'
  | 'throw'
  | 'suspend'
  | 'fault-handlers'
  | 'fault-handler'
  | 'cancellation-handler'
  | 'compensatable-sequence'
  | 'compensate'
  | 'compensation-handler'
  | 'transaction-scope'
  | 'compensatable-transaction-scope'
  | 'synchronization-scope'
  | 'conditioned-activity-group'
  | 'event-handling-scope'
  | 'event-handlers'
  | 'web-service-input'
  | 'web-service-output'
  | 'web-service-fault'
  | 'invoke-web-service'
  | 'send'
  | 'receive'
  | 'custom'
  | 'unknown';

export interface Wf3Property {
  name: string;
  /** Text of the value: a literal, `Activity.Path` of a bind, a handler or condition name. */
  value: string;
  /**
   * `literal`; `bind` (`ActivityBind`: `value` is `Name.Path`); `handler` (an event handler
   * method of the class); `code-condition` (a method); `rule-condition` (a condition of the
   * `.rules` file, by name); `rule-set` (a rule set of
   * the `.rules` file, by name, for a `Policy`); `type` (a type, e.g. `InterfaceType`).
   */
  kind: 'literal' | 'bind' | 'handler' | 'code-condition' | 'rule-condition' | 'rule-set' | 'type';
}

export interface Wf3Location {
  file: string;
  /** 1-based. */
  line: number;
  column?: number;
}

export interface Wf3Field {
  name: string;
  /** C# type as written (`decimal`, `Order`, `List<string>`). */
  type: string;
  /** Dependency property (`DependencyProperty.Register`) rather than a plain field. */
  dependencyProperty?: boolean;
}

export interface Wf3RuleSet {
  name: string;
  /** `ChainingBehavior` of WF3: `None`, `UpdateOnly` (explicit `Update` actions), `Full`. */
  chaining: 'none' | 'update-only' | 'full';
  rules: Wf3Rule[];
}

export interface Wf3Rule {
  name: string;
  priority: number;
  active: boolean;
  /** `Always` or `Never`. */
  reevaluation: 'always' | 'never';
  /** The condition printed as C# (`this.Order.Total > 1000m`). */
  condition: string;
  /** Statements printed as C#, each ending with `;`. */
  then: string[];
  else: string[];
}

export interface Wf3Condition {
  name: string;
  /** Printed as C#. */
  expression: string;
}

/**
 * Something the conversion cannot do alone (decision W8). `code` is translated by the UI
 * (`wf3.findings.<code>`); `detail` is shown as is (a type, a method, a service interface).
 */
export interface Wf3Finding {
  code:
    | 'custom-activity'
    | 'custom-activity-binary'
    | 'local-service'
    | 'long-delay'
    | 'forward-chaining'
    | 'unsupported-activity'
    | 'compensation'
    | 'transaction'
    | 'web-service'
    | 'dynamic-update'
    | 'unknown-type'
    | 'xoml-code-beside';
  severity: 'info' | 'warning';
  /** The activity concerned (its name), when there is one. */
  activity?: string;
  detail?: string;
}

export interface Wf3CustomActivity {
  /** Full type name. */
  fullName: string;
  /** Its base type (`Activity`, `SequenceActivity`…). */
  baseType: string;
  /** Source file (absolute), or absent for a type read from an assembly. */
  file?: string;
  /** Assembly it was read from, when there is no source. */
  assembly?: string;
  /** Dependency properties (name and type). */
  properties: Wf3Field[];
  /** It overrides `Execute` (its body is to be rewritten by hand). */
  overridesExecute: boolean;
}

export interface Wf3Problem {
  file: string;
  message: string;
}
