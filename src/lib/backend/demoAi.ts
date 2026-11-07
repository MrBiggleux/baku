// Demo engine of the AI chat (issue #58): a simulated provider, without network. It streams its
// replies in small chunks like a real one, and follows a script that shows the whole panel on
// Contoso.Shop: a reply that reads a file (a tool call), then a proposed edit over two files (the
// diff, the hunks, the multi-file preview), then a short closing answer; quick actions get their
// own answers (explain, tests, commit message from a simulated `git diff`). Keys live in memory
// (a key for Claude is "saved" from the start, so that the panel works once AI is turned on).
import type { AiProvider, AiRequest, Message, Reply, StreamEvent } from '@bestiaire/ai';
import type { AiBackend } from '../ai/backend';
import { addDemoSimulation } from './demoProcess';
// Before this file's own `git diff` simulation: the review's `--merge-base` diff (issue #64).
import { specReviewStep } from './demoSpecReview';
import { advisorStep } from './demoPatternAdvisor';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const keys: Record<string, boolean> = { anthropic: true };
const cancelled = new Set<string>();
let loginCancelled = false;

const ORDER = 'src/Contoso.Shop.Domain/Orders/Order.cs';
const ORDER_TESTS = 'tests/Contoso.Shop.Tests/OrderTests.cs';

/** Text of a message (its text parts). */
const textOf = (message: Message | undefined) =>
  (message?.content ?? []).map((p) => (p.type === 'text' ? p.text : '')).join('');

/** Name of the last tool whose result the request carries (`null`: a new question). */
function lastToolResult(request: AiRequest): string | null {
  const last = request.messages[request.messages.length - 1];
  const result = last?.content.find((p) => p.type === 'toolResult');
  return result && result.type === 'toolResult' ? result.name : null;
}

/** What the user asked in this turn (the last message with text, context removed). */
function question(request: AiRequest): string {
  for (let i = request.messages.length - 1; i >= 0; i--) {
    const message = request.messages[i];
    if (message.role === 'user' && message.content.some((p) => p.type === 'text'))
      return textOf(message)
        .replace(/<context>[\s\S]*?<\/context>/, '')
        .trim();
  }
  return '';
}

/** A script step: text to stream, then tool calls. */
interface Step {
  text: string;
  calls?: { name: string; arguments: unknown }[];
}

const PROPOSAL = {
  explanation:
    'A shipped order can no longer be cancelled: `Cancel` refuses it, `Ship` moves a placed order to Shipped, and a test covers the rule.',
  files: [
    {
      path: ORDER,
      edits: [
        {
          oldText:
            '        : throw new InvalidOperationException("An empty order cannot be placed.");\n',
          newText:
            '        : throw new InvalidOperationException("An empty order cannot be placed.");\n\n    public void Ship() => Status = Status == OrderStatus.Placed\n        ? OrderStatus.Shipped\n        : throw new InvalidOperationException($"Order {Id} is {Status}: only a placed order ships.");\n',
        },
        {
          oldText: '    public void Cancel(string reason)\n    {\n',
          newText:
            '    public void Cancel(string reason)\n    {\n        if (Status == OrderStatus.Shipped)\n            throw new InvalidOperationException($"Order {Id} is shipped: it cannot be cancelled.");\n\n',
        },
      ],
    },
    {
      path: ORDER_TESTS,
      edits: [
        {
          oldText:
            '        Assert.Throws<InvalidOperationException>(() => Order.Create(Guid.NewGuid()).Place());\n',
          newText:
            '        Assert.Throws<InvalidOperationException>(() => Order.Create(Guid.NewGuid()).Place());\n\n    [Fact]\n    public void A_shipped_order_cannot_be_cancelled()\n    {\n        var order = Order.Create(Guid.NewGuid());\n        order.AddLine(Guid.NewGuid(), 1, 9.90m);\n        order.Place();\n        order.Ship();\n\n        Assert.Throws<InvalidOperationException>(() => order.Cancel("too late"));\n    }\n',
        },
      ],
    },
  ],
};

/** The script: the step answering this request. */
function stepFor(request: AiRequest): Step {
  // A spec coverage review (issue #64) has its own script.
  const review = specReviewStep(request);
  if (review) return review;
  // The pattern advisor of "New from pattern" (issue #97) too.
  const advisor = advisorStep(request);
  if (advisor) return advisor;
  const system = request.system ?? '';
  const shop = system.includes('Contoso.Shop');
  const tools = (request.tools ?? []).length > 0;
  const asked = question(request);
  const french = /Answer in French/.test(system);
  const say = (fr: string, en: string) => (french ? fr : en);
  if (asked.includes('<diff>'))
    return {
      text: 'feat(orders): refuse to cancel a shipped order\n\nAdd `Order.Ship()` and make `Cancel` throw once the order is shipped,\nwith a test for the rule.',
    };
  switch (lastToolResult(request)) {
    case 'read_file':
      return {
        text: say(
          'Les tests couvrent le total et le passage de commande, mais rien n’empêche d’annuler une commande expédiée. Je propose une règle dans `Order` et un test :',
          'The tests cover the total and placing an order, but nothing stops cancelling a shipped order. I propose a rule in `Order` and a test:',
        ),
        calls: [
          {
            name: 'propose_edit',
            arguments: {
              ...PROPOSAL,
              explanation: say(
                'Une commande expédiée ne peut plus être annulée : `Cancel` la refuse, `Ship` fait passer une commande passée à l’état expédié, et un test couvre la règle.',
                PROPOSAL.explanation,
              ),
            },
          },
        ],
      };
    case 'propose_edit':
      return {
        text: say(
          'Relisez le diff : appliquez les deux fichiers d’un coup, ou hunk par hunk. Ensuite, **Exécuter les tests** vérifie la nouvelle règle.',
          'Review the diff: apply both files at once, or hunk by hunk. Then **run the tests** to check the new rule.',
        ),
      };
    case 'run_build':
    case 'run_tests':
      return { text: say('Tout est vert.', 'Everything is green.') };
    case null:
      break;
    default:
      return { text: say('C’est noté.', 'Noted.') };
  }
  if (/^Explain what the selected code/.test(asked))
    return {
      text: say(
        '`Order` est la **racine d’agrégat** des commandes :\n\n- ses lignes ne changent que par `AddLine`, et seulement à l’état *Draft* ;\n- `Place` refuse une commande vide ;\n- `Total` additionne quantité × prix unitaire.\n\nÀ noter : `Cancel` accepte n’importe quel état, même une commande expédiée.',
        '`Order` is the **aggregate root** of the orders:\n\n- its lines only change through `AddLine`, and only while *Draft*;\n- `Place` refuses an empty order;\n- `Total` sums quantity × unit price.\n\nWorth noting: `Cancel` accepts any state, even a shipped order.',
      ),
    };
  if (!shop || !tools)
    return {
      text: say(
        'Mode démo : ce fournisseur simulé répond sur l’espace de travail **Contoso.Shop**. Ouvrez-le pour voir un appel d’outil et une modification proposée.',
        'Demo mode: this simulated provider answers on the **Contoso.Shop** workspace. Open it to see a tool call and a proposed edit.',
      ),
    };
  return {
    text: say(
      'Je regarde d’abord ce que les tests couvrent déjà.',
      'Let me first check what the tests already cover.',
    ),
    calls: [{ name: 'read_file', arguments: { path: ORDER_TESTS } }],
  };
}

/** Words of a text with their spaces, streamed a few at a time. */
const pieces = (text: string) => text.match(/\S+\s*|\s+/g) ?? [];

let callCounter = 0;

export const demoAi: AiBackend = {
  policy: async () => ({ disabled: false, localOnly: false }),
  keyStatus: async () => ({
    anthropicKey: !!keys.anthropic,
    openaiKey: !!keys.openai,
    geminiKey: !!keys.gemini,
    compatibleKey: !!keys.compatible,
  }),
  async setKey(provider: AiProvider, key) {
    await sleep(150);
    keys[provider] = !!key?.trim();
  },
  async check(provider, key) {
    await sleep(500);
    if (!key?.trim() && !keys[provider])
      throw { code: 'aiKeyMissing', subject: provider === 'anthropic' ? 'Claude' : provider };
    if (key?.includes('bad')) throw { code: 'aiKeyRejected', subject: 'Claude' };
  },
  async models(target) {
    await sleep(400);
    if (target.provider === 'compatible' && !keys.compatible)
      throw { code: 'aiKeyMissing', subject: 'compatible' };
    return target.provider === 'local'
      ? ['qwen3-coder-30b-a3b', 'devstral-small-2', 'gpt-oss-20b']
      : ['mistral-large-latest', 'codestral-latest'];
  },
  async stream(opId, target, request, onChunk) {
    cancelled.delete(opId);
    const reply: Reply = { text: '', toolCalls: [], stop: 'end', cancelled: false };
    const emit = (event: StreamEvent) => onChunk({ opId, event });
    const step = stepFor(request);
    await sleep(350);
    const words = pieces(step.text);
    for (let i = 0; i < words.length; i += 3) {
      if (cancelled.has(opId)) return { ...reply, stop: 'cancelled', cancelled: true };
      const text = words.slice(i, i + 3).join('');
      reply.text += text;
      emit({ type: 'text', text });
      await sleep(45);
    }
    // Copilot CLI has no tools: the script's text only.
    for (const call of target.provider === 'copilot' ? [] : (step.calls ?? [])) {
      const id = `demo_call_${++callCounter}`;
      emit({ type: 'toolCallStart', id, name: call.name });
      await sleep(300);
      if (cancelled.has(opId)) return { ...reply, stop: 'cancelled', cancelled: true };
      emit({ type: 'toolCall', id, name: call.name, arguments: call.arguments });
      reply.toolCalls.push({ id, name: call.name, arguments: call.arguments });
      reply.stop = 'tool-use';
    }
    reply.usage = {
      inputTokens: 1200 + JSON.stringify(request).length / 4,
      outputTokens: words.length,
    };
    return reply;
  },
  async cancel(opId) {
    cancelled.add(opId);
  },
  copilotStatus: async () => ({
    installed: true,
    version: '1.0.4',
    auth: { source: 'login', login: 'contoso-dev', detail: 'https://github.com' },
  }),
  async copilotLogin(onCode) {
    loginCancelled = false;
    await sleep(400);
    onCode({ url: 'https://github.com/login/device', code: 'BAKU-2026' });
    for (let i = 0; i < 30 && !loginCancelled; i++) await sleep(100);
    if (loginCancelled) throw { code: 'copilotLogin', subject: 'cancelled' };
  },
  async copilotLoginCancel() {
    loginCancelled = true;
  },
};

// `git diff` of the commit message action: a fictitious diff of the scripted change.
addDemoSimulation((spec) =>
  spec.program === 'git' && spec.args[0] === 'diff'
    ? () => ({
        steps: [
          {
            lines: [
              `diff --git a/${ORDER} b/${ORDER}`,
              '@@ -42,6 +42,9 @@ public class Order',
              '     public void Cancel(string reason)',
              '     {',
              '+        if (Status == OrderStatus.Shipped)',
              '+            throw new InvalidOperationException($"Order {Id} is shipped: it cannot be cancelled.");',
              '+',
              '         Status = OrderStatus.Cancelled;',
            ].map((text) => ({ text })),
          },
        ],
        exit: 0,
      })
    : null,
);
