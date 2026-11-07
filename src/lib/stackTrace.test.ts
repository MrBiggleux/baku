import { describe, expect, it } from 'vitest';
import {
  bestSuffixMatch,
  frameSymbol,
  looksLikeStackTrace,
  methodLine,
  parseTrace,
  stackPrompt,
} from './stackTrace';

describe('stack trace analysis', () => {
  it('recognises a trace', () => {
    expect(
      looksLikeStackTrace(
        'System.NullReferenceException: x\n   at A.B() in C:\\a.cs:line 3\n   at C.D()',
      ),
    ).toBe(true);
    expect(looksLikeStackTrace('just a sentence')).toBe(false);
  });

  it('finds the workspace file of a build machine path', () => {
    const files = [
      'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      'tests/Contoso.Shop.Tests/OrdersController.cs',
      'src/Contoso.Shop.Domain/Orders/Order.cs',
    ];
    expect(
      bestSuffixMatch(
        'C:\\agent\\_work\\3\\s\\src\\Contoso.Shop.Api\\Controllers\\OrdersController.cs',
        files,
      ),
    ).toBe('src/Contoso.Shop.Api/Controllers/OrdersController.cs');
    expect(bestSuffixMatch('/build/Order.cs', files)).toBe(
      'src/Contoso.Shop.Domain/Orders/Order.cs',
    );
    expect(bestSuffixMatch('/build/Missing.cs', files)).toBe(null);
  });

  it('reads the type and method of a frame without location', () => {
    expect(frameSymbol('   at Contoso.Shop.Domain.OrderService.Place(Order order)')).toEqual({
      type: 'OrderService',
      method: 'Place',
    });
    expect(frameSymbol('   at Contoso.Shop.Api.OrdersController.<Create>d__4.MoveNext()')).toEqual({
      type: 'OrdersController',
      method: 'Create',
    });
    expect(frameSymbol('   at Shop.Repository`1.Find(Int32 id)')).toEqual({
      type: 'Repository',
      method: 'Find',
    });
    expect(frameSymbol('System.Exception: boom')).toBe(null);
  });

  it('finds the declaration of a method', () => {
    const source =
      'public class OrderService\n{\n    public void Other() => Place(null);\n\n    public async Task<Order> Place(Order order)\n    {\n    }\n}';
    expect(methodLine(source, 'Place')).toBe(5);
    expect(methodLine(source, 'Missing')).toBe(1);
  });

  it("keeps the user's frames without location", () => {
    const lines = parseTrace(
      'System.Exception: x\n   at Shop.Api.OrdersController.<Create>d__4.MoveNext()\n   at System.Linq.Enumerable.First()',
    );
    expect(lines.map((l) => l.external)).toEqual([false, false, true]);
  });

  it('asks the AI with the frames found', () => {
    const prompt = stackPrompt(
      'System.Exception: boom',
      [{ text: 'at A.B() in x.cs:line 3', path: 'src/A.cs', line: 3 }],
      'Windows',
    );
    expect(prompt).toContain('- src/A.cs:3');
    expect(prompt).toContain('<stacktrace>\nSystem.Exception: boom\n</stacktrace>');
  });
});
