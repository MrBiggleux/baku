// What a plugin sees: the `baku` object given to `activate`, and `definePlugin`. Implemented in
// the worker by `bootWorker` (worker.ts) over the messages of protocol.ts.
import type {
  AiContextComment,
  AiContextDocument,
  AiContextItem,
  CommentThread,
  Decoration,
  EventMap,
  EventName,
  Finding,
  FindingsBatch,
  ItemDetail,
  OutputLine,
  PickItem,
  StatusItem,
  ViewData,
  ViewQuery,
} from './data';
import type {
  DeviceFlowRequest,
  HttpRequest,
  HttpResponse,
  InputOptions,
  PickOptions,
  ProcessRequest,
  ProcessResult,
  WorkspaceInfo,
} from './protocol';

export interface Disposable {
  dispose(): void;
}

/** Cancellation of a request, in both directions (Baku cancels a hover; a plugin a fetch). */
export interface CancellationToken {
  readonly cancelled: boolean;
  onCancelled(listener: () => void): Disposable;
}

export interface CancellationSource {
  readonly token: CancellationToken;
  cancel(): void;
}

export interface ViewProvider {
  /** `query`: the choices and search of the view's bar (API 1.1; empty without a bar). */
  data(
    parent: string | undefined,
    token: CancellationToken,
    query: ViewQuery,
  ): ViewData | Promise<ViewData>;
  /** Markdown, or Markdown with buttons (API 1.1). */
  detail?(item: string, token: CancellationToken): ItemDetail | null | Promise<ItemDetail | null>;
  action?(item: string, action: string): void | Promise<void>;
}

/**
 * A provider of documents for the AI panel (`contributes.aiContext`, API 1.2). Baku asks
 * `search` as the user types in its picker, `fetch` only for the item the user picks, and
 * `comment` only after the user confirmed it (providers declared with `comment: true`).
 */
export interface AiContextProvider {
  /** Documents matching `query` (empty: recent or suggested ones), 50 at most. */
  search(query: string, token: CancellationToken): AiContextItem[] | Promise<AiContextItem[]>;
  fetch(item: string, token: CancellationToken): AiContextDocument | Promise<AiContextDocument>;
  comment?(
    item: string,
    markdown: string,
    token: CancellationToken,
  ): AiContextComment | void | Promise<AiContextComment | void>;
}

/** The API, given to `activate`. Every call goes through Baku, which checks the permissions. */
export interface Baku {
  readonly apiVersion: string;
  readonly plugin: { id: string; version: string };
  readonly l10n: {
    /** Language of the UI (`fr`, `en`, `sr`). */
    readonly language: string;
    /** Text of the plugin's `locales/<language>.json` (English, then the key, as fallbacks). */
    t(key: string, params?: Record<string, string | number>): string;
  };
  readonly cancellation: { source(): CancellationSource };
  readonly commands: {
    /** Handler of a command declared in `contributes.commands`. */
    register(id: string, handler: (args: unknown) => unknown): Disposable;
  };
  readonly window: {
    showMessage(
      level: 'info' | 'success' | 'warning' | 'error',
      text: string,
      detail?: string,
    ): Promise<void>;
    /** Opens an `https://` address in the browser (asks the user unless its host is allowed). */
    openUrl(url: string): Promise<boolean>;
    confirm(title: string, message: string | undefined, confirmLabel: string): Promise<boolean>;
    /** A choice in a list with a filter field (API 1.1); `null` when dismissed. */
    pick(items: PickItem[], options: PickOptions): Promise<string | null>;
    /** A text typed by the user (API 1.1); `null` when dismissed. */
    input(options: InputOptions): Promise<string | null>;
    /** Puts a text in the clipboard (API 1.1). */
    copyText(text: string): Promise<void>;
  };
  readonly output: {
    /** Lines of text, or decoded lines (`OutputLine`, API 1.1: level, location). */
    append(lines: string | OutputLine | (string | OutputLine)[], channel?: string): void;
    clear(channel?: string): void;
    show(channel?: string): void;
  };
  readonly status: {
    /** Shows (or hides with `null`) a status item declared in `contributes.statusItems`. */
    set(id: string, item: StatusItem | null): void;
  };
  readonly settings: {
    get<T = unknown>(key: string): T | undefined;
    all(): Record<string, unknown>;
    onChange(listener: (values: Record<string, unknown>) => void): Disposable;
  };
  /** The plugin's own keychain entries: values can be written and deleted, never read back. */
  readonly secrets: {
    has(name: string): Promise<boolean>;
    set(name: string, value: string): Promise<void>;
    delete(name: string): Promise<void>;
  };
  readonly network: {
    fetch(request: HttpRequest, token?: CancellationToken): Promise<HttpResponse>;
  };
  readonly auth: {
    /** OAuth device flow: Baku shows the code, opens the page, and keeps the token. */
    deviceFlow(request: DeviceFlowRequest, token?: CancellationToken): Promise<boolean>;
  };
  readonly processes: {
    run(request: ProcessRequest, token?: CancellationToken): Promise<ProcessResult>;
  };
  readonly native: {
    request(method: string, params?: unknown, token?: CancellationToken): Promise<unknown>;
    notify(method: string, params?: unknown): void;
    onNotification(method: string, listener: (params: unknown) => void): Disposable;
  };
  readonly services: {
    call(
      service: string,
      method: string,
      params?: unknown,
      token?: CancellationToken,
    ): Promise<unknown>;
  };
  /** Gitsune, the Git application of the suite (API 1.3, ADR 0005). */
  readonly git: {
    /** Whether Gitsune is installed. */
    gitsune(): Promise<boolean>;
    /**
     * A branch for the active workspace's repository, created in Gitsune (which asks first)
     * when it is installed, else its name copied (Baku says so).
     */
    createBranch(name: string): Promise<'gitsune' | 'copied'>;
  };
  readonly workspace: {
    current(): Promise<WorkspaceInfo | null>;
    readFile(path: string, area?: 'workspace' | 'cache'): Promise<string>;
    writeFile(path: string, text: string, area?: 'workspace' | 'cache'): Promise<void>;
    listFiles(dir: string): Promise<{ name: string; path: string; isDir: boolean }[]>;
  };
  readonly findings: {
    /** Replaces the findings of a collection declared in `contributes.findings`. */
    set(collection: string, batch: FindingsBatch): Promise<void>;
    clear(collection: string): Promise<void>;
    /** Handler of a `contributes.findingActions` action. */
    onAction(
      action: string,
      handler: (finding: Finding, collection: string) => unknown,
    ): Disposable;
  };
  readonly views: {
    register(view: string, provider: ViewProvider): Disposable;
    refresh(view: string): void;
    /** Shows the view in the Plugin views panel with `item` selected and its detail (API 1.1). */
    reveal(view: string, item: string): void;
  };
  readonly editor: {
    onHover(
      pattern: string,
      handler: (
        match: string,
        place: { path: string; line: number },
        token: CancellationToken,
      ) => string | null | Promise<string | null>,
    ): Disposable;
    onLink(
      pattern: string,
      handler: (
        match: string,
      ) =>
        | { url?: string; command?: string; args?: unknown }
        | null
        | Promise<{ url?: string; command?: string; args?: unknown } | null>,
    ): Disposable;
    /** Replaces the decorations of `key` (one set per purpose). */
    setDecorations(key: string, decorations: Decoration[]): void;
    setCommentThreads(threads: CommentThread[]): void;
    onReply(handler: (thread: string, text: string) => unknown): Disposable;
    /** "Resolve" / "Reopen" of a thread with `canResolve` (API 1.1). */
    onResolve(handler: (thread: string, resolved: boolean) => unknown): Disposable;
    /**
     * Which matches of a pattern with `verify` are real (API 1.1): Baku asks once per
     * document with its distinct matches (200 at most) and links only those returned.
     */
    onVerify(
      pattern: string,
      handler: (matches: string[], token: CancellationToken) => string[] | Promise<string[]>,
    ): Disposable;
  };
  /** Documents offered to the AI panel (API 1.2). */
  readonly aiContext: {
    /** Answers the provider `provider` declared in `contributes.aiContext`. */
    register(provider: string, implementation: AiContextProvider): Disposable;
  };
  readonly events: {
    on<E extends EventName>(name: E, listener: (data: EventMap[E]) => void): Disposable;
  };
}

export interface PluginDefinition {
  /** Version of `@baku/plugin-api` the plugin was built with (set by `definePlugin`). */
  apiVersion?: string;
  activate(baku: Baku): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}
