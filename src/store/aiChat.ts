// The AI chat of each main tab (issue #58, docs/AI.md): the conversation shown and continued,
// the composer's context chips, the turns (stream, tool calls, confirmations), the proposed edits
// (applied per file or per hunk, undone), and the history kept per workspace on this machine.
// The pure parts are lib/ai/ (chat, context, tools, edits, prompts); the AI layer is the kit's
// (`@bestiaire/ai` here, `bestiaire-ai` in the engine).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  createRedactor,
  inputBudget,
  promptLanguage,
  type AiRequest,
  type Reply,
  type ToolCall,
  type ToolResult,
} from '@bestiaire/ai';
import { t } from '../i18n';
import { loadEditorMessages } from '../editor/nls';
import { backend } from '../lib/backend';
import {
  addItem,
  addToolResults,
  addUserTurn,
  finishReply,
  newConversation,
  newId,
  replaceItem,
  saveConversation,
  sendable,
  startStreaming,
  streamEvent,
  updateTool,
  type ChatAction,
  type ChatItem,
  type Conversation,
  type Streaming,
} from '../lib/ai/chat';
import {
  buildContext,
  linesOf,
  symbolLines,
  withContext,
  type ContextChip,
  type ContextPiece,
  type SymbolLike,
} from '../lib/ai/context';
import { hunkEdits, resultOf, type ProposedFile } from '../lib/ai/edits';
import { autoChips, composeChips, type EditorFocus } from '../lib/ai/context';
import {
  editorPort,
  loadedEditorPort,
  setEditorPortLoader,
  type AiEditorPort,
} from '../lib/ai/editorPort';
import { withIssueKey } from '../lib/ai/commitKey';
import {
  actionPrompt,
  commitPrompt,
  outputPrompt,
  profilePrompt,
  systemPrompt,
} from '../lib/ai/prompts';
import { outputDigest } from '../lib/ai/outputDigest';
import { stackPrompt, type ResolvedFrame } from '../lib/stackTrace';
import { MAX_DOCUMENT, type SpecReview } from '../lib/ai/specReview';
import { runTool, TOOLS, type Place, type ToolDiagnostic, type ToolEnv } from '../lib/ai/tools';
import { onDisk, onDiskAll, workspaceRoots } from '../lib/locations';
import type { ProcessEvent, Workspace } from '../lib/types';
import { aiTarget, currentMissing, ensureAiStatus, openAiSettings } from './ai';
import { aiExcludedIn, useAiSettings } from './aiSettings';
import { redactSecretValues } from '../lib/ai/exclusions';
import { useBuild } from './build';
import { useCursorStatus, useEditors } from './editors';
import { useLayout } from './layout';
import { useOutput } from './output';
import { useSettings } from './settings';
import { useTests } from './tests';
import { notify } from './toasts';
import { useWorkspace } from './workspace';
import type { AiContextSource } from '../plugins/aiContext';
import { runSpecReview, type ScopeChoice } from './specReviewRun';

// The editor's port (src/editor/ai.ts): Monaco's texts in the UI language first, as the editor
// area loads them. Never at start-up: this store is only loaded with the panel.
setEditorPortLoader(async () => {
  await loadEditorMessages(useSettings.getState().language);
  await import('../components/editor/EditorArea');
});

/** Rounds of tool calls in one turn, at most (a model looping is stopped). */
const MAX_ROUNDS = 12;
/** Tokens of a reply, at most. */
const MAX_TOKENS = 8192;
/** Share of the provider's input budget given to the context chips. */
const CONTEXT_SHARE = 0.6;

/** The chat of one main tab. */
export interface TabChat {
  conversation: Conversation;
  /** The turn being streamed. */
  streaming: Streaming | null;
  /** A turn runs (stream, tools, confirmations). */
  busy: boolean;
  /** Chips added by the user (`@`, the + menu). */
  manual: ContextChip[];
  /** Offered chips the user removed (ids), until the next message. */
  dismissed: string[];
}

interface AiChatState {
  tabs: Record<string, TabChat>;
  /** Creates the chat of a tab (its workspace's last conversation, if it can go on). */
  ensure(tabId: string): void;
  /** Deletes the history of the tab's workspace and starts a new conversation. */
  clearHistory(tabId: string): void;
  /** Sends a message (or a quick action) with the composer's chips. */
  send(
    tabId: string,
    text: string,
    chips: ContextChip[],
    action?: ChatAction,
    /** What the action is about: the Output channel's key (`output`), the trace (`stack`). */
    channel?: string,
  ): Promise<void>;
  /** Stops the turn (the text received is kept, pending confirmations are declined). */
  stop(tabId: string): void;
  /** Starts a new conversation (the current one stays in the history). */
  newChat(tabId: string): void;
  /** Reopens a conversation of the workspace's history. */
  open(tabId: string, id: string): void;
  addChip(tabId: string, chip: ContextChip): void;
  removeChip(tabId: string, id: string): void;
  /**
   * Reviews the coverage of the spec documents among `chips` (issue #64) by the code of the
   * scope: a review card in the conversation, its view, cancellable by `stop`.
   */
  reviewSpec(tabId: string, chips: ContextChip[], scope: ScopeChoice): Promise<void>;
  /** Answers a tool's confirmation (build, tests). */
  confirm(callId: string, ok: boolean): void;
  /** Ticks or unticks the hunks of a proposed file. */
  setAccepted(tabId: string, itemId: string, path: string, accepted: number[]): void;
  /** Applies the accepted hunks of files of a proposal (all when `paths` is absent). */
  apply(tabId: string, itemId: string, paths?: string[]): Promise<void>;
  /** Takes back the applied files of a proposal (all when `paths` is absent). */
  undo(tabId: string, itemId: string, paths?: string[]): Promise<void>;
}

/** History per workspace path, on this machine (`baku.ai.history`). */
interface HistoryState {
  byWorkspace: Record<string, Conversation[]>;
  /** Deletes a conversation of a workspace. */
  remove(workspace: string, id: string): void;
  /** Deletes the whole history of a workspace. */
  clear(workspace: string): void;
}

export const useAiHistory = create<HistoryState>()(
  persist(
    (set) => ({
      byWorkspace: {},
      remove: (workspace, id) =>
        set((s) => ({
          byWorkspace: {
            ...s.byWorkspace,
            [workspace]: (s.byWorkspace[workspace] ?? []).filter((c) => c.id !== id),
          },
        })),
      clear: (workspace) =>
        set((s) => {
          const byWorkspace = { ...s.byWorkspace };
          delete byWorkspace[workspace];
          return { byWorkspace };
        }),
    }),
    // React tip: `partialize` keeps the functions out of what is saved.
    { name: 'baku.ai.history', version: 1, partialize: (s) => ({ byWorkspace: s.byWorkspace }) },
  ),
);

const workspaceOf = (tabId: string): Workspace | null =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** Pending confirmations of tools, by call id. */
const confirmations = new Map<string, (ok: boolean) => void>();
/** Tabs whose turn the user stopped. */
const stopped = new Set<string>();
/** The request of a running spec review, by tab (cancelled by `stop`). */
const reviewOps = new Map<string, string>();

/**
 * A request to the model failed (shown in the conversation): kept in the notification centre
 * too (issue #68), a cancellation excepted.
 */
function aiFailed(error: unknown) {
  if ((error as { code?: string } | null)?.code === 'cancelled') return;
  notify.event('error', t('ui.notifications.events.aiFailed'), {
    error,
    action: { label: t('ui.notifications.actions.ai'), panel: 'ai' },
  });
}

export const useAiChat = create<AiChatState>()((set, get) => {
  const chatOf = (tabId: string): TabChat => {
    const existing = get().tabs[tabId];
    if (existing) return existing;
    const workspace = workspaceOf(tabId);
    const recent = useAiHistory.getState().byWorkspace[workspace?.path ?? ''] ?? [];
    return {
      // The most recent conversation is reopened, if it can be continued.
      conversation:
        recent[0] && recent[0].messages.length ? recent[0] : newConversation(workspace?.path ?? ''),
      streaming: null,
      busy: false,
      manual: [],
      dismissed: [],
    };
  };
  const update = (tabId: string, change: (chat: TabChat) => Partial<TabChat>) =>
    set((s) => {
      const chat = s.tabs[tabId] ?? chatOf(tabId);
      return { tabs: { ...s.tabs, [tabId]: { ...chat, ...change(chat) } } };
    });
  const conversation = (tabId: string) => chatOf(tabId).conversation;
  const setConversation = (tabId: string, change: (c: Conversation) => Conversation) =>
    update(tabId, (chat) => ({ conversation: change(chat.conversation) }));
  const save = (tabId: string) => {
    const current = conversation(tabId);
    if (!current.workspace) return;
    useAiHistory.setState((s) => ({
      byWorkspace: {
        ...s.byWorkspace,
        [current.workspace]: saveConversation(s.byWorkspace[current.workspace] ?? [], current),
      },
    }));
  };

  /** One turn: the stream, then the tools the model asked for, until it answers. */
  async function runTurns(tabId: string, workspace: Workspace) {
    const target = aiTarget();
    const tools = target.provider !== 'copilot';
    const settings = useAiSettings.getState();
    const env = toolEnv(tabId, workspace, settings.redact);
    const system = systemPrompt({
      workspace: workspace.name,
      language: promptLanguage(useSettings.getState().language),
      tools,
      os: osName(),
    });
    for (let round = 0; round < MAX_ROUNDS && !stopped.has(tabId); round++) {
      const opId = newId('op');
      let streaming = startStreaming(opId);
      update(tabId, () => ({ streaming }));
      const request: AiRequest = {
        system,
        messages: sendable(conversation(tabId).messages),
        tools: tools ? [...TOOLS] : [],
        maxTokens: MAX_TOKENS,
      };
      let reply: Reply;
      try {
        reply = await backend.ai.stream(opId, target, request, (chunk) => {
          if (chunk.opId !== opId) return;
          const next = streamEvent(conversation(tabId), streaming, chunk.event);
          streaming = next.streaming;
          update(tabId, () => ({ conversation: next.conversation, streaming }));
        });
      } catch (error) {
        const failed = finishReply(conversation(tabId), streaming, {
          ...streaming.reply,
          toolCalls: [],
          cancelled: true,
        });
        update(tabId, () => ({
          conversation: addItem(failed, { kind: 'error', id: newId('e'), error }),
          streaming: null,
        }));
        aiFailed(error);
        return;
      }
      const finished = finishReply(conversation(tabId), streaming, reply);
      update(tabId, () => ({ conversation: finished, streaming: null }));
      if (reply.cancelled || !reply.toolCalls.length) return;
      const results: ToolResult[] = [];
      for (const call of reply.toolCalls) {
        if (stopped.has(tabId)) {
          results.push({
            id: call.id,
            name: call.name,
            content: 'Stopped by the user.',
            isError: true,
          });
          setConversation(tabId, (c) => updateTool(c, call.id, { status: 'declined' }));
          continue;
        }
        setConversation(tabId, (c) => updateTool(c, call.id, { status: 'running' }));
        const outcome = await runTool(call, env);
        const status =
          outcome.summary.kind === 'declined'
            ? 'declined'
            : outcome.result.isError
              ? 'failed'
              : 'done';
        setConversation(tabId, (c) => {
          let next = updateTool(c, call.id, { status, summary: outcome.summary });
          if (outcome.proposal)
            next = addItem(next, {
              kind: 'proposal',
              id: newId('p'),
              explanation: outcome.proposal.explanation,
              files: outcome.proposal.files,
            });
          return next;
        });
        results.push(outcome.result);
      }
      setConversation(tabId, (c) => addToolResults(c, results));
    }
  }

  /** What the tools reach (lib/ai/tools.ts `ToolEnv`) for a tab. */
  function toolEnv(tabId: string, workspace: Workspace, redactOn: boolean): ToolEnv {
    const redact = redactOn ? createRedactor([]) : (text: string) => text;
    const read = async (path: string) => {
      const open = (await portIfEditing(tabId))?.documentText(tabId, path);
      return open ?? (await backend.readFile(...onDisk(workspace.root, path))).text;
    };
    return {
      readFile: read,
      async exists(path) {
        try {
          await read(path);
          return true;
        } catch (error) {
          if ((error as { code?: string })?.code === 'not-found') return false;
          throw error;
        }
      },
      async findFiles(query, limit) {
        const roots = workspaceRoots(workspace);
        let found = await backend.findFiles(
          roots.map((r) => r.root),
          query,
          limit,
        );
        // A root still being indexed: once more a little later.
        if (found.indexing && !found.matches.length) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          found = await backend.findFiles(
            roots.map((r) => r.root),
            query,
            limit,
          );
        }
        return found.matches.map(
          (m) => (roots.find((r) => r.root === m.root)?.prefix ?? '') + m.path,
        );
      },
      search: (query, options) => searchText(workspace, query, options),
      async locate(kind, place) {
        const port = await editorPort();
        if (!port) return null;
        const lsp = port.lsp(tabId, workspace.root);
        if (!(await lsp.serverOf(place.path))) return null;
        const method =
          kind === 'definition' ? 'textDocument/definition' : 'textDocument/references';
        const answer = await lsp.file<unknown>(place.path, method, {
          position: { line: place.line - 1, character: place.column - 1 },
          ...(kind === 'references' ? { context: { includeDeclaration: false } } : {}),
        });
        return placesOf(answer, read);
      },
      async diagnostics(path) {
        const build = useBuild.getState().tabs[tabId]?.diagnostics ?? [];
        const list: ToolDiagnostic[] = build
          .filter((d) => !path || d.file === path)
          .map((d) => ({
            severity: d.severity,
            code: d.code,
            message: d.message,
            path: d.file ?? d.printedFile,
            line: d.line,
          }));
        const port = await portIfEditing(tabId);
        for (const m of port?.markers(tabId, path ?? undefined) ?? [])
          list.push({
            severity: m.severity,
            code: m.code,
            message: m.message,
            path: m.path,
            line: m.line,
          });
        return list;
      },
      confirm: (call) => askTool(tabId, call),
      build: () => buildSummary(tabId),
      tests: (path) => testsSummary(tabId, path),
      redact,
      // AI exclusions (issue #72), read when the tools run.
      excluded: (path) => aiExcludedIn(tabId)(path),
    };
  }

  return {
    tabs: {},
    ensure(tabId) {
      if (!get().tabs[tabId]) update(tabId, () => ({}));
    },
    clearHistory(tabId) {
      if (get().tabs[tabId]?.busy) return;
      const workspace = workspaceOf(tabId)?.path ?? '';
      useAiHistory.getState().clear(workspace);
      update(tabId, () => ({
        conversation: newConversation(workspace),
        manual: [],
        dismissed: [],
      }));
    },
    async send(tabId, text, chips, action, channelKey) {
      const workspace = workspaceOf(tabId);
      if (!workspace || get().tabs[tabId]?.busy) return;
      const settings = useAiSettings.getState();
      if (!settings.enabled) return openAiSettings();
      await ensureAiStatus();
      if (currentMissing()) return openAiSettings();
      stopped.delete(tabId);
      update(tabId, () => ({ busy: true }));
      try {
        const redact = settings.redact ? createRedactor([]) : (s: string) => s;
        const budget = Math.floor(inputBudget(settings.provider) * CONTEXT_SHARE);
        let sent: string;
        let shownAs = '';
        if (action === 'stack') {
          const { trace, frames } = JSON.parse(channelKey ?? '{}') as {
            trace: string;
            frames: ResolvedFrame[];
          };
          sent = [stackPrompt(redact(trace), frames, osName()), text].filter(Boolean).join('\n\n');
          shownAs = t('ai.stack.shown', { error: trace.trim().split('\n')[0].slice(0, 120) });
        } else if (action === 'profile') {
          const { kind, summary, process } = JSON.parse(channelKey ?? '{}') as {
            kind: 'cpu' | 'memory' | 'request';
            summary: string;
            process: string;
          };
          sent = [profilePrompt(kind, redact(summary)), text].filter(Boolean).join('\n\n');
          shownAs = t(
            kind === 'cpu'
              ? 'ai.profile.shownCpu'
              : kind === 'memory'
                ? 'ai.profile.shownMemory'
                : 'ai.profile.shownRequest',
            { process },
          );
        } else if (action === 'output') {
          const output = useOutput.getState().tabs[tabId];
          const channel = output?.channels.find((c) => c.key === (channelKey ?? output.active));
          if (!channel?.lines.length) throw { code: 'not-found', subject: t('output.channel') };
          const digest = outputDigest(
            {
              label: channel.label,
              channel: channel.kind,
              status: channel.status,
              exitCode: channel.exit?.code,
              durationMs: channel.exit?.durationMs,
              cwd: channel.cwd,
              lines: channel.lines,
            },
            budget,
          );
          sent = [outputPrompt(digest, osName()), text].filter(Boolean).join('\n\n');
          shownAs = t(digest.failed ? 'ai.output.shownFailed' : 'ai.output.shown', {
            channel: channel.label,
          });
        } else if (action === 'commit') {
          const diff = await gitDiff(tabId, workspace.root);
          sent = commitPrompt(redact(diff), budget);
        } else {
          const pieces = await gatherContext(tabId, workspace, chips);
          const context = buildContext(pieces, budget, redact);
          const prompt = action ? actionPrompt(action, { diagnostic: diagnosticOf(pieces) }) : '';
          sent = withContext(context.text, [prompt, text].filter(Boolean).join('\n\n'));
        }
        const shown = text || shownAs || t(`ai.actions.${action ?? 'explain'}.label`);
        const sentChips =
          action === 'commit' || action === 'output' || action === 'stack' || action === 'profile'
            ? []
            : chips.map(sentChip);
        setConversation(tabId, (c) => addUserTurn(c, shown, sent, sentChips, action));
        update(tabId, () => ({ manual: [], dismissed: [] }));
        await runTurns(tabId, workspace);
        // The commit message is handed to Gitsune (copied, ADR 0005), with the Jira key of the
        // branch (issue #74).
        if (action === 'commit') {
          const last = [...conversation(tabId).items].reverse().find((i) => i.kind === 'assistant');
          if (last?.kind === 'assistant' && last.text.trim()) {
            const branch = await runGit(tabId, workspace.root, [
              'rev-parse',
              '--abbrev-ref',
              'HEAD',
            ])
              .then((r) => (r.code === 0 ? r.output.trim() : null))
              .catch(() => null);
            const text = withIssueKey(last.text.trim(), branch);
            setConversation(tabId, (c) =>
              addItem(
                { ...c, items: c.items.filter((i) => i.id !== last.id) },
                { kind: 'commit', id: newId('c'), text },
              ),
            );
          }
        }
      } catch (error) {
        setConversation(tabId, (c) => addItem(c, { kind: 'error', id: newId('e'), error }));
        aiFailed(error);
      } finally {
        update(tabId, () => ({ busy: false, streaming: null }));
        save(tabId);
      }
    },
    stop(tabId) {
      stopped.add(tabId);
      const streaming = get().tabs[tabId]?.streaming;
      if (streaming) void backend.ai.cancel(streaming.opId);
      const review = reviewOps.get(tabId);
      if (review) void backend.ai.cancel(review);
      for (const item of conversation(tabId).items)
        if (item.kind === 'tool' && item.status === 'confirm') get().confirm(item.id, false);
    },
    newChat(tabId) {
      if (get().tabs[tabId]?.busy) return;
      save(tabId);
      update(tabId, () => ({
        conversation: newConversation(workspaceOf(tabId)?.path ?? ''),
        manual: [],
        dismissed: [],
      }));
    },
    open(tabId, id) {
      if (get().tabs[tabId]?.busy) return;
      save(tabId);
      const found = (
        useAiHistory.getState().byWorkspace[workspaceOf(tabId)?.path ?? ''] ?? []
      ).find((c) => c.id === id);
      if (found) update(tabId, () => ({ conversation: found }));
    },
    addChip: (tabId, chip) =>
      update(tabId, (chat) => ({
        manual: [...chat.manual.filter((c) => c.id !== chip.id), chip],
        dismissed: chat.dismissed.filter((id) => id !== chip.id),
      })),
    removeChip: (tabId, id) =>
      update(tabId, (chat) => ({
        manual: chat.manual.filter((c) => c.id !== id),
        dismissed: chat.dismissed.includes(id) ? chat.dismissed : [...chat.dismissed, id],
      })),
    async reviewSpec(tabId, chips, choice) {
      const workspace = workspaceOf(tabId);
      const docs = chips.flatMap((c) => (c.doc ? [c.doc] : []));
      if (!workspace || !docs.length || get().tabs[tabId]?.busy) return;
      const settings = useAiSettings.getState();
      if (!settings.enabled) return openAiSettings();
      await ensureAiStatus();
      if (currentMissing()) return openAiSettings();
      stopped.delete(tabId);
      update(tabId, () => ({ busy: true }));
      const target = aiTarget();
      const id = newId('r');
      const initial: SpecReview = {
        id,
        createdAt: Date.now(),
        documents: docs.map((d) => ({
          title: d.title,
          source: d.source,
          ...(d.url ? { url: d.url } : {}),
          markdown: d.markdown.slice(0, MAX_DOCUMENT),
          ...(d.canComment
            ? { comment: { pluginId: d.pluginId, provider: d.provider, item: d.item } }
            : {}),
        })),
        scope:
          choice.kind === 'diff' ? { kind: 'diff', base: choice.base ?? '', files: [] } : choice,
        requirements: [],
        verdicts: {},
        status: 'running',
      };
      setConversation(tabId, (c) =>
        addItem(
          addItem(c, {
            kind: 'user',
            id: newId('u'),
            text: t('ai.review.request'),
            chips: chips.filter((chip) => chip.doc).map(sentChip),
          }),
          { kind: 'review', id, review: initial, progress: { phase: 'scope', done: 0, total: 0 } },
        ),
      );
      if (!conversation(tabId).title)
        setConversation(tabId, (c) => ({ ...c, title: t('ai.review.request') }));
      update(tabId, (chat) => ({
        manual: chat.manual.filter((c) => c.kind !== 'document'),
        dismissed: [],
      }));
      const env = toolEnv(tabId, workspace, settings.redact);
      if (choice.kind === 'folder') {
        // A folder scope: searches stay in it unless the model names other files.
        const search = env.search;
        const prefix = choice.path.replace(/\/+$/, '');
        env.search = (query, options) =>
          search(query, {
            ...options,
            include: options.include.length ? options.include : [`${prefix}/**`],
          });
      }
      try {
        await runSpecReview(initial, choice, {
          workspace: workspace.name,
          tools: target.provider !== 'copilot',
          language: promptLanguage(useSettings.getState().language),
          inputBudget: inputBudget(settings.provider),
          env,
          async stream(request) {
            const opId = newId('op');
            reviewOps.set(tabId, opId);
            try {
              return await backend.ai.stream(opId, target, request, () => {});
            } finally {
              reviewOps.delete(tabId);
            }
          },
          stopped: () => stopped.has(tabId),
          update: (review, progress) =>
            setConversation(tabId, (c) => replaceItem(c, { kind: 'review', id, review, progress })),
          git: (args) => runGit(tabId, workspace.root, args),
        });
      } catch {
        // Shown by the review card (its error).
      } finally {
        update(tabId, () => ({ busy: false }));
        save(tabId);
      }
    },
    confirm(callId, ok) {
      const resolve = confirmations.get(callId);
      confirmations.delete(callId);
      resolve?.(ok);
    },
    setAccepted(tabId, itemId, path, accepted) {
      const item = conversation(tabId).items.find((i) => i.id === itemId);
      if (item?.kind !== 'proposal') return;
      setConversation(tabId, (c) =>
        replaceItem(c, {
          ...item,
          files: item.files.map((f) => (f.path === path && !f.applied ? { ...f, accepted } : f)),
        }),
      );
      save(tabId);
    },
    async apply(tabId, itemId, paths) {
      const workspace = workspaceOf(tabId);
      const item = conversation(tabId).items.find((i) => i.id === itemId);
      if (!workspace || item?.kind !== 'proposal') return;
      const files = item.files.filter(
        (f) => !f.applied && f.accepted.length && (!paths || paths.includes(f.path)),
      );
      if (!files.length) return;
      const applied = await applyFiles(tabId, workspace, files, item.explanation);
      if (!applied.length) return;
      setConversation(tabId, (c) => {
        const current = c.items.find((i) => i.id === itemId);
        if (current?.kind !== 'proposal') return c;
        return replaceItem(c, {
          ...current,
          files: current.files.map((f) => applied.find((a) => a.path === f.path) ?? f),
        });
      });
      save(tabId);
    },
    async undo(tabId, itemId, paths) {
      const workspace = workspaceOf(tabId);
      const item = conversation(tabId).items.find((i) => i.id === itemId);
      if (!workspace || item?.kind !== 'proposal') return;
      const undone: string[] = [];
      for (const file of item.files) {
        if (!file.applied || file.undone || (paths && !paths.includes(file.path))) continue;
        if (await restore(tabId, workspace, file)) undone.push(file.path);
      }
      setConversation(tabId, (c) => {
        const current = c.items.find((i) => i.id === itemId);
        if (current?.kind !== 'proposal') return c;
        return replaceItem(c, {
          ...current,
          files: current.files.map((f) => (undone.includes(f.path) ? { ...f, undone: true } : f)),
        });
      });
      save(tabId);
    },
  };
});

/** The chat of a tab (React tip: a narrow selector; `undefined` until it is first used). */
export const useTabChat = (tabId: string) => useAiChat((s) => s.tabs[tabId]);

/* ── Helpers of the turns ──────────────────────────────────────────────── */

/** The editor's port when documents are open in the tab (never loads Monaco for nothing). */
async function portIfEditing(tabId: string): Promise<AiEditorPort | null> {
  return useEditors.getState().of(tabId).docs.length ? editorPort() : null;
}

function osName() {
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform;
  return /Win/.test(platform) ? 'Windows' : /Mac/.test(platform) ? 'macOS' : 'Linux';
}

/** Text of the chips, gathered when the message is sent. */
async function gatherContext(
  tabId: string,
  workspace: Workspace,
  chips: readonly ContextChip[],
): Promise<ContextPiece[]> {
  const port = await portIfEditing(tabId);
  // AI exclusions (issue #72): an excluded file is never read; appsettings secrets masked.
  const excluded = aiExcludedIn(tabId);
  const read = async (path: string) => {
    if (excluded(path)) return '';
    const text =
      port?.documentText(tabId, path) ??
      (await backend.readFile(...onDisk(workspace.root, path))).text;
    return redactSecretValues(path, text);
  };
  const pieces: ContextPiece[] = [];
  for (const chip of chips) {
    if (chip.path && excluded(chip.path)) continue;
    try {
      switch (chip.kind) {
        case 'file':
          pieces.push({ chip, text: await read(chip.path ?? '') });
          break;
        case 'selection': {
          const selection = port?.selection(tabId);
          if (selection && selection.path === chip.path)
            pieces.push({
              chip: { ...chip, lines: selection.lines },
              text: redactSecretValues(selection.path, selection.text),
            });
          else if (chip.lines)
            pieces.push({ chip, text: linesOf(await read(chip.path ?? ''), chip.lines) });
          break;
        }
        case 'editors': {
          const docs = useEditors
            .getState()
            .of(tabId)
            .docs.map((d) => d.path)
            .filter((path) => !excluded(path));
          const texts = await Promise.all(
            docs.map(async (path) => `--- ${path}\n${await read(path).catch(() => '')}`),
          );
          pieces.push({ chip, text: texts.join('\n') });
          break;
        }
        case 'diagnostics': {
          const build = (useBuild.getState().tabs[tabId]?.diagnostics ?? []).filter(
            (d) => !chip.path || d.file === chip.path,
          );
          const lines = build.map(
            (d) =>
              `${d.severity} ${d.code} ${d.file ?? d.printedFile ?? '?'}:${d.line}:${d.column}: ${d.message}`,
          );
          for (const m of port?.markers(tabId, chip.path) ?? [])
            lines.push(`${m.severity} ${m.code} ${m.path}:${m.line}:${m.column}: ${m.message}`);
          pieces.push({ chip, text: lines.join('\n') });
          break;
        }
        case 'symbols': {
          const lsp = (await editorPort())?.lsp(tabId, workspace.root);
          const symbols = await lsp?.file<SymbolLike[]>(
            chip.path ?? '',
            'textDocument/documentSymbol',
            {},
          );
          pieces.push({ chip, text: symbolLines(symbols ?? []).join('\n') });
          break;
        }
        case 'document':
          pieces.push({ chip, text: chip.doc?.markdown ?? '' });
          break;
      }
    } catch {
      // A chip that cannot be read is left out (a deleted file…).
    }
  }
  return pieces;
}

/** The first diagnostic of the context, for "Fix". */
const diagnosticOf = (pieces: readonly ContextPiece[]) =>
  pieces.find((p) => p.chip.kind === 'diagnostics')?.text.split('\n')[0];

/** `Location[]` / `LocationLink[]` of a server's answer as places, with their line's text. */
async function placesOf(
  answer: unknown,
  read: (path: string) => Promise<string>,
): Promise<Place[]> {
  const list = (Array.isArray(answer) ? answer : answer ? [answer] : []) as {
    path?: string;
    range?: { start: { line: number; character: number } };
    targetPath?: string;
    targetSelectionRange?: { start: { line: number; character: number } };
  }[];
  const texts = new Map<string, string[] | null>();
  const places: Place[] = [];
  for (const item of list.slice(0, 50)) {
    const path = item.targetPath ?? item.path;
    const start = (item.targetSelectionRange ?? item.range)?.start;
    if (!path || !start) continue;
    if (!texts.has(path))
      texts.set(
        path,
        await read(path).then(
          (t) => t.split(/\r\n|\n|\r/),
          () => null,
        ),
      );
    places.push({
      path,
      line: start.line + 1,
      column: start.character + 1,
      text: texts.get(path)?.[start.line]?.trim(),
    });
  }
  return places;
}

/** Find in files over the roots of the workspace, until `limit` matches. */
function searchText(
  workspace: Workspace,
  query: string,
  options: { regex: boolean; include: string[]; limit: number },
): Promise<{ path: string; line: number; text: string }[]> {
  return new Promise((resolve, reject) => {
    const matches: { path: string; line: number; text: string }[] = [];
    let cancel: (() => void) | null = null;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      cancel?.();
      resolve(matches.slice(0, options.limit));
    };
    backend
      .startSearch(
        workspace.root,
        {
          query,
          regex: options.regex,
          caseSensitive: false,
          wholeWord: false,
          include: options.include,
          exclude: [],
          includeIgnored: false,
          maxResults: options.limit,
        },
        (update) => {
          if ('files' in update) {
            for (const file of update.files)
              for (const m of file.matches)
                matches.push({ path: file.path, line: m.line, text: m.text });
            if (matches.length >= options.limit) done();
          } else if (update.error && !matches.length) reject(update.error);
          else done();
        },
      )
      .then((stop) => {
        cancel = stop;
        if (finished) stop();
      }, reject);
  });
}

/** Waits until a store's state satisfies `ready`. */
function waitFor<S>(
  store: { getState(): S; subscribe(listener: (s: S) => void): () => void },
  ready: (s: S) => boolean,
) {
  return new Promise<void>((resolve) => {
    if (ready(store.getState())) return resolve();
    const stop = store.subscribe((s) => {
      if (!ready(s)) return;
      stop();
      resolve();
    });
  });
}

/** Builds the workspace and gives the result and the first diagnostics. */
async function buildSummary(tabId: string): Promise<string> {
  await useBuild.getState().build(tabId, 'build');
  await waitFor(useBuild, (s) => !s.tabs[tabId]?.running);
  const build = useBuild.getState().tabs[tabId];
  const result = build?.result;
  if (!result) return 'The build did not start (see the Output panel).';
  const lines = [
    `Build ${result.status}: ${result.errors} error(s), ${result.warnings} warning(s), ${Math.round(result.durationMs / 100) / 10} s.`,
    ...(build?.diagnostics ?? [])
      .filter((d) => d.severity !== 'message')
      .slice(0, 30)
      .map(
        (d) => `${d.severity} ${d.code} ${d.file ?? d.printedFile ?? '?'}:${d.line}: ${d.message}`,
      ),
  ];
  return lines.join('\n');
}

/** Runs the tests (of a file, or all) and gives the counts and the failures. */
async function testsSummary(tabId: string, path: string | null): Promise<string> {
  const tests = useTests.getState();
  await (path ? tests.runFile(tabId, path) : tests.runAll(tabId));
  await waitFor(useTests, (s) => !s.tabs[tabId]?.run);
  const tab = useTests.getState().tabs[tabId];
  const last = tab?.last;
  if (!last) return 'No test ran (none found, or the run did not start).';
  const failures: string[] = [];
  for (const view of tab.views)
    for (const [id, state] of Object.entries(tab.states[view.key] ?? {}))
      if (state.status === 'failed')
        for (const r of state.results.filter((r) => r.outcome === 'failed').slice(0, 3))
          failures.push(
            `FAILED ${r.name || id}${r.message ? `: ${r.message.split('\n')[0]}` : ''}`,
          );
  return [
    `Tests: ${last.passed} passed, ${last.failed} failed, ${last.skipped} skipped${last.cancelled ? ' (cancelled)' : ''}.`,
    ...failures.slice(0, 20),
  ].join('\n');
}

/** Asks the user in the tool's card (build, tests); the panel comes forward. */
function askTool(tabId: string, call: ToolCall): Promise<boolean> {
  if (stopped.has(tabId)) return Promise.resolve(false);
  useLayout.getState().show('ai');
  useAiChat.setState((s) => {
    const chat = s.tabs[tabId];
    if (!chat) return s;
    return {
      tabs: {
        ...s.tabs,
        [tabId]: {
          ...chat,
          conversation: updateTool(chat.conversation, call.id, { status: 'confirm' }),
        },
      },
    };
  });
  return new Promise((resolve) => {
    confirmations.set(call.id, (ok) => {
      useAiChat.setState((s) => {
        const chat = s.tabs[tabId];
        if (!chat) return s;
        return {
          tabs: {
            ...s.tabs,
            [tabId]: {
              ...chat,
              conversation: updateTool(chat.conversation, call.id, {
                status: ok ? 'running' : 'declined',
              }),
            },
          },
        };
      });
      resolve(ok);
    });
  });
}

/** A chip as sent with a message (shown under it). */
const sentChip = ({ kind, path, doc }: ContextChip) =>
  doc ? { kind, title: `${doc.source}: ${doc.title}` } : { kind, path };

/** `git` in a folder: its output and exit code (a process of the tab, not shown). */
export function runGit(
  tabId: string,
  root: string,
  args: string[],
): Promise<{ output: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    let id: string | null = null;
    const early: ProcessEvent[] = [];
    const handle = (event: ProcessEvent) => {
      if ('entries' in event) lines.push(...event.entries.map((e) => e.text));
      else {
        stop();
        resolve({ output: lines.join('\n'), code: event.exit.code });
      }
    };
    const stop = backend.onProcessEvent((event) => {
      if (id === null) early.push(event);
      else if (event.id === id) handle(event);
    });
    backend.startProcess(tabId, { program: 'git', args, cwd: root }).then(
      (started) => {
        id = started;
        for (const event of early.splice(0)) if (event.id === id) handle(event);
      },
      (error) => {
        stop();
        reject(error);
      },
    );
  });
}

/** `git diff` of the workspace (staged changes, else all), for the commit message. */
async function gitDiff(tabId: string, root: string): Promise<string> {
  const run = async (args: string[]) => (await runGit(tabId, root, args)).output;
  const staged = await run(['diff', '--cached', '--no-color', '--no-ext-diff']);
  return staged.trim() ? staged : run(['diff', '--no-color', '--no-ext-diff']);
}

/* ── Proposed edits ──────────────────────────────────────────────────────── */

/** Current text of a file of the workspace (its editor's, else the disk's; `''`: missing). */
async function currentText(
  tabId: string,
  workspace: Workspace,
  path: string,
): Promise<string | null> {
  const open = (await portIfEditing(tabId))?.documentText(tabId, path);
  if (open !== undefined) return open;
  try {
    return (await backend.readFile(...onDisk(workspace.root, path))).text;
  } catch (error) {
    if ((error as { code?: string })?.code === 'not-found') return null;
    throw error;
  }
}

/**
 * Applies the accepted hunks of files: one file at once, several through the multi-file preview
 * of rename (the user may untick some). A file changed since the proposal is refused. Returns the
 * files applied, with what to undo them.
 */
async function applyFiles(
  tabId: string,
  workspace: Workspace,
  files: readonly ProposedFile[],
  title: string,
): Promise<ProposedFile[]> {
  const ready: ProposedFile[] = [];
  for (const file of files) {
    const now = await currentText(tabId, workspace, file.path).catch(() => undefined);
    if (now === undefined || (now ?? '') !== file.original || (now === null) !== file.created) {
      notify.error(t('ai.edit.changed', { path: file.path }));
      continue;
    }
    ready.push(file);
  }
  if (!ready.length) return [];
  const port = await editorPort();
  const done: string[] = [];
  const failed: string[] = [];
  // New files are created on the disk first (the preview only edits existing ones).
  for (const file of ready.filter((f) => f.created)) {
    try {
      await backend.createFile(...onDisk(workspace.root, file.path), resultOf(file));
      done.push(file.path);
    } catch {
      failed.push(file.path);
    }
  }
  const edited = ready
    .filter((f) => !f.created)
    .map((f) => ({
      path: f.path,
      before: f.original,
      edits: hunkEdits(f.original, f.modified, f.hunks, f.accepted),
    }));
  if (edited.length && port && edited.length + done.length > 1) {
    const applied = await port.preview(tabId, workspace.root, title || t('ai.edit.title'), edited);
    if (applied === null && !done.length) return [];
    done.push(...(applied ?? []));
  } else if (edited.length && port) {
    const bad = await port.applyEdits(tabId, workspace.root, edited);
    failed.push(...bad);
    done.push(...edited.map((e) => e.path).filter((p) => !bad.includes(p)));
  } else {
    // Without the editor (tests): straight to the disk.
    for (const file of ready.filter((f) => !f.created)) {
      try {
        await backend.writeFile(...onDisk(workspace.root, file.path), resultOf(file));
        done.push(file.path);
      } catch {
        failed.push(file.path);
      }
    }
  }
  if (failed.length) notify.error(t('ai.edit.failed'), failed.join('\n'));
  return ready
    .filter((f) => done.includes(f.path))
    .map((f) => ({ ...f, applied: { before: f.original, after: resultOf(f) } }));
}

/** Takes an applied file back, if nothing changed it since. */
async function restore(tabId: string, workspace: Workspace, file: ProposedFile): Promise<boolean> {
  if (!file.applied) return false;
  const now = await currentText(tabId, workspace, file.path).catch(() => null);
  if (now !== file.applied.after) {
    notify.error(t('ai.edit.undoChanged', { path: file.path }));
    return false;
  }
  try {
    if (file.created) {
      await backend.trashFiles(...onDiskAll(workspace.root, [file.path]));
      return true;
    }
    const port = await portIfEditing(tabId);
    const edits = [
      {
        range: { start: { line: 0, character: 0 }, end: endOf(now) },
        newText: file.applied.before,
      },
    ];
    if (port)
      return !(await port.applyEdits(tabId, workspace.root, [{ path: file.path, edits }])).length;
    await backend.writeFile(...onDisk(workspace.root, file.path), file.applied.before);
    return true;
  } catch (error) {
    notify.error(t('ai.edit.failed'), error);
    return false;
  }
}

/** LSP position of the end of a text. */
function endOf(text: string) {
  const lines = text.split(/\r\n|\n|\r/);
  return { line: lines.length - 1, character: lines[lines.length - 1].length };
}

/** Items of a conversation (for the e2e test and the panel). */
export const itemsOf = (tabId: string): ChatItem[] =>
  useAiChat.getState().tabs[tabId]?.conversation.items ?? [];

/* ── Composer and quick actions ──────────────────────────────────────────── */

/** What the active editor of a tab offers as context (`null`: no file, or chips turned off). */
export function focusOf(tabId: string): EditorFocus | null {
  if (!useAiSettings.getState().autoContext) return null;
  const path = useEditors.getState().of(tabId).active;
  if (!path) return null;
  const cursor = useCursorStatus.getState().status;
  const selected = cursor && cursor.tabId === tabId && cursor.path === path && cursor.selected > 0;
  const build = (useBuild.getState().tabs[tabId]?.diagnostics ?? []).filter(
    (d) => d.file === path,
  ).length;
  const markers = loadedEditorPort()?.markers(tabId, path).length ?? 0;
  return {
    path,
    selection: selected ? [cursor.line, cursor.line] : null,
    diagnostics: build + markers,
  };
}

/** Chips of the composer of a tab now. */
export function chipsOf(tabId: string) {
  const chat = useAiChat.getState().tabs[tabId];
  return composeChips(
    autoChips(focusOf(tabId)),
    chat?.manual ?? [],
    chat?.dismissed ?? [],
    aiExcludedIn(tabId),
  );
}

/** Runs a quick action (panel, palette) with the composer's chips; the panel comes forward. */
export function runAction(tabId: string, action: ChatAction, text = '') {
  if (action === 'output') return explainOutput(tabId);
  if (action === 'stack') {
    void import('./stackTrace').then((m) => m.useStackTrace.getState().show());
    return Promise.resolve();
  }
  // The profiler gathers its data first (a CPU profile, two snapshots).
  if (action === 'profile') {
    useLayout.getState().show('profiler');
    return Promise.resolve();
  }
  useLayout.getState().show('ai');
  return useAiChat.getState().send(tabId, text, chipsOf(tabId), action);
}

/**
 * "Explain with AI" of the Output panel: a digest of the channel (the active one by default)
 * and what to look for, by kind of run (lib/ai/prompts.ts `outputPrompt`); the panel comes
 * forward. With tools, the model reads the files at the locations to find the cause.
 */
export function explainOutput(tabId: string, channel?: string) {
  useLayout.getState().show('ai');
  return useAiChat.getState().send(tabId, '', [], 'output', channel);
}

/** Analyses a CPU profile or a heap comparison of the profiler (a summary, lib/profiler.ts). */
export function explainProfile(
  tabId: string,
  profile: { kind: 'cpu' | 'memory' | 'request'; summary: string; process: string },
) {
  useLayout.getState().show('ai');
  return useAiChat.getState().send(tabId, '', [], 'profile', JSON.stringify(profile));
}

/** Explains a pasted exception and its trace (the stack trace dialog), its frames found in the workspace. */
export function explainStack(tabId: string, trace: string, frames: ResolvedFrame[]) {
  useLayout.getState().show('ai');
  return useAiChat.getState().send(tabId, '', [], 'stack', JSON.stringify({ trace, frames }));
}

/** The proposal under review in the diff window. */
export const useAiReview = create<{
  review: { tabId: string; itemId: string; path: string } | null;
  /** Opened once: its chunk (Monaco's diff editor) stays loaded. */
  loaded: boolean;
}>()(() => ({ review: null, loaded: false }));

export const reviewFile = (tabId: string, itemId: string, path: string) =>
  useAiReview.setState({ review: { tabId, itemId, path }, loaded: true });

/**
 * Windows of the panel for the documents of the plugins and the spec coverage review (issue
 * #64): the picker of a provider, the setup of a review, and the review view of a card.
 */
export const useAiDialogs = create<{
  picker: { tabId: string; source: AiContextSource; query: string } | null;
  setup: { tabId: string } | null;
  view: { tabId: string; itemId: string } | null;
}>()(() => ({ picker: null, setup: null, view: null }));
