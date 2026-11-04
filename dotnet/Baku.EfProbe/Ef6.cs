// EF6 6.4 and later, code first (ADR 0018, decision 18): the model of a context as an EDMX
// document, by `System.Data.Entity.Infrastructure.EdmxWriter.WriteEdmx(DbContext, XmlWriter)`.
// Baku reads it with the same EDMX reader as an `.edmx` file of the workspace. EF6 asks the
// provider for its manifest token: with SQL Server, that may open a connection to the database.
using System.Reflection;
using System.Text;
using System.Xml;

namespace Baku.EfProbe;

internal static class Ef6
{
    public static string WriteEdmx(Assembly ef, object context)
    {
        var writer = ef.GetType("System.Data.Entity.Infrastructure.EdmxWriter")
            ?.GetMethods(BindingFlags.Public | BindingFlags.Static)
            .FirstOrDefault(m => m.Name == "WriteEdmx" && m.GetParameters() is [{ ParameterType.Name: "DbContext" }, _])
            ?? throw new ProbeException("This EntityFramework version has no EdmxWriter.");
        var text = new StringBuilder();
        using (var xml = XmlWriter.Create(text, new XmlWriterSettings { Indent = true }))
        {
            try
            {
                writer.Invoke(null, [context, xml]);
            }
            catch (TargetInvocationException e) when (e.InnerException is not null)
            {
                throw new ProbeException(Contexts.Describe(e.InnerException));
            }
        }
        return text.ToString();
    }
}
