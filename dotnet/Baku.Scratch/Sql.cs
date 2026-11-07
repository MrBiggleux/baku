// The SQL console: a query run through the application's own ADO.NET provider (the one its
// DbContext uses, or the provider of a connection string: SQL Server, PostgreSQL, SQLite,
// MySQL), so the connection works exactly as in the application (LocalDB, integrated security,
// its certificates). Each result set is sent as a grid (Dumper's `l` node with `cols` and
// `rows`), at most 5 000 rows each.
using System.Buffers;
using System.Data.Common;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Baku.Scratch;

internal static class Sql
{
    public const int MaxRows = 5000;

    /// <summary>Provider factories by Baku's provider id, the first one loadable wins.</summary>
    private static readonly Dictionary<string, string[]> Factories = new(StringComparer.OrdinalIgnoreCase)
    {
        ["sqlserver"] = ["Microsoft.Data.SqlClient.SqlClientFactory, Microsoft.Data.SqlClient", "System.Data.SqlClient.SqlClientFactory, System.Data.SqlClient"],
        ["postgres"] = ["Npgsql.NpgsqlFactory, Npgsql"],
        ["sqlite"] = ["Microsoft.Data.Sqlite.SqliteFactory, Microsoft.Data.Sqlite", "System.Data.SQLite.SQLiteFactory, System.Data.SQLite"],
        ["mysql"] = ["MySqlConnector.MySqlConnectorFactory, MySqlConnector", "MySql.Data.MySqlClient.MySqlClientFactory, MySql.Data"],
    };

    /// <summary>The connection of an EF Core context (`Database.GetDbConnection()`), or of an EF6 one.</summary>
    public static DbConnection ConnectionOf(object context)
    {
        var database = Baku.EfProbe.Meta.Get(context, "Database")
            ?? throw new InvalidOperationException("The context has no Database.");
        if (Baku.EfProbe.Meta.Get(database, "Connection") is DbConnection ef6)
            return ef6;
        var relational = AppDomain.CurrentDomain.GetAssemblies()
            .Select(a => a.GetType("Microsoft.EntityFrameworkCore.RelationalDatabaseFacadeExtensions"))
            .FirstOrDefault(t => t is not null)
            ?? Baku.EfProbe.Contexts.Load("Microsoft.EntityFrameworkCore.Relational")
                ?.GetType("Microsoft.EntityFrameworkCore.RelationalDatabaseFacadeExtensions")
            ?? throw new InvalidOperationException("The context's provider is not relational: it has no SQL connection.");
        var method = relational.GetMethod("GetDbConnection", BindingFlags.Public | BindingFlags.Static)!;
        return (DbConnection)method.Invoke(null, [database])!;
    }

    /// <summary>A connection of the provider (its factory must be in the application).</summary>
    public static DbConnection Open(string provider, string connectionString)
    {
        if (!Factories.TryGetValue(provider, out var names))
            throw new InvalidOperationException($"Unknown provider '{provider}'.");
        foreach (var name in names)
        {
            var type = Type.GetType(name, throwOnError: false);
            if (type?.GetField("Instance", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is DbProviderFactory factory)
            {
                var connection = factory.CreateConnection()!;
                connection.ConnectionString = connectionString;
                return connection;
            }
        }
        throw new InvalidOperationException(
            $"The application does not reference the {provider} provider ({string.Join(" or ", names.Select(n => n.Split(", ")[1]))}).");
    }

    /// <summary>Runs the query; each result set is sent through `dump` (title: its number).</summary>
    public static async Task<(int Sets, int RecordsAffected)> ExecuteAsync(
        DbConnection connection,
        string query,
        Action<object?, string?> dump)
    {
        if (string.IsNullOrWhiteSpace(query))
            throw new InvalidOperationException("The query is empty.");
        if (connection.State != System.Data.ConnectionState.Open)
            await connection.OpenAsync().ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = query;
        command.CommandTimeout = 120;
        await using var reader = await command.ExecuteReaderAsync().ConfigureAwait(false);
        var sets = 0;
        do
        {
            if (reader.FieldCount == 0)
                continue;
            sets++;
            dump(new ResultSet(reader), null);
        }
        while (await reader.NextResultAsync().ConfigureAwait(false));
        return (sets, reader.RecordsAffected);
    }

    /// <summary>A result set, written by <see cref="Write"/> instead of the Dumper's reflection.</summary>
    internal sealed class ResultSet(DbDataReader reader)
    {
        public void Write(Utf8JsonWriter json)
        {
            json.WriteStartObject();
            json.WriteString("k", "l");
            json.WriteString("t", "ResultSet");
            json.WriteStartArray("cols");
            for (var i = 0; i < reader.FieldCount; i++)
                json.WriteStringValue(reader.GetName(i));
            json.WriteEndArray();
            json.WriteStartArray("colTypes");
            for (var i = 0; i < reader.FieldCount; i++)
                json.WriteStringValue(reader.GetDataTypeName(i));
            json.WriteEndArray();
            json.WriteStartArray("rows");
            var count = 0;
            var more = false;
            while (reader.Read())
            {
                if (count == MaxRows)
                {
                    more = true;
                    // The rest is read to reach the next result set.
                    continue;
                }
                count++;
                json.WriteStartArray();
                for (var i = 0; i < reader.FieldCount; i++)
                {
                    var value = reader.IsDBNull(i) ? null : reader.GetValue(i);
                    json.WriteStartObject();
                    if (value is null)
                    {
                        json.WriteString("k", "null");
                    }
                    else
                    {
                        json.WriteString("k", "s");
                        json.WriteString("t", value.GetType().Name);
                        json.WriteString("v", Dumper.Scalar(value) ?? Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture));
                    }
                    json.WriteEndObject();
                }
                json.WriteEndArray();
            }
            json.WriteEndArray();
            json.WriteNumber("count", count);
            if (more)
                json.WriteBoolean("more", true);
            json.WriteEndObject();
        }
    }
}
