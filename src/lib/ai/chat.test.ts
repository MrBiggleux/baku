import { describe, expect, it } from 'vitest';
import { AI_ERROR_CODES, type Reply } from '@bestiaire/ai';
import { LANGUAGES, translate } from '../../i18n';
import {
  addToolResults,
  addUserTurn,
  continuable,
  finishReply,
  KEEP_MESSAGES,
  MAX_CONVERSATIONS,
  newConversation,
  saveConversation,
  sendable,
  startStreaming,
  streamEvent,
  titleOf,
  updateTool,
  type Conversation,
} from './chat';

const reply = (partial: Partial<Reply>): Reply => ({
  text: '',
  toolCalls: [],
  stop: 'end',
  cancelled: false,
  ...partial,
});

describe('AI chat state', () => {
  it('shows what the user typed and sends it with its context', () => {
    const chat = addUserTurn(newConversation('/w', 1), 'Why?', '<context>…</context>\n\nWhy?', [
      { kind: 'file', path: 'src/A.cs' },
    ]);
    expect(chat.title).toBe('Why?');
    expect(chat.items).toMatchObject([{ kind: 'user', text: 'Why?', chips: [{ kind: 'file' }] }]);
    expect(chat.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: '<context>…</context>\n\nWhy?' }] },
    ]);
    expect(titleOf(`${'word '.repeat(30)}\nsecond line`)).toHaveLength(60);
  });

  it('builds the answer from the stream, with its tool cards', () => {
    let chat = addUserTurn(newConversation('/w'), 'Q', 'Q', []);
    let streaming = startStreaming('op');
    for (const event of [
      { type: 'text', text: 'Let me ' },
      { type: 'text', text: 'read it.' },
      { type: 'toolCallStart', id: 't1', name: 'read_file' },
      { type: 'toolCall', id: 't1', name: 'read_file', arguments: { path: 'a.cs' } },
    ] as const) {
      ({ conversation: chat, streaming } = streamEvent(chat, streaming, event));
    }
    expect(chat.items.map((i) => i.kind)).toEqual(['user', 'assistant', 'tool']);
    expect(chat.items[1]).toMatchObject({ text: 'Let me read it.', streaming: true });
    expect(chat.items[2]).toMatchObject({ arguments: { path: 'a.cs' }, status: 'preparing' });

    chat = finishReply(chat, streaming, streaming.reply);
    expect(chat.items[1]).toMatchObject({ streaming: false, stop: 'tool-use' });
    expect(chat.messages[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: 'Let me read it.' },
        { type: 'toolCall', id: 't1', name: 'read_file', arguments: { path: 'a.cs' } },
      ],
    });
    chat = updateTool(chat, 't1', {
      status: 'done',
      summary: { kind: 'lines', count: 3, path: 'a.cs' },
    });
    chat = addToolResults(chat, [{ id: 't1', name: 'read_file', content: '1│x' }]);
    expect(chat.items[2]).toMatchObject({ status: 'done' });
    expect(chat.messages[2].content[0]).toMatchObject({ type: 'toolResult', id: 't1' });
  });

  it('hides the reasoning of local models and drops an empty answer', () => {
    let chat = newConversation('/w');
    let streaming = startStreaming('op');
    ({ conversation: chat, streaming } = streamEvent(chat, streaming, {
      type: 'text',
      text: '<think>hmm',
    }));
    expect(chat.items[0]).toMatchObject({ kind: 'assistant', text: '' });
    chat = finishReply(chat, streaming, reply({ text: '<think>hmm' }));
    expect(chat.items).toEqual([]);
    expect(chat.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: '<think>hmm' }] },
    ]);
  });

  it('never sends a conversation stopped between a tool call and its result', () => {
    let chat = newConversation('/w');
    const streaming = startStreaming('op');
    const call = { id: 't1', name: 'run_build', arguments: {} };
    chat = finishReply(
      chat,
      streaming,
      reply({ text: 'Building.', toolCalls: [call], stop: 'tool-use' }),
    );
    const sent = sendable(chat.messages);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({
      role: 'user',
      content: [{ type: 'toolResult', id: 't1', isError: true }],
    });
    // An interrupted reply keeps its text, not its calls.
    const stopped = finishReply(
      newConversation('/w'),
      streaming,
      reply({ text: 'Bu', toolCalls: [call], cancelled: true }),
    );
    expect(stopped.messages[0].content).toEqual([{ type: 'text', text: 'Bu' }]);
  });

  it('keeps a bounded history per workspace, most recent first', () => {
    const conversation = (n: number): Conversation => ({
      ...addUserTurn(newConversation('/w', n), `Q${n}`, `Q${n}`, []),
      id: `c${n}`,
      updatedAt: n,
    });
    let history: Conversation[] = [];
    for (let n = 1; n <= MAX_CONVERSATIONS + 3; n++)
      history = saveConversation(history, conversation(n));
    expect(history).toHaveLength(MAX_CONVERSATIONS);
    expect(history[0].id).toBe(`c${MAX_CONVERSATIONS + 3}`);
    expect(history.filter((c) => c.messages.length)).toHaveLength(KEEP_MESSAGES);
    expect(continuable(history[0])).toBe(true);
    expect(continuable(history[KEEP_MESSAGES])).toBe(false);
    // An empty conversation is not kept; saving again replaces.
    expect(saveConversation(history, newConversation('/w'))).toHaveLength(MAX_CONVERSATIONS);
    expect(saveConversation(history, { ...history[3], updatedAt: 999 })[0].id).toBe(history[3].id);
  });

  it('translates every error code of the kit in every language', () => {
    for (const language of LANGUAGES)
      for (const code of AI_ERROR_CODES) {
        const text = translate(language.code, `errors.${code}` as never, { subject: 'X' });
        expect(text, `${language.code}: ${code}`).not.toBe(`errors.${code}`);
      }
  });
});
