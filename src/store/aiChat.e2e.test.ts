// End to end in demo mode (issue #58): the AI chat of a Contoso.Shop tab through the demo engine
// (a simulated provider, demoAi.ts), without the editor (the edits go to the simulated disk):
// a question with a file chip, the provider's tool call run by Baku, its proposed edit over two
// files, applied then undone, the history of the workspace, and the commit message.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backend } from '../lib/backend';
import { chipId } from '../lib/ai/context';
import { setEditorPortLoader } from '../lib/ai/editorPort';
import { useAiSettings } from './aiSettings';
import { itemsOf, useAiChat, useAiHistory } from './aiChat';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const ORDER = 'src/Contoso.Shop.Domain/Orders/Order.cs';
const TESTS = 'tests/Contoso.Shop.Tests/OrderTests.cs';
const tabId = () => useWorkspace.getState().activeId;
const read = async (path: string) => (await backend.readFile(ROOT, path)).text;

describe('AI chat in demo mode', () => {
  let before: { order: string; tests: string };
  beforeAll(async () => {
    // No Monaco here: the port is absent and every fallback is used.
    setEditorPortLoader(null);
    await useWorkspace.getState().open(SHOP);
    useAiSettings.setState({ enabled: true, provider: 'anthropic', redact: true });
    useAiChat.getState().ensure(tabId());
    before = { order: await read(ORDER), tests: await read(TESTS) };
  });
  afterAll(() => {
    useAiSettings.setState({ enabled: false });
  });

  it('answers with a tool call, then a proposed edit over two files', async () => {
    await useAiChat
      .getState()
      .send(tabId(), 'Can a shipped order be cancelled?', [
        { id: chipId('file', ORDER), kind: 'file', path: ORDER },
      ]);
    const items = itemsOf(tabId());
    expect(items.map((i) => i.kind)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
      'tool',
      'proposal',
      'assistant',
    ]);
    expect(items[0]).toMatchObject({
      text: 'Can a shipped order be cancelled?',
      chips: [{ kind: 'file', path: ORDER }],
    });
    expect(items[2]).toMatchObject({
      name: 'read_file',
      status: 'done',
      summary: { kind: 'lines', path: TESTS },
    });
    expect(items[4]).toMatchObject({
      name: 'propose_edit',
      status: 'done',
      summary: { kind: 'proposal', count: 2 },
    });
    const proposal = items[5];
    if (proposal.kind !== 'proposal') throw new Error('proposal expected');
    expect(proposal.files.map((f) => [f.path, f.hunks.length])).toEqual([
      [ORDER, 2],
      [TESTS, 1],
    ]);
    // What the model received: the chip's file in a context block, then the tool's result.
    const messages = useAiChat.getState().tabs[tabId()]!.conversation.messages;
    const sent = messages[0].content[0];
    expect(sent.type === 'text' && sent.text).toContain(`<file path="${ORDER}">`);
    expect(messages[2].content[0]).toMatchObject({ type: 'toolResult', name: 'read_file' });
    expect(messages.at(-1)?.role).toBe('assistant');
    // Nothing was written.
    expect(await read(ORDER)).toBe(before.order);
  }, 30_000);

  it('applies the ticked hunks per file, then undoes them', async () => {
    const chat = useAiChat.getState();
    const proposal = itemsOf(tabId()).find((i) => i.kind === 'proposal')!;
    // Only the `Cancel` guard of Order.cs (its second hunk).
    chat.setAccepted(tabId(), proposal.id, ORDER, [1]);
    await chat.apply(tabId(), proposal.id, [ORDER]);
    const order = await read(ORDER);
    expect(order).toContain('it cannot be cancelled');
    expect(order).not.toContain('public void Ship()');
    expect(await read(TESTS)).toBe(before.tests);
    // Then the rest of the proposal.
    await chat.apply(tabId(), proposal.id);
    expect(await read(TESTS)).toContain('A_shipped_order_cannot_be_cancelled');
    const applied = itemsOf(tabId()).find((i) => i.id === proposal.id);
    expect(applied?.kind === 'proposal' && applied.files.every((f) => f.applied)).toBe(true);

    await chat.undo(tabId(), proposal.id);
    expect(await read(ORDER)).toBe(before.order);
    expect(await read(TESTS)).toBe(before.tests);
  });

  it('keeps the conversation in the history of the workspace', () => {
    const history = useAiHistory.getState().byWorkspace[SHOP] ?? [];
    expect(history[0]).toMatchObject({ title: 'Can a shipped order be cancelled?' });
    expect(history[0].messages.length).toBeGreaterThan(0);
    useAiChat.getState().newChat(tabId());
    expect(itemsOf(tabId())).toEqual([]);
    useAiChat.getState().open(tabId(), history[0].id);
    expect(itemsOf(tabId()).length).toBe(7);
  });

  it('writes a commit message from the diff, to copy for Gitsune', async () => {
    useAiChat.getState().newChat(tabId());
    await useAiChat.getState().send(tabId(), '', [], 'commit');
    const items = itemsOf(tabId());
    expect(items.map((i) => i.kind)).toEqual(['user', 'commit']);
    const commit = items[1];
    expect(commit.kind === 'commit' && commit.text).toMatch(/^feat\(orders\): /);
    const sent = useAiChat.getState().tabs[tabId()]!.conversation.messages[0].content[0];
    expect(sent.type === 'text' && sent.text).toContain('<diff>\ndiff --git');
  }, 30_000);

  it('sends nothing while AI is off', async () => {
    useAiSettings.setState({ enabled: false });
    useAiChat.getState().newChat(tabId());
    await useAiChat.getState().send(tabId(), 'Hello', []);
    expect(itemsOf(tabId())).toEqual([]);
  });
});
