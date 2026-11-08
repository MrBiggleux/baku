// Requests in the demo engine (ADR 0012, the profiler's "Requests" view): Contoso.Shop.Api
// answers a request every second or so, picked from a few plausible ones: the order list with
// an N+1 loop of queries, an order placed (a payment call, a caught exception), a product, the
// health check, a 404, and a 500 (a failed save).
import type { RequestSql, RequestsRead, TracedRequest } from '../types';

interface Run {
  pid: number;
  started: number;
  /** Requests made so far (by time). */
  made: TracedRequest[];
  next: number;
}

const runs = new Map<string, Run>();
let ids = 0;

const ef = (text: string, offset: number, duration: number, rows?: number): RequestSql => ({
  text,
  offset,
  duration,
  rows: rows ?? null,
  source: 'ef',
});

const ORDERS = `SELECT "o"."Id", "o"."CustomerId", "o"."PlacedAt", "o"."Status"
FROM "Orders" AS "o"
WHERE "o"."CustomerId" = @__customerId_0
ORDER BY "o"."PlacedAt" DESC`;
const LINES = `SELECT "l"."Id", "l"."OrderId", "l"."Sku", "l"."Quantity", "l"."UnitPrice"
FROM "OrderLines" AS "l"
WHERE "l"."OrderId" = @__order_Id_0`;

type Template = (seq: number) => Omit<TracedRequest, 'seq' | 'start'>;

const TEMPLATES: Template[] = [
  // The order list: one query for the orders, then one per order for its lines.
  (seq) => {
    const count = 6 + (seq % 3);
    const sql = [ef(ORDERS, 3.1, 4.2)];
    for (let i = 0; i < count; i++) sql.push(ef(LINES, 8 + i * 6.4, 4.8 + (i % 3) * 0.7));
    const end = 8 + count * 6.4 + 6;
    return {
      method: 'GET',
      path: '/api/orders',
      query: '?customerId=42',
      status: 200,
      duration: end,
      traceId: `4bf92f3577b34da6a3ce929d0e0e${String(4700 + seq).padStart(4, '0')}`,
      sql,
      http: [],
      exceptions: [],
      logs: [
        {
          level: 2,
          category: 'Microsoft.AspNetCore.Hosting.Diagnostics',
          message: 'Request starting HTTP/1.1 GET https://localhost:7091/api/orders?customerId=42',
          offset: 0.1,
        },
        {
          level: 2,
          category: 'Contoso.Shop.Api.Controllers.OrdersController',
          message: `Listed ${count} orders for customer 42`,
          offset: end - 2,
        },
      ],
      dropped: 0,
    };
  },
  // An order placed: the cart, the insert, the payment service, a coupon parsed and ignored.
  (seq) => ({
    method: 'POST',
    path: '/api/orders',
    query: '',
    status: 201,
    duration: 184 + (seq % 5) * 9,
    traceId: `0af7651916cd43dd8448eb211c80${String(3100 + seq).padStart(4, '0')}`,
    sql: [
      ef(
        'SELECT "c"."Id", "c"."CustomerId" FROM "Carts" AS "c" WHERE "c"."Id" = @__cartId_0',
        2.4,
        3.1,
      ),
      ef(
        'INSERT INTO "Orders" ("CustomerId", "PlacedAt", "Status") VALUES (@p0, @p1, @p2) RETURNING "Id";',
        151,
        11.6,
        1,
      ),
    ],
    http: [
      {
        method: 'POST',
        uri: 'https://payments.contoso.local/api/charges',
        status: 'OK',
        duration: 128,
        offset: 12,
      },
    ],
    exceptions: [
      {
        type: 'System.FormatException',
        message: "The input string 'SUMMER-24' was not in a correct format.",
        offset: 9.2,
        unhandled: false,
      },
    ],
    logs: [
      {
        level: 3,
        category: 'Contoso.Shop.Api.Pricing.CouponParser',
        message: "Coupon 'SUMMER-24' ignored: not a number",
        offset: 9.4,
      },
      {
        level: 2,
        category: 'Contoso.Shop.Api.Controllers.OrdersController',
        message: 'Order placed for customer 42',
        offset: 170,
      },
    ],
    dropped: 0,
  }),
  () => ({
    method: 'GET',
    path: '/api/products/17',
    query: '',
    status: 200,
    duration: 6.8,
    traceId: null,
    sql: [
      ef(
        'SELECT "p"."Id", "p"."Name", "p"."Price" FROM "Products" AS "p" WHERE "p"."Id" = @__id_0 LIMIT 1',
        1.2,
        2.3,
      ),
    ],
    http: [],
    exceptions: [],
    logs: [],
    dropped: 0,
  }),
  () => ({
    method: 'GET',
    path: '/health',
    query: '',
    status: 200,
    duration: 0.9,
    traceId: null,
    sql: [],
    http: [],
    exceptions: [],
    logs: [],
    dropped: 0,
  }),
  () => ({
    method: 'GET',
    path: '/api/orders/999',
    query: '',
    status: 404,
    duration: 4.1,
    traceId: null,
    sql: [ef('SELECT "o"."Id" FROM "Orders" AS "o" WHERE "o"."Id" = @__id_0 LIMIT 1', 1, 1.9)],
    http: [],
    exceptions: [],
    logs: [],
    dropped: 0,
  }),
  // A failed save: the constraint error reaches ASP.NET Core.
  () => ({
    method: 'POST',
    path: '/api/cart/items',
    query: '',
    status: 500,
    duration: 37.5,
    traceId: null,
    sql: [
      {
        ...ef(
          'INSERT INTO "CartItems" ("CartId", "Sku", "Quantity") VALUES (@p0, @p1, @p2);',
          4,
          6.2,
        ),
        error: 'SQLite Error 19: FOREIGN KEY constraint failed.',
      },
    ],
    http: [],
    exceptions: [
      {
        type: 'Microsoft.Data.Sqlite.SqliteException',
        message: 'SQLite Error 19: FOREIGN KEY constraint failed.',
        offset: 10.3,
        unhandled: false,
      },
      {
        type: 'Microsoft.EntityFrameworkCore.DbUpdateException',
        message:
          'An error occurred while saving the entity changes. See the inner exception for details.',
        offset: 10.6,
        unhandled: true,
      },
    ],
    logs: [
      {
        level: 4,
        category: 'Microsoft.EntityFrameworkCore.Update',
        message:
          "An exception occurred in the database while saving changes for context type 'ShopDbContext'.",
        offset: 10.5,
      },
    ],
    dropped: 0,
  }),
];

/** The order the demo's requests come in: the list often, an error now and then. */
const ORDER = [0, 2, 1, 3, 0, 2, 4, 0, 1, 3, 5, 2];

export async function start(pid: number): Promise<{ id: string }> {
  const id = `demo-r${++ids}`;
  runs.set(id, { pid, started: Date.now(), made: [], next: 1 });
  return { id };
}

export async function read(id: string, since: number): Promise<RequestsRead> {
  const run = runs.get(id);
  if (!run) return { requests: [], ended: true, error: null };
  // One request every 1.2 s since the session started, a first burst of three.
  const due = 3 + Math.floor((Date.now() - run.started) / 1200);
  while (run.next <= due) {
    const seq = run.next++;
    const template = TEMPLATES[ORDER[(seq - 1) % ORDER.length]];
    run.made.push({ ...template(seq), seq, start: run.started + (seq - 3) * 1200 });
  }
  return {
    requests: run.made.filter((r) => r.seq > since).slice(0, 200),
    ended: false,
    error: null,
  };
}

export async function stop(id: string): Promise<void> {
  runs.delete(id);
}
