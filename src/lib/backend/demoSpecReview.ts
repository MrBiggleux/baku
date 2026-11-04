// Demo engine of the spec coverage review (issue #64): the simulated provider's answers to the
// steps of a review (`record_requirements`, a search for evidence, `record_verdicts`) on the
// Confluence page "Orders paging (SHOP-142)" of demoConnectors.ts, and the branch of
// Contoso.Shop (`feature/SHOP-142-order-paging`) against `origin/main`: a diff of the orders
// controller and the web client. The verdicts are mixed on purpose: covered, partial, missing
// and unclear, with `file:line` evidence that exists in the demo workspace.
import type { AiRequest, Message } from '@bestiaire/ai';
import { addDemoSimulation } from './demoProcess';

const CONTROLLER = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';
const CLIENT = 'src/shop-web/src/app/orders/orders.service.ts';
const REPOSITORY = 'src/Contoso.Shop.Domain/Orders/IOrderRepository.cs';
const TESTS = 'tests/Contoso.Shop.Tests/OrderTests.cs';

/** Body of the spec page (Confluence, id 9006), as the kit's `page_body` gives it. */
export const ORDERS_PAGING_SPEC = `# Orders paging (SHOP-142)

Paging of the orders of Contoso.Shop, for the mobile app 3.x and the web app. Owner: Marko Petrović.

## Requirements

1. \`GET /api/orders\` takes \`page\` (from 1) and \`pageSize\` (between 1 and 100, 20 by default).
2. The response carries the total number of orders in an \`X-Total-Count\` header.
3. Orders are listed newest first.
4. The orders page of the web app shows 50 orders per page.

## Acceptance criteria

- [ ] A \`pageSize\` above 100 answers \`400 Bad Request\` with a message naming the limit.
- [ ] Unit tests cover the page size limits (0, 1, 100 and 101).

## Related endpoints

| Endpoint | Rule |
| --- | --- |
| \`POST /api/orders/{id}/cancel\` | A shipped order answers \`409 Conflict\`. |

> [!NOTE]
> Background: the mobile app 3.x sends \`pageSize=200\` today.`;

const REQUIREMENTS = [
  {
    text: 'GET /api/orders takes page (from 1) and pageSize (between 1 and 100, 20 by default).',
    kind: 'requirement',
    section: 'Requirements',
    quote:
      '`GET /api/orders` takes `page` (from 1) and `pageSize` (between 1 and 100, 20 by default).',
  },
  {
    text: 'The response carries the total number of orders in an X-Total-Count header.',
    kind: 'requirement',
    section: 'Requirements',
    quote: 'The response carries the total number of orders in an `X-Total-Count` header.',
  },
  {
    text: 'Orders are listed newest first.',
    kind: 'requirement',
    section: 'Requirements',
    quote: 'Orders are listed newest first.',
  },
  {
    text: 'The orders page of the web app shows 50 orders per page.',
    kind: 'requirement',
    section: 'Requirements',
    quote: 'The orders page of the web app shows 50 orders per page.',
  },
  {
    text: 'A pageSize above 100 answers 400 Bad Request with a message naming the limit.',
    kind: 'acceptance',
    section: 'Acceptance criteria',
    quote: 'A `pageSize` above 100 answers `400 Bad Request` with a message naming the limit.',
  },
  {
    text: 'Unit tests cover the page size limits (0, 1, 100 and 101).',
    kind: 'acceptance',
    section: 'Acceptance criteria',
    quote: 'Unit tests cover the page size limits (0, 1, 100 and 101).',
  },
  {
    text: 'POST /api/orders/{id}/cancel of a shipped order answers 409 Conflict.',
    kind: 'table',
    section: 'Related endpoints',
    quote: '`POST /api/orders/{id}/cancel` | A shipped order answers `409 Conflict`.',
  },
];

type Say = (fr: string, en: string) => string;

/** The verdict of each requirement of the demo, by its words. */
function verdictOf(text: string, say: Say) {
  if (text.includes('takes page'))
    return {
      status: 'covered',
      evidence: [
        {
          path: CONTROLLER,
          line: 19,
          endLine: 22,
          note: say('paramètres de List', 'List parameters'),
        },
        { path: CONTROLLER, line: 15, note: 'MaxPageSize = 100' },
      ],
      explanation: say(
        '`List` lit `page` (1 par défaut) et `pageSize` (20 par défaut), bornés par `MaxPageSize`.',
        '`List` reads `page` (1 by default) and `pageSize` (20 by default), bounded by `MaxPageSize`.',
      ),
      suggestion: say(
        'Documenter les valeurs par défaut dans l’OpenAPI.',
        'Document the defaults in the OpenAPI description.',
      ),
    };
  if (text.includes('X-Total-Count'))
    return {
      status: 'missing',
      evidence: [],
      explanation: say(
        'Aucun en-tête `X-Total-Count` dans l’API : `List` renvoie la page seule.',
        'No `X-Total-Count` header in the API: `List` returns the page only.',
      ),
      suggestion: say(
        'Ajouter un comptage au dépôt (`CountAsync`) et l’en-tête dans `List`.',
        'Add a count to the repository (`CountAsync`) and the header in `List`.',
      ),
    };
  if (text.includes('newest first'))
    return {
      status: 'unclear',
      evidence: [{ path: REPOSITORY, line: 5, note: say('sans ordre', 'no order given') }],
      explanation: say(
        '`ListAsync` ne dit rien de l’ordre, et son implémentation n’est pas dans l’espace de travail.',
        '`ListAsync` says nothing about the order, and its implementation is not in the workspace.',
      ),
      suggestion: say(
        'Préciser l’ordre dans le contrat du dépôt et le tester.',
        'State the order in the repository contract and test it.',
      ),
    };
  if (text.includes('web app'))
    return {
      status: 'partial',
      evidence: [
        { path: CLIENT, line: 20, endLine: 21, note: say('pages demandées', 'pages requested') },
      ],
      explanation: say(
        'Le client envoie `page` et `pageSize`, mais garde 20 par défaut, pas 50.',
        'The client sends `page` and `pageSize`, but keeps 20 by default, not 50.',
      ),
      suggestion: say(
        'Passer 50 depuis la page des commandes, ou en faire la valeur par défaut du service.',
        'Pass 50 from the orders page, or make it the default of the service.',
      ),
    };
  if (text.includes('400 Bad Request'))
    return {
      status: 'covered',
      evidence: [{ path: CONTROLLER, line: 24, endLine: 25, note: 'BadRequest' }],
      explanation: say(
        'Au-delà de `MaxPageSize`, `List` répond `BadRequest` avec la limite dans le message.',
        'Beyond `MaxPageSize`, `List` answers `BadRequest` with the limit in the message.',
      ),
    };
  if (text.includes('Unit tests'))
    return {
      status: 'missing',
      evidence: [],
      explanation: say(
        'Les tests de `OrderTests` ne portent que sur `Order` : rien sur la pagination.',
        'The tests of `OrderTests` only cover `Order`: nothing about paging.',
      ),
      suggestion: say(
        `Ajouter un test paramétré du contrôleur (0, 1, 100, 101) à côté de ${TESTS}.`,
        `Add a parameterised controller test (0, 1, 100, 101) next to ${TESTS}.`,
      ),
    };
  return {
    status: 'covered',
    evidence: [{ path: CONTROLLER, line: 58, endLine: 59, note: 'Conflict' }],
    explanation: say(
      '`Cancel` répond `Conflict` pour une commande expédiée.',
      '`Cancel` answers `Conflict` for a shipped order.',
    ),
  };
}

const textOf = (message: Message | undefined) =>
  (message?.content ?? []).map((p) => (p.type === 'text' ? p.text : '')).join('');

/** The step of a review request, or `null` for another request. */
export function specReviewStep(
  request: AiRequest,
): { text: string; calls?: { name: string; arguments: unknown }[] } | null {
  if (!(request.system ?? '').startsWith('You review the coverage of a specification')) return null;
  const tools = (request.tools ?? []).map((t) => t.name);
  const first = textOf(request.messages[0]);
  const french = /in French\./.test(first);
  const say: Say = (fr, en) => (french ? fr : en);
  if (tools.includes('record_requirements'))
    return {
      text: '',
      calls: [
        {
          name: 'record_requirements',
          arguments: {
            requirements: first.includes('Orders paging') ? REQUIREMENTS : [],
          },
        },
      ],
    };
  // Evidence: one search first, then the verdicts of the batch.
  const ids = [...first.matchAll(/^(R\d+) \[\w+\](?: \([^)]*\))?: (.*)$/gm)];
  const searched = request.messages.some((m) =>
    m.content.some((p) => p.type === 'toolResult' && p.name === 'search'),
  );
  if (!searched && tools.includes('search'))
    return {
      text: '',
      calls: [{ name: 'search', arguments: { query: 'pageSize', include: '**/*.{cs,ts}' } }],
    };
  return {
    text: '',
    calls: [
      {
        name: 'record_verdicts',
        arguments: {
          verdicts: ids.map(([, id, text]) => ({ id, ...verdictOf(text, say) })),
        },
      },
    ],
  };
}

// `origin/HEAD` of Contoso.Shop, then the branch's changes against it.
addDemoSimulation((spec) => {
  if (spec.program !== 'git') return null;
  if (spec.args[0] === 'rev-parse' && spec.args.includes('origin/HEAD'))
    return () => ({ steps: [{ lines: [{ text: 'origin/main' }] }], exit: 0 });
  if (spec.args[0] !== 'diff' || !spec.args.includes('--merge-base')) return null;
  const base = spec.args[spec.args.indexOf('--merge-base') + 1];
  if (base !== 'origin/main' && base !== 'main')
    return () => ({
      steps: [{ lines: [{ text: `fatal: ${base}: no merge base` }] }],
      exit: 128,
    });
  return () => ({
    steps: [
      {
        lines: [
          `diff --git a/${CONTROLLER} b/${CONTROLLER}`,
          `--- a/${CONTROLLER}`,
          `+++ b/${CONTROLLER}`,
          '@@ -12,13 +12,18 @@ public sealed class OrdersController(IOrderRepository orders, ILogger<OrdersController> logger)',
          '     : ControllerBase',
          ' {',
          '+    private const int MaxPageSize = 100;',
          '+',
          '     [HttpGet]',
          '     [ProducesResponseType<IReadOnlyList<OrderSummary>>(StatusCodes.Status200OK)]',
          '-    public async Task<ActionResult<IReadOnlyList<OrderSummary>>> List(CancellationToken cancellationToken)',
          '+    public async Task<ActionResult<IReadOnlyList<OrderSummary>>> List(',
          '+        [FromQuery] int page = 1,',
          '+        [FromQuery] int pageSize = 20,',
          '+        CancellationToken cancellationToken = default)',
          '     {',
          '-        var result = await orders.ListAsync(cancellationToken);',
          '+        if (page < 1 || pageSize is < 1 or > MaxPageSize)',
          '+            return BadRequest($"pageSize must be between 1 and {MaxPageSize}.");',
          '+',
          '+        var result = await orders.ListAsync(page, pageSize, cancellationToken);',
          '         return Ok(result.Select(OrderSummary.From).ToList());',
          '     }',
          `diff --git a/${CLIENT} b/${CLIENT}`,
          `--- a/${CLIENT}`,
          `+++ b/${CLIENT}`,
          '@@ -17,8 +17,9 @@ export class OrdersService {',
          '   private readonly http = inject(HttpClient);',
          ' ',
          '-  list(): Observable<OrderSummary[]> {',
          '-    return this.http.get<OrderSummary[]>(API).pipe(',
          '+  list(page = 1, pageSize = 20): Observable<OrderSummary[]> {',
          "+    const params = new HttpParams().set('page', page).set('pageSize', pageSize);",
          '+    return this.http.get<OrderSummary[]>(API, { params }).pipe(',
          '       retry({ count: 2, delay: 500 }),',
        ].map((text) => ({ text })),
      },
    ],
    exit: 0,
  });
});
