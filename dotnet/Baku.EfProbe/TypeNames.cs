// C# names of CLR types as a developer writes them (`int?`, `List<Order>`, `byte[]`), for the
// model document and the diagram.
namespace Baku.EfProbe;

internal static class TypeNames
{
    private static readonly Dictionary<Type, string> Keywords = new()
    {
        [typeof(bool)] = "bool",
        [typeof(byte)] = "byte",
        [typeof(sbyte)] = "sbyte",
        [typeof(char)] = "char",
        [typeof(short)] = "short",
        [typeof(ushort)] = "ushort",
        [typeof(int)] = "int",
        [typeof(uint)] = "uint",
        [typeof(long)] = "long",
        [typeof(ulong)] = "ulong",
        [typeof(float)] = "float",
        [typeof(double)] = "double",
        [typeof(decimal)] = "decimal",
        [typeof(string)] = "string",
        [typeof(object)] = "object",
    };

    public static string Of(Type type)
    {
        if (Keywords.TryGetValue(type, out var keyword))
            return keyword;
        if (type.IsArray)
            return $"{Of(type.GetElementType()!)}[{new string(',', type.GetArrayRank() - 1)}]";
        var underlying = Nullable.GetUnderlyingType(type);
        if (underlying is not null)
            return $"{Of(underlying)}?";
        var name = type.Name;
        if (type.IsGenericType)
        {
            var tick = name.IndexOf('`', StringComparison.Ordinal);
            if (tick >= 0)
                name = name[..tick];
            return $"{name}<{string.Join(", ", type.GetGenericArguments().Select(Of))}>";
        }
        // A nested type: `Outer.Inner`.
        return type.IsNested && type.DeclaringType is { } outer && !type.IsGenericParameter
            ? $"{Of(outer)}.{name}"
            : name;
    }
}
