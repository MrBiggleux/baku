// Reflection over Entity Framework's public metadata API (ADR 0018, decision 18). The probe
// references no EF assembly: a member is looked up by name on the object's type, then on its
// interfaces (explicit implementations and default interface methods, EF Core 6+), then among the
// extension methods of the loaded EF assemblies (`GetTableName`, `GetColumnType`…). A member
// missing in a version, or one that throws (an annotation absent from a runtime model), reads as
// `null`: the writer leaves the field out.
using System.Collections;
using System.Collections.Concurrent;
using System.Reflection;
using System.Runtime.CompilerServices;

namespace Baku.EfProbe;

internal static class Meta
{
    private const BindingFlags Instance = BindingFlags.Public | BindingFlags.Instance;

    private static readonly ConcurrentDictionary<(Type, string), PropertyInfo?> Properties = new();
    private static readonly ConcurrentDictionary<(Type, string, int), MethodInfo?> Methods = new();
    private static readonly object ExtensionLock = new();
    private static List<MethodInfo>? extensions;
    private static int extensionAssemblies;

    /// <summary>Value of a property (on the type or one of its interfaces), or <c>null</c>.</summary>
    public static object? Get(object? target, string name)
    {
        if (target is null)
            return null;
        var property = Properties.GetOrAdd((target.GetType(), name), static key => FindProperty(key.Item1, key.Item2));
        if (property is null)
            return null;
        try
        {
            return property.GetValue(target);
        }
        catch (TargetInvocationException)
        {
            return null;
        }
    }

    /// <summary>
    /// Result of a method without type arguments: an instance or interface method of the object,
    /// else an extension method of a loaded EF assembly taking it first; <c>null</c> when there is
    /// none or when it throws.
    /// </summary>
    public static object? Call(object? target, string name, params object?[] args)
    {
        if (target is null)
            return null;
        var type = target.GetType();
        var method = Methods.GetOrAdd((type, name, args.Length), static key => FindMethod(key.Item1, key.Item2, key.Item3));
        if (method is null)
            return null;
        try
        {
            return method.IsStatic
                ? method.Invoke(null, [target, .. args])
                : method.Invoke(target, args);
        }
        catch (TargetInvocationException)
        {
            return null;
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    /// <summary>The items of a sequence (none for <c>null</c> or a value that is not one).</summary>
    public static IEnumerable<object> Items(object? value) =>
        value is IEnumerable items and not string ? items.Cast<object?>().Where(i => i is not null).Cast<object>() : [];

    public static string? Text(object? value) => value switch
    {
        null => null,
        string s => s,
        Type t => t.FullName ?? t.Name,
        _ => value.ToString(),
    };

    public static bool Flag(object? value) => value is true;

    /// <summary>Name of a metadata object (<c>Name</c> property).</summary>
    public static string? NameOf(object? value) => Text(Get(value, "Name"));

    private static PropertyInfo? FindProperty(Type type, string name)
    {
        var own = type.GetProperties(Instance).Where(p => p.Name == name && p.GetIndexParameters().Length == 0).ToList();
        if (own.Count > 0)
            return own[0];
        foreach (var face in type.GetInterfaces())
        {
            var property = face.GetProperty(name, Instance);
            if (property is not null && property.GetIndexParameters().Length == 0)
                return property;
        }
        return null;
    }

    private static MethodInfo? FindMethod(Type type, string name, int count)
    {
        static bool Fits(MethodInfo m, string name, int count) =>
            m.Name == name && !m.IsGenericMethodDefinition && m.GetParameters().Length == count;
        var own = type.GetMethods(Instance).FirstOrDefault(m => Fits(m, name, count));
        if (own is not null)
            return own;
        foreach (var face in type.GetInterfaces())
        {
            var method = face.GetMethods(Instance).FirstOrDefault(m => Fits(m, name, count));
            if (method is not null)
                return method;
        }
        // Extension methods: the most specific first parameter wins (`IProperty` over
        // `IReadOnlyProperty`), the first of equals otherwise.
        MethodInfo? best = null;
        foreach (var method in Extensions())
        {
            if (method.Name != name)
                continue;
            var parameters = method.GetParameters();
            if (parameters.Length != count + 1 || !parameters[0].ParameterType.IsAssignableFrom(type))
                continue;
            if (best is null || best.GetParameters()[0].ParameterType.IsAssignableFrom(parameters[0].ParameterType))
                best = method;
        }
        return best;
    }

    /// <summary>
    /// Extension methods of the EF assemblies loaded so far (core, relational, provider, design):
    /// listed again when more of them are loaded.
    /// </summary>
    private static List<MethodInfo> Extensions()
    {
        lock (ExtensionLock)
        {
            var assemblies = AppDomain.CurrentDomain.GetAssemblies()
                .Where(a => a.GetName().Name is { } n && (n.StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) || n == "EntityFramework"))
                .ToList();
            if (extensions is not null && assemblies.Count == extensionAssemblies)
                return extensions;
            extensionAssemblies = assemblies.Count;
            extensions = assemblies
                .SelectMany(Types)
                .Where(t => t.IsAbstract && t.IsSealed && t.IsDefined(typeof(ExtensionAttribute), false))
                .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.Static))
                .Where(m => !m.IsGenericMethodDefinition && m.IsDefined(typeof(ExtensionAttribute), false))
                .ToList();
            // A newly loaded assembly may hold a better match than a method found earlier.
            Methods.Clear();
            return extensions;
        }
    }

    /// <summary>Types of an assembly, those that could be loaded when some cannot.</summary>
    public static IEnumerable<Type> Types(Assembly assembly)
    {
        try
        {
            return assembly.GetTypes();
        }
        catch (ReflectionTypeLoadException e)
        {
            return e.Types.Where(t => t is not null).Cast<Type>();
        }
    }
}
