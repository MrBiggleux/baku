// markdownlint (MIT, docs/licenses.md) off the UI thread (issue #74): one document per message,
// its configuration given by the editor (the workspace's `.markdownlint.json`, else Baku's
// defaults). Answers the issues with their place; nothing else is read or written.
import { lint } from 'markdownlint/sync';
import type { LintIssue, LintRequest } from './lint';

self.onmessage = (event: MessageEvent<LintRequest>) => {
  const { id, text, config } = event.data;
  let issues: LintIssue[] = [];
  try {
    const results = lint({ strings: { doc: text }, config, handleRuleFailures: true });
    issues = (results.doc ?? []).map((r) => ({
      line: r.lineNumber,
      column: r.errorRange?.[0] ?? 1,
      length: r.errorRange?.[1] ?? 0,
      rule: r.ruleNames[0] ?? '',
      alias: r.ruleNames[1] ?? '',
      description: r.ruleDescription,
      detail: r.errorDetail ?? '',
      url: r.ruleInformation ?? '',
    }));
  } catch {
    // An invalid configuration: no issue rather than a broken editor.
  }
  self.postMessage({ id, issues });
};
