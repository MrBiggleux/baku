import { describe, expect, it } from 'vitest';
import { fileToRename, topLevelTypes, typeToRename } from './csharpTypes';

const ORDER = `// Order.cs: class Fake { }
#region Usings
using System;
#endregion

namespace Contoso.Shop.Domain.Orders
{
    /// <summary>An order with its "lines".</summary>
    public sealed partial class Order<TLine> : IEntity where TLine : class
    {
        private const string Note = "class Inner { }";
        private readonly string _path = @"C:\\temp\\""quoted""";
        private char _brace = '{';

        public class Line { }
        private enum State { Open, Closed }
    }
}
`;

describe('top-level C# types', () => {
  it('finds the types outside any other type, skipping comments and strings', () => {
    const types = topLevelTypes(ORDER);
    expect(types.map((t) => [t.kind, t.name])).toEqual([['class', 'Order']]);
    expect(ORDER.slice(types[0].offset, types[0].offset + 5)).toBe('Order');
  });

  it('reads file-scoped namespaces, records and several types', () => {
    const text = `namespace A.B;

public record struct Money(decimal Amount, string Currency);
public interface IClock { DateTime Now { get; } }
internal delegate void Tick(int n);
`;
    expect(topLevelTypes(text).map((t) => [t.kind, t.name])).toEqual([
      ['record', 'Money'],
      ['interface', 'IClock'],
      ['delegate', ''],
    ]);
    const raw = 'class A { string s = """\n  class B { }\n  """; }\nenum C { }';
    expect(topLevelTypes(raw).map((t) => t.name)).toEqual(['A', 'C']);
  });

  it('offers to rename the type with its file, and the file with its type', () => {
    expect(typeToRename('Order.cs', 'PurchaseOrder.cs', ORDER)).toMatchObject({
      from: 'Order',
      to: 'PurchaseOrder',
    });
    // Not when the file declares other types, another name, or the new name is no identifier.
    expect(typeToRename('Order.cs', 'Purchase.cs', 'class Order {} class Other {}')).toBeNull();
    expect(typeToRename('Orders.cs', 'Purchase.cs', ORDER)).toBeNull();
    expect(typeToRename('Order.cs', 'Purchase Order.cs', ORDER)).toBeNull();
    expect(typeToRename('Order.cs', 'Order.txt', ORDER)).toBeNull();
    expect(fileToRename('Order.cs', 'Order', 'PurchaseOrder', 'class PurchaseOrder { }')).toBe(
      'PurchaseOrder.cs',
    );
    expect(
      fileToRename('Orders.cs', 'Order', 'PurchaseOrder', 'class PurchaseOrder { }'),
    ).toBeNull();
    expect(
      fileToRename('Order.cs', 'Order', 'PurchaseOrder', 'class PurchaseOrder { } class X { }'),
    ).toBeNull();
  });
});
