import { describe, expect, it } from 'vitest';
import { demoLogs } from './demoLogs';

const JSON_LINES = [
  'Building...',
  '{"EventId":1,"LogLevel":"Information","Category":"Microsoft.AspNetCore.Hosting.Diagnostics","Message":"Request starting","State":{"Message":"Request starting","Path":"/api/orders"},"Scopes":[{"Message":"TraceId:aa11","TraceId":"aa11bb22cc33"}]}',
  '{"EventId":0,"LogLevel":"Error","Category":"Contoso.Shop.Api.OrdersController","Message":"Order failed","Exception":"System.Exception: boom\\n   at A.B() in /src/A.cs:line 3","Scopes":[{"Message":"TraceId:aa11","TraceId":"aa11bb22cc33"}]}',
  '{"EventId":1,"LogLevel":"Information","Category":"Microsoft.AspNetCore.Hosting.Diagnostics","Message":"Request starting","Scopes":[{"TraceId":"ff99ee88dd77"}]}',
];

describe('demo structured logs', () => {
  it('detects the JSON console, reads its events and filters them as the engine does', async () => {
    const doc = await demoLogs.create('tab', null);
    const update = await demoLogs.append(doc.id, JSON_LINES);
    expect(update).toMatchObject({ total: 4, matched: 4, reset: true, profile: 'json' });
    const rows = await demoLogs.rows(doc.id, 0, 10);
    expect(rows[2]).toMatchObject({
      level: 'ERROR',
      category: 'Contoso.Shop.Api.OrdersController',
      message: 'Order failed',
      correlation: 'aa11bb22cc33',
    });
    expect(rows[2].exception).toContain('/src/A.cs:line 3');
    expect(rows[1].properties).toContainEqual({ name: 'Path', value: '/api/orders' });

    const request = await demoLogs.query(doc.id, {
      levels: [],
      category: '',
      text: '',
      correlation: 'aa11bb22cc33',
    });
    expect(request.matched).toBe(2);
    const errors = await demoLogs.query(doc.id, {
      levels: ['ERROR', 'FATAL'],
      category: '',
      text: '',
      correlation: null,
    });
    expect(errors.matched).toBe(1);
    const aspnet = await demoLogs.query(doc.id, {
      levels: [],
      category: 'microsoft.aspnetcore',
      text: 'starting',
      correlation: null,
    });
    expect(aspnet.matched).toBe(2);
    const facets = await demoLogs.facets(doc.id);
    expect(facets.categories[0]).toEqual({
      name: 'Microsoft.AspNetCore.Hosting.Diagnostics',
      count: 2,
    });
    await demoLogs.close(doc.id);
    await expect(demoLogs.rows(doc.id, 0, 1)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('reads the console of ASP.NET Core with its scopes and exception', async () => {
    const doc = await demoLogs.create('tab', null);
    await demoLogs.append(doc.id, [
      'fail: Contoso.Shop.Api.OrdersController[0]',
      '      => SpanId:b7ad, TraceId:0af7651916cd43dd, ParentId:0000',
      '      Order 42 not found',
      '      System.InvalidOperationException: Order 42 not found',
      '         at Contoso.Shop.Api.OrdersController.Get(Int32 id) in /src/Orders.cs:line 31',
    ]);
    const [row] = await demoLogs.rows(doc.id, 0, 1);
    expect(row).toMatchObject({
      level: 'ERROR',
      message: 'Order 42 not found',
      correlation: '0af7651916cd43dd',
    });
    expect(row.exception).toMatch(/^System.InvalidOperationException/);
    await demoLogs.closeTab('tab');
  });
});
