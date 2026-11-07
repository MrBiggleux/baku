// `.Dump()` of the scratches, as LINQPad shows values: an object as a table of its properties,
// a sequence of objects as a grid (one column per property), nested values in their cell, an
// Entity Framework query with its SQL (`ToQueryString`). Written as a tree of nodes in JSON,
// drawn by Baku (components/scratch/DumpView.tsx):
//
//   { "k": "null" }                                   null
//   { "k": "s", "t": type, "v": text }                scalar (number, text, date, enum…)
//   { "k": "o", "t": type, "props": [{ "n", "v" }] }  object
//   { "k": "l", "t": type, "count", "more"?, "cols"?: [names], "rows"?: [[node]],
//     "items"?: [node], "sql"? }                      sequence: a grid, or a list of values
//   { "k": "x", "t": type, "message", "stack" }       exception
//   { "k": "cycle" | "deep", "t": type }              already shown above / too deep
//
// Bounded: 1 000 rows per sequence (`more`: there were others), depth 6, 60 000 nodes per dump.
using System.Collections;
using System.Globalization;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text.Json;

namespace Baku.Scratch;

internal sealed class Dumper
{
    public const int MaxRows = 1000;
    private const int MaxDepth = 6;
    private const int MaxNodes = 60_000;

    private readonly Utf8JsonWriter json;
    private readonly HashSet<object> path = new(ReferenceEqualityComparer.Instance);
    private int nodes;

    public Dumper(Utf8JsonWriter json) => this.json = json;

    /// <summary>The SQL of an Entity Framework query, through `ToQueryString` when EF Core is loaded.</summary>
    public static Func<IQueryable, string?> QuerySql { get; set; } = FindQuerySql();

    public void Write(object? value, int depth = 0)
    {
        nodes++;
        if (value is null)
        {
            json.WriteStartObject();
            json.WriteString("k", "null");
            json.WriteEndObject();
            return;
        }
        if (value is Sql.ResultSet set)
        {
            set.Write(json);
            return;
        }
        var type = value.GetType();
        if (Scalar(value) is { } text)
        {
            json.WriteStartObject();
            json.WriteString("k", "s");
            json.WriteString("t", TypeName(type));
            json.WriteString("v", text);
            json.WriteEndObject();
            return;
        }
        if (value is Exception exception)
        {
            WriteException(exception);
            return;
        }
        if (depth >= MaxDepth || nodes > MaxNodes || path.Contains(value))
        {
            json.WriteStartObject();
            json.WriteString("k", path.Contains(value) ? "cycle" : "deep");
            json.WriteString("t", TypeName(type));
            json.WriteEndObject();
            return;
        }
        path.Add(value);
        try
        {
            if (value is IDictionary dictionary)
                WriteDictionary(dictionary, depth);
            else if (value is IEnumerable sequence)
                WriteSequence(sequence, type, depth);
            else
                WriteObject(value, type, depth);
        }
        finally
        {
            path.Remove(value);
        }
    }

    public void WriteException(Exception exception)
    {
        if (exception is TargetInvocationException { InnerException: { } inner })
            exception = inner;
        json.WriteStartObject();
        json.WriteString("k", "x");
        json.WriteString("t", TypeName(exception.GetType()));
        json.WriteString("message", exception.Message);
        json.WriteString("stack", exception.ToString());
        json.WriteEndObject();
    }

    private void WriteObject(object value, Type type, int depth)
    {
        json.WriteStartObject();
        json.WriteString("k", "o");
        json.WriteString("t", TypeName(type));
        json.WriteStartArray("props");
        foreach (var member in Members(type))
        {
            json.WriteStartObject();
            json.WriteString("n", member.Name);
            json.WritePropertyName("v");
            WriteMember(value, member, depth + 1);
            json.WriteEndObject();
        }
        json.WriteEndArray();
        json.WriteEndObject();
    }

    private void WriteDictionary(IDictionary dictionary, int depth)
    {
        json.WriteStartObject();
        json.WriteString("k", "o");
        json.WriteString("t", TypeName(dictionary.GetType()));
        json.WriteStartArray("props");
        var count = 0;
        foreach (DictionaryEntry entry in dictionary)
        {
            if (count++ == MaxRows)
                break;
            json.WriteStartObject();
            json.WriteString("n", Convert.ToString(entry.Key, CultureInfo.InvariantCulture) ?? "");
            json.WritePropertyName("v");
            Write(entry.Value, depth + 1);
            json.WriteEndObject();
        }
        json.WriteEndArray();
        json.WriteEndObject();
    }

    private void WriteSequence(IEnumerable sequence, Type type, int depth)
    {
        string? sql = null;
        if (sequence is IQueryable query)
        {
            try
            {
                sql = QuerySql(query);
            }
            catch (Exception e) when (e is InvalidOperationException or NotSupportedException or TargetInvocationException)
            {
                // Not an EF query, or one EF cannot translate alone: the rows still show.
            }
        }
        // Enumerated once, bounded: a query runs here (an IQueryable of EF).
        var rows = new List<object?>();
        var more = false;
        foreach (var item in sequence)
        {
            if (rows.Count == MaxRows)
            {
                more = true;
                break;
            }
            rows.Add(item);
        }

        json.WriteStartObject();
        json.WriteString("k", "l");
        json.WriteString("t", TypeName(type));
        json.WriteNumber("count", rows.Count);
        if (more)
            json.WriteBoolean("more", true);
        if (sql is not null)
            json.WriteString("sql", sql);

        // Objects of one shape: a grid with a column per member, as LINQPad.
        var shapes = rows.Where(r => r is not null).Select(r => r!.GetType()).Distinct().ToList();
        var grid = shapes.Count > 0
            && rows.All(r => r is null || (Scalar(r) is null && r is not IEnumerable && r is not Exception))
            && shapes.Select(s => Element(s)).Distinct().Count() == 1;
        if (grid)
        {
            var columns = Members(Element(shapes[0])).ToList();
            json.WriteStartArray("cols");
            foreach (var column in columns)
                json.WriteStringValue(column.Name);
            json.WriteEndArray();
            json.WriteStartArray("rows");
            foreach (var row in rows)
            {
                json.WriteStartArray();
                foreach (var column in columns)
                {
                    if (row is null)
                        Write(null);
                    else
                        WriteMember(row, column, depth + 1);
                }
                json.WriteEndArray();
            }
            json.WriteEndArray();
        }
        else
        {
            json.WriteStartArray("items");
            foreach (var row in rows)
                Write(row, depth + 1);
            json.WriteEndArray();
        }
        json.WriteEndObject();
    }

    private void WriteMember(object owner, MemberInfo member, int depth)
    {
        object? value;
        try
        {
            value = member is PropertyInfo property ? property.GetValue(owner) : ((FieldInfo)member).GetValue(owner);
        }
        catch (Exception e) when (e is TargetInvocationException or InvalidOperationException or NotSupportedException)
        {
            WriteException(e);
            return;
        }
        Write(value, depth);
    }

    /// <summary>A proxy of Entity Framework (`Castle.Proxies.OrderProxy`) shown as its entity.</summary>
    private static Type Element(Type type) =>
        type.Namespace == "Castle.Proxies" && type.BaseType is { } entity ? entity : type;

    /// <summary>Public instance properties (no indexer) and fields, in declaration order.</summary>
    internal static IEnumerable<MemberInfo> Members(Type type)
    {
        type = Element(type);
        var properties = type.GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Where(p => p.CanRead && p.GetIndexParameters().Length == 0 && p.GetMethod is { IsPublic: true })
            .Where(p => !p.PropertyType.IsByRefLike && !p.PropertyType.IsPointer)
            .Cast<MemberInfo>();
        var fields = type.GetFields(BindingFlags.Public | BindingFlags.Instance).Cast<MemberInfo>();
        return properties.Concat(fields).OrderBy(m => m.MetadataToken);
    }

    /// <summary>The text of a value shown as one cell, `null` for an object or a sequence.</summary>
    internal static string? Scalar(object value) => value switch
    {
        string s => s,
        char c => c.ToString(),
        bool b => b ? "True" : "False",
        DateTime d => d.ToString(d.TimeOfDay == TimeSpan.Zero ? "yyyy-MM-dd" : "yyyy-MM-dd HH:mm:ss.FFFFFFF", CultureInfo.InvariantCulture),
        DateTimeOffset d => d.ToString("yyyy-MM-dd HH:mm:ss.FFFFFFF zzz", CultureInfo.InvariantCulture),
        DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        TimeOnly t => t.ToString("HH:mm:ss.FFFFFFF", CultureInfo.InvariantCulture),
        TimeSpan t => t.ToString("c", CultureInfo.InvariantCulture),
        Enum e => e.ToString(),
        Guid g => g.ToString(),
        Uri u => u.ToString(),
        Type t => TypeName(t),
        byte[] bytes => bytes.Length <= 64 ? "0x" + Convert.ToHexString(bytes) : $"byte[{bytes.Length}]",
        IFormattable f when value.GetType().IsPrimitive || value is decimal || value is Half || value is Int128 || value is UInt128
            => f.ToString(null, CultureInfo.InvariantCulture),
        System.Text.Json.Nodes.JsonNode node => node.ToJsonString(),
        _ => null,
    };

    /// <summary>`List<Order>`, `IQueryable<Order>`, `{ Id, Total }` for an anonymous type.</summary>
    internal static string TypeName(Type type)
    {
        type = Element(type);
        if (Attribute.IsDefined(type, typeof(CompilerGeneratedAttribute)) && type.Name.Contains("AnonymousType", StringComparison.Ordinal))
            return "{ " + string.Join(", ", Members(type).Select(m => m.Name)) + " }";
        if (type.IsArray)
            return TypeName(type.GetElementType()!) + "[]";
        if (Nullable.GetUnderlyingType(type) is { } underlying)
            return TypeName(underlying) + "?";
        if (!type.IsGenericType)
            return type.Name;
        var name = type.Name;
        var tick = name.IndexOf('`', StringComparison.Ordinal);
        if (tick > 0)
            name = name[..tick];
        // EF's internal query types: what they hold.
        if (type.GetInterfaces().Any(i => i.IsGenericType && i.GetGenericTypeDefinition() == typeof(IQueryable<>))
            && type.Namespace?.StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) == true)
            name = "IQueryable";
        return $"{name}<{string.Join(", ", type.GetGenericArguments().Select(TypeName))}>";
    }

    private static Func<IQueryable, string?> FindQuerySql() => query =>
    {
        var extensions = AppDomain.CurrentDomain.GetAssemblies()
            .FirstOrDefault(a => a.GetName().Name == "Microsoft.EntityFrameworkCore")
            ?.GetType("Microsoft.EntityFrameworkCore.EntityFrameworkQueryableExtensions");
        var method = extensions?.GetMethod("ToQueryString", [typeof(IQueryable)]);
        return method?.Invoke(null, [query]) as string;
    };
}

/// <summary>`.Dump()` of the scratches: shows a value in the results and returns it.</summary>
public static class DumpExtensions
{
    /// <summary>Shows the value in the results (a grid for a sequence of objects), and returns it.</summary>
    public static T Dump<T>(this T value, string? title = null)
    {
        Kernel.Dump(value, title);
        return value;
    }
}

/// <summary>What a scratch sees besides its code: the DbContext of the run, if one was chosen.</summary>
public sealed class ScratchGlobals
{
    /// <summary>The context created for the run (typed by the prologue as `db`).</summary>
#pragma warning disable CA1707 // Hidden from completion by its name.
    public object? __BakuContext { get; init; }
#pragma warning restore CA1707
}
