// Entity Framework manager (ADR 0018): the engine's types, mirrored from `crates/baku-core/src/ef/`
// (camelCase, enums in kebab-case). Keep both aligned.

/* ── Model (`ef/model.rs`, written by `dotnet/Baku.EfProbe/ModelWriter.cs`) ── */

export interface EfModel {
  /** EF Core version that built the model; absent for an EDMX. */
  productVersion?: string;
  entities: EfEntity[];
}

export interface EfEntity {
  /** Unique name in the model (`Shop.Customer`, or a shared type's name: `OrderProduct`). */
  name: string;
  displayName?: string;
  shortName?: string;
  clrType?: string;
  baseType?: string;
  abstract?: boolean;
  sharedType?: boolean;
  keyless?: boolean;
  owned?: boolean;
  ownership?: { owner: string; navigation?: string; collection?: boolean };
  table?: string;
  schema?: string;
  view?: string;
  viewSchema?: string;
  sqlQuery?: string;
  /** `TPH`, `TPT`, `TPC`. */
  mappingStrategy?: string;
  comment?: string;
  discriminator?: string;
  discriminatorValue?: string;
  /** Declared on this type (a derived type's own; its base has the others). */
  properties: EfProperty[];
  complexProperties?: EfComplexProperty[];
  keys: EfKey[];
  foreignKeys: EfForeignKey[];
  navigations: EfNavigation[];
  skipNavigations: EfSkipNavigation[];
  indexes: EfIndex[];
}

export interface EfProperty {
  name: string;
  clrType?: string;
  column?: string;
  columnType?: string;
  nullable?: boolean;
  primaryKey?: boolean;
  foreignKey?: boolean;
  shadow?: boolean;
  concurrencyToken?: boolean;
  /** `OnAdd`, `OnUpdate`, `OnAddOrUpdate`. */
  valueGenerated?: string;
  maxLength?: number;
  defaultValueSql?: string;
  computedSql?: string;
  comment?: string;
}

export interface EfComplexProperty {
  name: string;
  clrType?: string;
  nullable?: boolean;
  collection?: boolean;
  properties: EfProperty[];
}

export interface EfKey {
  properties: string[];
  primary?: boolean;
  name?: string;
}

export interface EfForeignKey {
  properties: string[];
  principalEntity: string;
  principalKey: string[];
  deleteBehavior?: string;
  required?: boolean;
  unique?: boolean;
  ownership?: boolean;
  dependentToPrincipal?: string;
  principalToDependent?: string;
  name?: string;
}

export interface EfNavigation {
  name: string;
  target: string;
  collection?: boolean;
  onDependent?: boolean;
  inverse?: string;
}

export interface EfSkipNavigation {
  name: string;
  target: string;
  collection?: boolean;
  joinEntity?: string;
  inverse?: string;
}

export interface EfIndex {
  properties: string[];
  unique?: boolean;
  name?: string;
  filter?: string;
}

/* ── Discovery (`ef/discover.rs`) ─────────────────────────────────────────── */

export type EfFramework = 'core' | 'ef6';

export interface EfDiscovery {
  projects: EfProject[];
  /** `.edmx` files of the workspace (relative paths). */
  edmx: string[];
  tool: EfTool | null;
}

export interface EfProject {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  name: string;
  /** `null`: no EF package (a startup candidate only). */
  framework: EfFramework | null;
  efVersion?: string;
  designVersion?: string;
  providers: string[];
  targetFrameworks: string[];
  netfx: boolean;
  executable: boolean;
  references: string[];
  contexts: SourceContext[];
  migrations: SourceMigration[];
  connectionStrings: string[];
}

export interface SourceContext {
  name: string;
  namespace?: string;
  file: string;
  line: number;
  factory?: string;
  entitySets: { name: string; entity: string; file?: string; line?: number }[];
}

export interface SourceMigration {
  id: string;
  name: string;
  context?: string;
  file: string;
}

export interface EfTool {
  kind: 'local' | 'global';
  version?: string;
  path: string;
}

/* ── Probe (`ef/probe.rs`) ────────────────────────────────────────────────── */

export interface ProbeRequest {
  startupAssembly: string;
  assembly: string;
  workingDir: string;
  context?: string;
  netfx?: boolean;
}

export interface ProbeResult {
  framework?: 'ef-core' | 'ef6';
  efVersion?: string;
  runtime?: string;
  contexts: ProbedContext[];
  error?: string;
  messages: { level: string; text: string }[];
  durationMs: number;
  totalMs: number;
}

export interface ProbedContext {
  name: string;
  fullName?: string;
  assembly?: string;
  factory?: string;
  provider?: string;
  model?: EfModel;
  error?: string;
  durationMs: number;
}

/* ── Commands (`ef/tool.rs`) ──────────────────────────────────────────────── */

export type EfOperation =
  | { kind: 'migrations-list' }
  | { kind: 'migrations-add'; name: string; outputDir?: string }
  | { kind: 'migrations-remove'; force?: boolean }
  | { kind: 'migrations-script'; from?: string; to?: string; idempotent?: boolean; output: string }
  | { kind: 'database-update'; migration?: string }
  | { kind: 'db-context-info' }
  | {
      kind: 'db-context-scaffold';
      /** `ConnectionStrings:Shop`: always a name, never a connection string (decision 20). */
      connectionName: string;
      provider: string;
      outputDir?: string;
      contextDir?: string;
      contextName?: string;
      tables?: string[];
      schemas?: string[];
      dataAnnotations?: boolean;
      noOnConfiguring?: boolean;
      useDatabaseNames?: boolean;
      force?: boolean;
    }
  | { kind: 'tool-install'; version: string; global?: boolean };

export interface EfTarget {
  root: string;
  /** Project of the contexts and migrations (absolute project file). */
  project: string;
  /** Startup project (absolute project file). */
  startupProject: string;
  context?: string;
  configuration?: string;
  framework?: string;
  noBuild?: boolean;
  /** EF6: built assemblies and the EntityFramework version (its tools). */
  ef6?: {
    assembly: string;
    startupAssembly: string;
    version: string;
    netfx?: boolean;
  };
}

export interface EfMigration {
  id: string;
  name: string;
  safeName?: string | null;
  /** `null`: the database could not be reached. */
  applied?: boolean | null;
}

/** What `database update` names before running: never the connection string. */
export interface EfContextInfo {
  type?: string;
  providerName?: string;
  databaseName?: string;
  dataSource?: string;
}

/** `.baku/ef/<Context>.diagram.json` (decision 23). */
export interface EfDiagramPositions {
  version: number;
  /** Full name of the context. */
  context: string;
  nodes: Record<string, { x: number; y: number }>;
}
