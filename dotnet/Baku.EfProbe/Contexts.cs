// Finding and creating the DbContexts of an application the way the EF tools do (ADR 0018,
// decision 18). EF Core: `DbContextActivator` of the application's
// Microsoft.EntityFrameworkCore.Design (design-time factory, then the application's host builder
// or minimal hosting, then a parameterless constructor, as `dotnet ef`); without that package,
// the design-time factory or a parameterless constructor directly. EF6: `IDbContextFactory<T>`
// or a parameterless constructor, as `ef6`.
using System.Reflection;

namespace Baku.EfProbe;

/// <summary>Which Entity Framework an application uses.</summary>
internal enum EfKind
{
    Core,
    Ef6,
}

/// <summary>A DbContext type found in the application, and how it is created.</summary>
internal sealed record ContextType(Type Type, Type? Factory);

/// <summary>An error to report as the reason a context could not be read.</summary>
internal sealed class ProbeException(string message) : Exception(message);

internal sealed class Contexts
{
    private readonly Assembly target;
    private readonly Assembly startup;
    private readonly Reporter reporter;

    public Contexts(EfKind kind, Assembly ef, Assembly target, Assembly startup, Reporter reporter)
    {
        Kind = kind;
        Ef = ef;
        this.target = target;
        this.startup = startup;
        this.reporter = reporter;
    }

    public EfKind Kind { get; }

    /// <summary><c>Microsoft.EntityFrameworkCore</c> or <c>EntityFramework</c>.</summary>
    public Assembly Ef { get; }

    private Type DbContext => Ef.GetType(Kind == EfKind.Core
        ? "Microsoft.EntityFrameworkCore.DbContext"
        : "System.Data.Entity.DbContext", throwOnError: true)!;

    private Type FactoryInterface => Ef.GetType(Kind == EfKind.Core
        ? "Microsoft.EntityFrameworkCore.Design.IDesignTimeDbContextFactory`1"
        : "System.Data.Entity.Infrastructure.IDbContextFactory`1", throwOnError: true)!;

    /// <summary>
    /// Concrete DbContext types of the target and startup assemblies (Identity's base contexts
    /// and other library contexts excluded), with their design-time factory, by full name.
    /// </summary>
    public List<ContextType> Find()
    {
        var dbContext = DbContext;
        var factory = FactoryInterface;
        var assemblies = new[] { target, startup }.Distinct().ToList();
        var types = assemblies.SelectMany(Meta.Types).ToList();
        var factories = new Dictionary<Type, Type>();
        foreach (var type in types.Where(t => t is { IsClass: true, IsAbstract: false }))
        {
            foreach (var face in type.GetInterfaces())
            {
                if (face.IsGenericType && face.GetGenericTypeDefinition() == factory)
                    factories.TryAdd(face.GetGenericArguments()[0], type);
            }
        }
        return types
            .Where(t => t is { IsClass: true, IsAbstract: false, IsGenericTypeDefinition: false } && dbContext.IsAssignableFrom(t) && t != dbContext)
            .Select(t => new ContextType(t, factories.GetValueOrDefault(t)))
            .OrderBy(c => c.Type.Name, StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>Creates a context; the caller disposes it.</summary>
    public object Create(ContextType context, string[] args) =>
        Kind == EfKind.Core ? CreateCore(context, args) : CreateEf6(context);

    private object CreateCore(ContextType context, string[] args)
    {
        var design = Load("Microsoft.EntityFrameworkCore.Design");
        var activator = design?.GetType("Microsoft.EntityFrameworkCore.Design.DbContextActivator");
        if (activator is not null)
        {
            var handler = ReportHandler(design!);
            // The overload with the most parameters this version has: (Type, Assembly,
            // IOperationReportHandler, string[]) since EF Core 5.
            foreach (var method in activator.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .Where(m => m.Name == "CreateInstance")
                .OrderByDescending(m => m.GetParameters().Length))
            {
                var values = new List<object?>();
                foreach (var parameter in method.GetParameters())
                {
                    var type = parameter.ParameterType;
                    values.Add(type == typeof(Type) ? context.Type
                        : type == typeof(Assembly) ? startup
                        : type == typeof(string[]) ? args
                        : type.Name == "IOperationReportHandler" ? handler
                        : parameter.HasDefaultValue ? parameter.DefaultValue
                        : Missing.Value);
                }
                if (values.Contains(Missing.Value))
                    continue;
                return Invoke(() => method.Invoke(null, [.. values]))
                    ?? throw new ProbeException($"DbContextActivator returned no {context.Type.Name}.");
            }
        }
        reporter.Verbose("Microsoft.EntityFrameworkCore.Design is not referenced: the context is created without it.");
        if (context.Factory is not null)
        {
            var factory = Activator.CreateInstance(context.Factory)!;
            var create = context.Factory.GetInterfaces()
                .First(i => i.IsGenericType && i.GetGenericArguments()[0] == context.Type)
                .GetMethod("CreateDbContext")!;
            return Invoke(() => create.Invoke(factory, [args]))!;
        }
        if (context.Type.GetConstructor(Type.EmptyTypes) is not null)
            return Invoke(() => Activator.CreateInstance(context.Type))!;
        throw new ProbeException(
            $"{context.Type.Name} has no design-time factory nor parameterless constructor, and the startup project does not reference Microsoft.EntityFrameworkCore.Design (needed to create it from the application's host).");
    }

    private static object CreateEf6(ContextType context)
    {
        if (context.Factory is not null)
        {
            var factory = Activator.CreateInstance(context.Factory)!;
            var create = context.Factory.GetInterfaces()
                .First(i => i.IsGenericType && i.GetGenericArguments()[0] == context.Type)
                .GetMethod("Create")!;
            return Invoke(() => create.Invoke(factory, []))!;
        }
        if (context.Type.GetConstructor(Type.EmptyTypes) is not null)
            return Invoke(() => Activator.CreateInstance(context.Type))!;
        throw new ProbeException($"{context.Type.Name} has no IDbContextFactory<{context.Type.Name}> nor parameterless constructor.");
    }

    /// <summary>
    /// The model to read: EF Core 6+'s design-time model (every annotation, as the tools see it)
    /// when the context exposes it, else <c>DbContext.Model</c>.
    /// </summary>
    public static object Model(object context)
    {
        var services = context.GetType().GetInterfaces()
            .FirstOrDefault(i => i.IsGenericType && i.Name == "IInfrastructure`1" && i.GetGenericArguments()[0] == typeof(IServiceProvider));
        if (services?.GetProperty("Instance")?.GetValue(context) is IServiceProvider provider)
        {
            var designTime = AppDomain.CurrentDomain.GetAssemblies()
                .Select(a => a.GetType("Microsoft.EntityFrameworkCore.Metadata.IDesignTimeModel"))
                .FirstOrDefault(t => t is not null);
            if (designTime is not null)
            {
                try
                {
                    if (Meta.Get(provider.GetService(designTime), "Model") is { } model)
                        return model;
                }
                catch (InvalidOperationException)
                {
                    // Not registered (EF Core 5): the runtime model below.
                }
            }
        }
        return Meta.Get(context, "Model") ?? throw new ProbeException("The context has no model.");
    }

    /// <summary>The provider of a context (`Microsoft.EntityFrameworkCore.Sqlite`).</summary>
    public static string? Provider(object context) => Meta.Text(Meta.Get(Meta.Get(context, "Database"), "ProviderName"));

    private object? ReportHandler(Assembly design)
    {
        var type = design.GetType("Microsoft.EntityFrameworkCore.Design.OperationReportHandler");
        var constructor = type?.GetConstructors().OrderByDescending(c => c.GetParameters().Length).FirstOrDefault();
        if (constructor is null)
            return null;
        Action<string>[] actions = [reporter.Error, reporter.Warning, reporter.Info, reporter.Verbose];
        var values = constructor.GetParameters()
            .Select((p, i) => p.ParameterType == typeof(Action<string>) && i < actions.Length ? (object?)actions[i] : null)
            .ToArray();
        return constructor.Invoke(values);
    }

    /// <summary>An assembly of the application by name, or <c>null</c> when it has none.</summary>
    public static Assembly? Load(string name)
    {
        try
        {
            return Assembly.Load(new AssemblyName(name));
        }
        catch (FileNotFoundException)
        {
            return null;
        }
        catch (FileLoadException)
        {
            return null;
        }
    }

    /// <summary>Runs reflected code, reporting the application's own exception.</summary>
    private static object? Invoke(Func<object?> call)
    {
        try
        {
            return call();
        }
        catch (TargetInvocationException e) when (e.InnerException is not null)
        {
            throw new ProbeException(Describe(e.InnerException));
        }
    }

    /// <summary>The message of an exception and of its inner exceptions.</summary>
    public static string Describe(Exception e)
    {
        var parts = new List<string>();
        for (Exception? at = e; at is not null; at = at.InnerException)
        {
            if (at is TargetInvocationException)
                continue;
            parts.Add($"{at.GetType().Name}: {at.Message}");
        }
        return string.Join(" ---> ", parts);
    }
}
