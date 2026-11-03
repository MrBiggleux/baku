// Plugins in the editor (ADR 0010, issue #53): findings as markers (squiggles, Problems hover)
// with the rule's help in a hover; the plugins' decorations; review comment threads (a mark in
// the glyph margin, the comments in a hover, "Reply" in the context menu); and the editor
// patterns of the plugins (issue keys `ABC-123`): links and hovers asked to their plugin.
// Installed with the editor chunk (index.ts); the stores are light, the plugin host is only
// loaded when a pattern needs its plugin.
import type { CommentThread } from '@baku/plugin-api';
import { t } from '../i18n';
import { editorLevel, itemsOf, plainMessage, type Item } from '../plugins/findings/model';
import { useFindings } from '../plugins/findings/store';
import {
  activePlugins,
  useEditorContributions,
  usePluginDialogs,
  usePlugins,
} from '../plugins/store';
import { registerEditorContext } from '../plugins/editorContext';
import { useEditors } from '../store/editors';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';
import '../plugins/ui/editor.css';

type Model = monaco.editor.ITextModel;

/** Tab and location of a document's model (`baku://<tab id>/<path>`, index.ts). */
function docOf(model: Model): { tabId: string; path: string } | null {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: model.uri.path.slice(1) };
}

const rootOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? null;

const models = () => monaco.editor.getModels().filter((m) => docOf(m));

/* ── Findings ────────────────────────────────────────────────────────────── */

/** Findings of every root, by root then path (recomputed when the store changes). */
let byPath = new Map<string, Map<string, Item[]>>();

function indexFindings() {
  const next = new Map<string, Map<string, Item[]>>();
  for (const [root, findings] of Object.entries(useFindings.getState().roots)) {
    const paths = new Map<string, Item[]>();
    for (const item of itemsOf(Object.values(findings.collections), findings.dismissed)) {
      if (item.dismissed || !item.path) continue;
      const list = paths.get(item.path);
      if (list) list.push(item);
      else paths.set(item.path, [item]);
    }
    next.set(root, paths);
  }
  byPath = next;
}

const SEVERITY: Record<'error' | 'warning' | 'info', monaco.MarkerSeverity> = {
  error: monaco.MarkerSeverity.Error,
  warning: monaco.MarkerSeverity.Warning,
  info: monaco.MarkerSeverity.Info,
};

function findingsOf(model: Model): Item[] {
  const doc = docOf(model);
  const root = doc && rootOf(doc.tabId);
  return (root && doc && byPath.get(root)?.get(doc.path)) || [];
}

function renderFindings(model: Model) {
  const lines = model.getLineCount();
  monaco.editor.setModelMarkers(
    model,
    'baku-plugins',
    findingsOf(model).map((item) => {
      const at = item.finding.locations[0];
      const startLine = Math.min(Math.max(1, at.startLine), lines);
      const endLine = Math.min(Math.max(startLine, at.endLine ?? startLine), lines);
      return {
        severity: SEVERITY[editorLevel(item.severity)],
        message: plainMessage(item.finding.message),
        code: item.finding.ruleId,
        source: item.provider,
        startLineNumber: startLine,
        startColumn: at.startColumn ?? 1,
        endLineNumber: endLine,
        endColumn: at.endColumn ?? model.getLineMaxColumn(endLine),
      };
    }),
  );
}

/* ── Decorations and comment threads ─────────────────────────────────────── */

const decorationIds = new WeakMap<Model, string[]>();

function threadsOf(path: string): { pluginId: string; thread: CommentThread }[] {
  const out: { pluginId: string; thread: CommentThread }[] = [];
  for (const [pluginId, threads] of Object.entries(useEditorContributions.getState().threads))
    for (const thread of threads) if (thread.path === path) out.push({ pluginId, thread });
  return out;
}

function threadMarkdown(thread: CommentThread): string {
  const head = thread.resolved ? `*${t('plugins.editor.resolved')}*\n\n` : '';
  return (
    head +
    thread.comments
      .map(
        (c) => `**${c.author}**${c.date ? ` · ${c.date.slice(0, 10)}` : ''}\n\n${c.bodyMarkdown}`,
      )
      .join('\n\n---\n\n')
  );
}

function renderDecorations(model: Model) {
  const doc = docOf(model);
  if (!doc) return;
  const lines = model.getLineCount();
  const clamp = (line: number) => Math.min(Math.max(1, line), lines);
  const next: monaco.editor.IModelDeltaDecoration[] = [];
  for (const decorations of Object.values(useEditorContributions.getState().decorations))
    for (const d of decorations) {
      if (d.path !== doc.path) continue;
      const start = clamp(d.range.startLine);
      const end = clamp(d.range.endLine ?? start);
      const whole = d.range.startColumn === undefined;
      next.push({
        range: new monaco.Range(
          start,
          d.range.startColumn ?? 1,
          end,
          d.range.endColumn ?? model.getLineMaxColumn(end),
        ),
        options: {
          isWholeLine: whole,
          className: `plugin-decoration plugin-decoration-${d.kind}`,
          hoverMessage: d.hoverMarkdown ? { value: d.hoverMarkdown } : undefined,
        },
      });
    }
  for (const { thread } of threadsOf(doc.path)) {
    const line = clamp(thread.line);
    next.push({
      range: new monaco.Range(line, 1, clamp(thread.endLine ?? line), 1),
      options: {
        isWholeLine: true,
        glyphMarginClassName: `plugin-thread-glyph${thread.resolved ? ' resolved' : ''}`,
        glyphMarginHoverMessage: { value: threadMarkdown(thread) },
        hoverMessage: { value: threadMarkdown(thread) },
      },
    });
  }
  decorationIds.set(model, model.deltaDecorations(decorationIds.get(model) ?? [], next));
}

function renderAll() {
  for (const model of models()) {
    renderFindings(model);
    renderDecorations(model);
  }
}

useFindings.subscribe((state, previous) => {
  if (state.roots === previous.roots) return;
  indexFindings();
  for (const model of models()) renderFindings(model);
});
useEditorContributions.subscribe(() => {
  for (const model of models()) renderDecorations(model);
});
monaco.editor.onDidCreateModel((model) => {
  // After the facade has set its URI and text (same tick).
  queueMicrotask(() => {
    if (!docOf(model)) return;
    renderFindings(model);
    renderDecorations(model);
  });
});
indexFindings();
renderAll();

// The rule's help next to a finding's marker message.
monaco.languages.registerHoverProvider('*', {
  provideHover(model, position) {
    const items = findingsOf(model).filter((item) => {
      const at = item.finding.locations[0];
      const end = at.endLine ?? at.startLine;
      return position.lineNumber >= at.startLine && position.lineNumber <= end;
    });
    const help = items.filter((i) => i.rule?.helpMarkdown || i.rule?.shortDescription).slice(0, 2);
    if (!help.length) return null;
    return {
      contents: help.map((i) => ({
        value: `**${i.rule?.shortDescription ?? i.finding.ruleId}** · ${i.provider}\n\n${(i.rule?.helpMarkdown ?? '').slice(0, 800)}`,
      })),
    };
  },
});

// Reply to the thread of the cursor's line.
monaco.editor.addEditorAction({
  id: 'baku.plugins.replyThread',
  label: t('plugins.editor.reply'),
  contextMenuGroupId: '9_plugins',
  run: (editor) => {
    const model = editor.getModel();
    const doc = model && docOf(model);
    const line = editor.getPosition()?.lineNumber;
    if (!doc || !line) return;
    const found = threadsOf(doc.path).find(
      ({ thread }) =>
        thread.canReply && line >= thread.line && line <= (thread.endLine ?? thread.line),
    );
    if (found)
      usePluginDialogs.setState({ reply: { pluginId: found.pluginId, thread: found.thread } });
  },
});

// Resolve (or reopen) the thread of the cursor's line (API 1.1, `canResolve`).
monaco.editor.addEditorAction({
  id: 'baku.plugins.resolveThread',
  label: t('plugins.editor.resolve'),
  contextMenuGroupId: '9_plugins',
  run: async (editor) => {
    const model = editor.getModel();
    const doc = model && docOf(model);
    const line = editor.getPosition()?.lineNumber;
    if (!doc || !line) return;
    const found = threadsOf(doc.path).find(
      ({ thread }) =>
        thread.canResolve && line >= thread.line && line <= (thread.endLine ?? thread.line),
    );
    if (!found) return;
    const manager = await import('../plugins/manager');
    await manager
      .pluginRequest(found.pluginId, 'onCommand:resolve', (r) =>
        r.request(
          'comments.resolve',
          { thread: found.thread.id, resolved: !found.thread.resolved },
          { timeoutMs: 0 },
        ),
      )
      .catch((e) => notify.error(t('plugins.editor.resolveFailed'), e));
  },
});

/* ── Editor patterns (issue keys…) ───────────────────────────────────────── */

interface Pattern {
  pluginId: string;
  id: string;
  regex: RegExp;
  languages: string[] | null;
  hover: boolean;
  link: boolean;
  verify: boolean;
}

let patterns: Pattern[] = [];
let signature = '';

function syncPatterns() {
  const next: Pattern[] = [];
  for (const info of activePlugins()) {
    if (!info.approved?.decorations) continue;
    for (const p of info.manifest.contributes?.editorPatterns ?? []) {
      try {
        next.push({
          pluginId: info.manifest.id,
          id: p.id,
          regex: new RegExp(p.regex, 'gu'),
          languages: p.languages?.length && !p.languages.includes('*') ? p.languages : null,
          hover: !!p.hover,
          link: !!p.link,
          verify: !!p.verify,
        });
      } catch {
        // An invalid expression is ignored (the manifest's author sees no links).
      }
    }
  }
  const sig = next.map((p) => `${p.pluginId}/${p.id}/${p.regex.source}`).join('|');
  if (sig === signature) return;
  signature = sig;
  patterns = next;
}
usePlugins.subscribe((state, previous) => {
  if (state.list !== previous.list) syncPatterns();
});
syncPatterns();

const applies = (pattern: Pattern, model: Model) =>
  !pattern.languages || pattern.languages.includes(model.getLanguageId());

/** Matches of a line (the regular expressions are global: `lastIndex` reset each time). */
function matchesOf(pattern: Pattern, text: string) {
  pattern.regex.lastIndex = 0;
  return [...text.matchAll(pattern.regex)].slice(0, 50);
}

const ask = async <T>(
  pluginId: string,
  request: (r: import('../plugins/runtime').PluginRuntime) => Promise<T>,
) => {
  const manager = await import('../plugins/manager');
  return manager.pluginRequest(pluginId, 'editorPattern', request);
};

interface PatternLink extends monaco.languages.ILink {
  pluginId: string;
  pattern: string;
  match: string;
}

/** Distinct matches asked to a plugin per document at most (`verify`). */
const MAX_VERIFIED = 200;

monaco.languages.registerLinkProvider('*', {
  async provideLinks(model, token) {
    const links: PatternLink[] = [];
    const usable = patterns.filter((p) => p.link && applies(p, model));
    if (!usable.length || !docOf(model)) return { links };
    const lines = Math.min(model.getLineCount(), 5000);
    for (let line = 1; line <= lines; line++) {
      const text = model.getLineContent(line);
      for (const pattern of usable)
        for (const m of matchesOf(pattern, text))
          links.push({
            range: new monaco.Range(line, m.index + 1, line, m.index + 1 + m[0].length),
            tooltip: t('plugins.editor.open', { match: m[0] }),
            pluginId: pattern.pluginId,
            pattern: pattern.id,
            match: m[0],
          });
    }
    // Patterns with `verify`: one request per pattern for the distinct matches; only those
    // the plugin confirms stay links (the issue keys that exist).
    for (const pattern of usable.filter((p) => p.verify)) {
      const own = (l: PatternLink) => l.pluginId === pattern.pluginId && l.pattern === pattern.id;
      const matches = [...new Set(links.filter(own).map((l) => l.match))].slice(0, MAX_VERIFIED);
      if (!matches.length) continue;
      const controller = new AbortController();
      token.onCancellationRequested(() => controller.abort());
      const real = await ask(pattern.pluginId, (r) =>
        r.request(
          'editor.verify',
          { pattern: pattern.id, matches },
          { timeoutMs: 10_000, signal: controller.signal },
        ),
      ).catch(() => []);
      const kept = new Set(Array.isArray(real) ? real : []);
      for (let i = links.length - 1; i >= 0; i--)
        if (own(links[i]) && !kept.has(links[i].match)) links.splice(i, 1);
    }
    return { links };
  },
  async resolveLink(link) {
    const { pluginId, pattern, match } = link as PatternLink;
    const target = await ask(pluginId, (r) =>
      r.request('editor.link', { pattern, match }, { timeoutMs: 5000 }),
    ).catch(() => null);
    if (target?.url && /^https?:\/\//.test(target.url)) return { ...link, url: target.url };
    if (target?.command)
      void import('../plugins/manager').then((m) =>
        m.runPluginCommand(pluginId, target.command!, target.args),
      );
    return { ...link, url: undefined };
  },
});

monaco.languages.registerHoverProvider('*', {
  async provideHover(model, position, token) {
    const doc = docOf(model);
    if (!doc) return null;
    const text = model.getLineContent(position.lineNumber);
    for (const pattern of patterns) {
      if (!pattern.hover || !applies(pattern, model)) continue;
      for (const m of matchesOf(pattern, text)) {
        const start = m.index + 1;
        const end = start + m[0].length;
        if (position.column < start || position.column > end) continue;
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        const markdown = await ask(pattern.pluginId, (r) =>
          r.request(
            'editor.hover',
            { pattern: pattern.id, match: m[0], path: doc.path, line: position.lineNumber },
            { timeoutMs: 3000, signal: controller.signal },
          ),
        ).catch(() => null);
        if (!markdown) return null;
        return {
          range: new monaco.Range(position.lineNumber, start, position.lineNumber, end),
          contents: [{ value: markdown }],
        };
      }
    }
    return null;
  },
});

/* ── The editor's context of plugin commands (issue #74) ──────────────────── */

registerEditorContext(() => {
  const { activeId } = useWorkspace.getState();
  const path = useEditors.getState().of(activeId).active;
  if (!path) return null;
  const uri = monaco.Uri.from({ scheme: 'baku', authority: activeId, path: `/${path}` }).toString();
  const editor = monaco.editor.getEditors().find((e) => e.getModel()?.uri.toString() === uri);
  const model = editor?.getModel();
  const selection = editor?.getSelection();
  if (!model || !selection) return { path, line: 1, lineText: '', selection: '' };
  const line = selection.positionLineNumber;
  return {
    path,
    line,
    lineText: model.getLineContent(line),
    selection: selection.isEmpty() ? '' : model.getValueInRange(selection),
  };
});
