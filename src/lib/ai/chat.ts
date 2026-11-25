// Conversations of the AI chat (issue #58): what the panel shows (items) next to what the model
// is sent (the kit's `Message`s), and the history kept per workspace. Pure functions returning
// new objects (React tip: zustand then sees each change), tested in chat.test.ts; the turns
// themselves (stream, tools) are run by store/aiChat.ts.
import {
  applyEvent,
  emptyReply,
  replyMessage,
  toolResultsMessage,
  userMessage,
  withoutThinking,
  type Message,
  type Reply,
  type StopReason,
  type StreamEvent,
  type ToolResult,
} from '@bestiaire/ai';
import type { ChipKind } from './context';
import type { ProposedFile } from './edits';
import type { ReviewProgress, SpecReview } from './specReview';
import type { ToolSummary } from './tools';

/** A chip sent with a message (shown under it). */
export interface SentChip {
  kind: ChipKind;
  path?: string;
  /** A document: `Confluence page: Orders spec`. */
  title?: string;
}

/** What a tool card shows. */
export type ToolStatus = 'preparing' | 'confirm' | 'running' | 'done' | 'failed' | 'declined';

/** A quick action of the panel (its prompt: lib/ai/prompts.ts). */
export type ChatAction = 'explain' | 'fix' | 'tests' | 'commit' | 'output' | 'stack' | 'profile';

export type ChatItem =
  | {
      kind: 'user';
      id: string;
      text: string;
      /** Chips sent with it (shown under the message). */
      chips: SentChip[];
      action?: ChatAction;
    }
  | {
      kind: 'assistant';
      id: string;
      text: string;
      /** Still streaming. */
      streaming: boolean;
      stop?: StopReason;
    }
  | {
      kind: 'tool';
      /** The call's id. */
      id: string;
      name: string;
      arguments: unknown;
      status: ToolStatus;
      summary?: ToolSummary;
    }
  | {
      kind: 'proposal';
      id: string;
      explanation: string;
      files: ProposedFile[];
    }
  /** A commit message, handed to Gitsune (copied). */
  | { kind: 'commit'; id: string; text: string }
  /** A spec coverage review (issue #64): its requirements and verdicts, opened in its view. */
  | { kind: 'review'; id: string; review: SpecReview; progress?: ReviewProgress }
  /** A failed turn: an engine error `{ code, subject?, detail? }`, translated by the UI. */
  | { kind: 'error'; id: string; error: unknown };

export interface Conversation {
  id: string;
  /** Workspace it belongs to (what the tab opened). */
  workspace: string;
  /** First words of the first message. */
  title: string;
  createdAt: number;
  updatedAt: number;
  items: ChatItem[];
  /** What the model is sent again on the next turn (already redacted). */
  messages: Message[];
}

let counter = 0;
/** A unique id (time + counter: no `crypto` needed in tests). */
export const newId = (prefix = 'ai') =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function newConversation(workspace: string, now = Date.now()): Conversation {
  return {
    id: newId('chat'),
    workspace,
    title: '',
    createdAt: now,
    updatedAt: now,
    items: [],
    messages: [],
  };
}

/** Title from the first message: its first line, 60 characters at most. */
export function titleOf(text: string): string {
  const line = text.trim().split('\n')[0].trim();
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

/**
 * The user's message: shown as typed (`text`), sent with its context (`sent`). A new assistant
 * item is not added yet (it appears with the first event of the stream).
 */
export function addUserTurn(
  conversation: Conversation,
  text: string,
  sent: string,
  chips: SentChip[],
  action?: ChatAction,
  now = Date.now(),
): Conversation {
  return {
    ...conversation,
    title: conversation.title || titleOf(text),
    updatedAt: now,
    items: [...conversation.items, { kind: 'user', id: newId('u'), text, chips, action }],
    messages: [...conversation.messages, userMessage(sent)],
  };
}

/** A turn being streamed: the reply so far, and its item. */
export interface Streaming {
  opId: string;
  itemId: string;
  reply: Reply;
}

export const startStreaming = (opId: string): Streaming => ({
  opId,
  itemId: newId('a'),
  reply: emptyReply(),
});

/** One event of the stream: the reply grows, its item and the tool cards follow. */
export function streamEvent(
  conversation: Conversation,
  streaming: Streaming,
  event: StreamEvent,
): { conversation: Conversation; streaming: Streaming } {
  const reply = applyEvent(streaming.reply, event);
  let items = conversation.items;
  if (event.type === 'text') {
    const text = withoutThinking(reply.text);
    const at = items.findIndex((i) => i.id === streaming.itemId);
    const item: ChatItem = { kind: 'assistant', id: streaming.itemId, text, streaming: true };
    items = at < 0 ? [...items, item] : items.map((i, n) => (n === at ? item : i));
  } else {
    const id = event.id;
    const at = items.findIndex((i) => i.kind === 'tool' && i.id === id);
    const card: ChatItem = {
      kind: 'tool',
      id,
      name: event.name,
      arguments: event.type === 'toolCall' ? event.arguments : {},
      status: 'preparing',
    };
    items = at < 0 ? [...items, card] : items.map((i, n) => (n === at ? card : i));
  }
  return { conversation: { ...conversation, items }, streaming: { ...streaming, reply } };
}

/**
 * The end of a turn: the assistant item gets the whole text (or goes when empty), tool cards
 * exist for every call, and the reply joins the messages.
 */
export function finishReply(
  conversation: Conversation,
  streaming: Streaming,
  reply: Reply,
  now = Date.now(),
): Conversation {
  const text = withoutThinking(reply.text);
  let items = conversation.items.filter((i) => i.id !== streaming.itemId || text);
  if (text) {
    const item: ChatItem = {
      kind: 'assistant',
      id: streaming.itemId,
      text,
      streaming: false,
      stop: reply.stop,
    };
    const at = items.findIndex((i) => i.id === streaming.itemId);
    // The text comes before the tool cards of the same turn.
    const firstTool = items.findIndex(
      (i) => i.kind === 'tool' && reply.toolCalls.some((c) => c.id === i.id),
    );
    if (at >= 0) items = items.map((i, n) => (n === at ? item : i));
    else if (firstTool >= 0)
      items = [...items.slice(0, firstTool), item, ...items.slice(firstTool)];
    else items = [...items, item];
  }
  for (const call of reply.toolCalls) {
    const card: ChatItem = {
      kind: 'tool',
      id: call.id,
      name: call.name,
      arguments: call.arguments,
      status: 'preparing',
    };
    const at = items.findIndex((i) => i.kind === 'tool' && i.id === call.id);
    items =
      at < 0
        ? [...items, card]
        : items.map((i, n) => (n === at ? { ...card, status: (i as typeof card).status } : i));
  }
  // An interrupted reply with tool calls: the calls are dropped (they will not be answered).
  const kept: Reply = reply.cancelled ? { ...reply, toolCalls: [] } : reply;
  if (reply.cancelled)
    items = items.filter((i) => !(i.kind === 'tool' && i.status === 'preparing'));
  const message = replyMessage(kept);
  return {
    ...conversation,
    updatedAt: now,
    items,
    messages: message.content.length ? [...conversation.messages, message] : conversation.messages,
  };
}

/** Changes a tool card. */
export function updateTool(
  conversation: Conversation,
  id: string,
  change: { status: ToolStatus; summary?: ToolSummary },
): Conversation {
  return {
    ...conversation,
    items: conversation.items.map((i) =>
      i.kind === 'tool' && i.id === id ? { ...i, ...change } : i,
    ),
  };
}

/** The results of a turn's tools, sent with the next turn. */
export const addToolResults = (
  conversation: Conversation,
  results: readonly ToolResult[],
): Conversation =>
  results.length
    ? { ...conversation, messages: [...conversation.messages, toolResultsMessage(results)] }
    : conversation;

/** Adds an item (proposal, commit message, error). */
export const addItem = (
  conversation: Conversation,
  item: ChatItem,
  now = Date.now(),
): Conversation => ({
  ...conversation,
  updatedAt: now,
  items: [...conversation.items, item],
});

/** Replaces an item (a proposal applied or undone). */
export const replaceItem = (conversation: Conversation, item: ChatItem): Conversation => ({
  ...conversation,
  items: conversation.items.map((i) => (i.id === item.id ? item : i)),
});

/**
 * Messages that can be sent again: a conversation must not end with tool calls without their
 * results (a turn stopped between the two), which every provider refuses.
 */
export function sendable(messages: readonly Message[]): Message[] {
  const out = [...messages];
  const last = out[out.length - 1];
  if (last?.role === 'assistant' && last.content.some((p) => p.type === 'toolCall')) {
    const results = last.content.flatMap((p) =>
      p.type === 'toolCall'
        ? [{ id: p.id, name: p.name, content: 'Stopped by the user.', isError: true }]
        : [],
    );
    out.push(toolResultsMessage(results));
  }
  return out;
}

/* ── History ─────────────────────────────────────────────────────────────── */

/** Conversations kept per workspace, and those that keep what was sent (the others are read only). */
export const MAX_CONVERSATIONS = 20;
export const KEEP_MESSAGES = 5;
/** Characters of the sent messages kept for one conversation (beyond: read only). */
const MAX_SAVED = 400_000;

/**
 * The history of a workspace once `conversation` is saved: most recent first, at most
 * `MAX_CONVERSATIONS`; only the `KEEP_MESSAGES` most recent keep their messages (to continue
 * them), the others keep what the panel shows. Empty conversations are not kept.
 */
export function saveConversation(
  history: readonly Conversation[],
  conversation: Conversation,
): Conversation[] {
  const others = history.filter((c) => c.id !== conversation.id);
  const list = conversation.items.length ? [conversation, ...others] : others;
  return list
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CONVERSATIONS)
    .map((c, index) =>
      (index < KEEP_MESSAGES && JSON.stringify(c.messages).length <= MAX_SAVED) ||
      !c.messages.length
        ? c
        : { ...c, messages: [] },
    );
}

/** A conversation can be continued (its messages were kept). */
export const continuable = (conversation: Conversation) =>
  !conversation.items.length || conversation.messages.length > 0;
