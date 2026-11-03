// Integrations in the editor (issue #49), installed with the first editor and idle while they
// are turned off:
// - Jira issue keys (`SHOP-142`) in code, comments and strings become links (to the Jira panel)
//   with a hover card; the keys of a document are looked up in one batched, cached request
//   (lib/connectors/jira.ts), only those that exist are linked;
// - the review threads of a GitHub PR, shown from the GitHub panel, are marked on their lines
//   (summary after the code, whole thread in the hover, with "resolve").
// These are the editor hooks the built-in plugins of ADR 0010 will need.
import type { PrThread } from '@bestiaire/connectors';
import { currentLocale, t } from '../i18n';
import { threadMarkdown, threadSummary, threadsByFile } from '../lib/connectors/github';
import { findKeyRanges, issueHover } from '../lib/connectors/jira';
import { useGitHub } from '../store/github';
import { useIntegrations } from '../store/integrations';
import { lookupIssues, openIssue } from '../store/jira';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

type Model = monaco.editor.ITextModel;

/** Lines scanned for keys, and keys asked, per document at most. */
const MAX_LINES = 20_000;
const MAX_KEYS = 200;
const JIRA_SCHEME = 'baku-jira';
const RESOLVE = 'baku.review.resolve';

const jiraOn = () => useIntegrations.getState().enabled.jira;

/** Keys of a document with their places (1-based lines, Monaco columns). */
function keysOf(model: Model) {
  const found: { key: string; range: monaco.IRange }[] = [];
  const lines = Math.min(model.getLineCount(), MAX_LINES);
  for (let line = 1; line <= lines && found.length < MAX_KEYS * 4; line++) {
    const text = model.getLineContent(line);
    if (!/[A-Z]-\d/.test(text)) continue;
    for (const r of findKeyRanges(text))
      found.push({
        key: r.key,
        range: {
          startLineNumber: line,
          startColumn: r.start + 1,
          endLineNumber: line,
          endColumn: r.end + 1,
        },
      });
  }
  return found;
}

function installJira() {
  monaco.languages.registerLinkProvider('*', {
    async provideLinks(model) {
      if (!jiraOn()) return { links: [] };
      const places = keysOf(model);
      if (!places.length) return { links: [] };
      const keys = [...new Set(places.map((p) => p.key))].slice(0, MAX_KEYS);
      const issues = await lookupIssues(keys);
      return {
        links: places
          .filter((p) => issues.get(p.key))
          .map((p) => ({
            range: p.range,
            url: monaco.Uri.from({ scheme: JIRA_SCHEME, path: p.key }),
            tooltip: `${p.key}: ${issues.get(p.key)!.summary}`,
          })),
      };
    },
  });
  monaco.languages.registerHoverProvider('*', {
    async provideHover(model, position) {
      if (!jiraOn()) return null;
      const line = model.getLineContent(position.lineNumber);
      const at = findKeyRanges(line).find(
        (r) => position.column >= r.start + 1 && position.column <= r.end + 1,
      );
      if (!at) return null;
      const issue = (await lookupIssues([at.key])).get(at.key);
      if (!issue) return null;
      return {
        range: {
          startLineNumber: position.lineNumber,
          startColumn: at.start + 1,
          endLineNumber: position.lineNumber,
          endColumn: at.end + 1,
        },
        contents: [{ value: issueHover(issue, t) }],
      };
    },
  });
  monaco.editor.registerLinkOpener({
    open(resource) {
      if (resource.scheme !== JIRA_SCHEME) return false;
      openIssue(resource.path.replace(/^\//, ''));
      return true;
    },
  });
}

/** Decorations of the review threads, by model. */
const shown = new Map<Model, string[]>();

/** Tab and path of a document's model (`baku://<tab id>/<path>`, editor/index.ts). */
function docOf(model: Model): { tabId: string; path: string } | null {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: model.uri.path.slice(1) };
}

function threadDecorations(
  model: Model,
  threads: PrThread[],
): monaco.editor.IModelDeltaDecoration[] {
  const locale = currentLocale();
  return threads.map((thread) => {
    const line = Math.min(thread.line!, model.getLineCount());
    const actions = thread.canResolve
      ? `\n\n[${t(thread.resolved ? 'connectors.github.reopen' : 'connectors.github.resolve')}](command:${RESOLVE}?${encodeURIComponent(JSON.stringify([thread.id, !thread.resolved]))})`
      : '';
    return {
      range: {
        startLineNumber: line,
        startColumn: 1,
        endLineNumber: line,
        endColumn: model.getLineMaxColumn(line),
      },
      options: {
        isWholeLine: true,
        className: thread.resolved ? 'cx-review-line resolved' : 'cx-review-line',
        hoverMessage: { value: threadMarkdown(thread, t, locale) + actions, isTrusted: true },
        after: {
          content: `  ${threadSummary(thread)}`,
          inlineClassName: thread.resolved ? 'cx-review-after resolved' : 'cx-review-after',
        },
      },
    };
  });
}

function paint(model: Model) {
  if (model.isDisposed()) return;
  const review = useGitHub.getState().review;
  const doc = docOf(model);
  let threads: PrThread[] = [];
  if (review && doc && useIntegrations.getState().enabled.github) {
    const root = useWorkspace.getState().tabs.find((tab) => tab.id === doc.tabId)?.workspace?.root;
    if (root === review.root)
      threads = threadsByFile(review.threads, review.prefix).get(doc.path) ?? [];
  }
  const previous = shown.get(model) ?? [];
  if (!previous.length && !threads.length) return;
  shown.set(model, model.deltaDecorations(previous, threadDecorations(model, threads)));
}

function installReview() {
  monaco.editor.registerCommand(RESOLVE, (_accessor, threadId: string, resolved: boolean) => {
    void useGitHub.getState().resolve(threadId, resolved);
  });
  monaco.editor.onDidCreateModel((model) => paint(model));
  monaco.editor.onWillDisposeModel((model) => shown.delete(model));
  const repaint = () => monaco.editor.getModels().forEach(paint);
  useGitHub.subscribe((state, previous) => {
    if (state.review !== previous.review) repaint();
  });
  useIntegrations.subscribe((state, previous) => {
    if (state.enabled.github !== previous.enabled.github) repaint();
  });
  repaint();
}

let installed = false;

/** Registers the providers once (the editor chunk is loaded); idle while turned off. */
export function installIntegrations() {
  if (installed) return;
  installed = true;
  installJira();
  installReview();
}
