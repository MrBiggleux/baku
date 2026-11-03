// The markdownlint worker's client (issue #74): one worker for every document, started on the
// first lint, requests answered in order and dropped when superseded. Configuration: the
// workspace's `.markdownlint.json` (or `.markdownlint.jsonc`), read by the caller, else Baku's
// defaults (markdownlint's, without the line length rule MD013, which prose rarely follows).
import LintWorker from './lint.worker.ts?worker';

export interface LintIssue {
  /** 1-based line and column; `length` 0: the whole line. */
  line: number;
  column: number;
  length: number;
  /** `MD009`, and its alias (`no-trailing-spaces`). */
  rule: string;
  alias: string;
  description: string;
  detail: string;
  /** The rule's documentation. */
  url: string;
}

export interface LintRequest {
  id: number;
  text: string;
  config: Record<string, unknown>;
}

/** Baku's defaults when the workspace has no configuration of its own. */
export const DEFAULT_LINT_CONFIG: Record<string, unknown> = { default: true, MD013: false };

/** A `.markdownlint.json(c)` read leniently (comments allowed); `null` when unreadable. */
export function parseLintConfig(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(
      text.replace(
        /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
        (_, string: string | undefined) => string ?? '',
      ),
    );
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, (issues: LintIssue[]) => void>();

function start(): Worker {
  const created = new LintWorker();
  created.onmessage = (event: MessageEvent<{ id: number; issues: LintIssue[] }>) => {
    waiting.get(event.data.id)?.(event.data.issues);
    waiting.delete(event.data.id);
  };
  created.onerror = () => {
    for (const resolve of waiting.values()) resolve([]);
    waiting.clear();
    worker = null;
  };
  return created;
}

/** The issues markdownlint finds in a document. */
export function lintMarkdown(text: string, config: Record<string, unknown>): Promise<LintIssue[]> {
  worker ??= start();
  const id = ++next;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, text, config } satisfies LintRequest);
  });
}
