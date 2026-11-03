// EF Core model → JSON (ADR 0018, decision 18): entities with their table mapping, inheritance
// and ownership, properties and columns, keys, foreign keys, navigations (skip navigations of
// many-to-many relations included), indexes and complex properties (EF Core 8+). Read through
// `IModel`'s public interfaces by reflection (Meta), so the same code reads EF Core 6 to 10.
// Mirrored by `crates/baku-core/src/ef/model.rs` (camelCase): keep both aligned.
using System.Reflection;
using System.Text.Json;

namespace Baku.EfProbe;

internal static class ModelWriter
{
    /// <summary>Writes a model (an <c>IModel</c>) as a JSON object.</summary>
    public static void Write(Utf8JsonWriter json, object model)
    {
        json.WriteStartObject();
        WriteString(json, "productVersion", Meta.Text(Meta.Call(model, "GetProductVersion")));
        json.WriteStartArray("entities");
        var entities = Meta.Items(Meta.Call(model, "GetEntityTypes"))
            .OrderBy(e => Meta.NameOf(e), StringComparer.Ordinal);
        foreach (var entity in entities)
            WriteEntity(json, entity);
        json.WriteEndArray();
        json.WriteEndObject();
    }

    private static void WriteEntity(Utf8JsonWriter json, object entity)
    {
        var clrType = Meta.Get(entity, "ClrType") as Type;
        json.WriteStartObject();
        WriteString(json, "name", Meta.NameOf(entity));
        WriteString(json, "displayName", Meta.Text(Meta.Call(entity, "DisplayName")));
        WriteString(json, "shortName", Meta.Text(Meta.Call(entity, "ShortName")));
        WriteString(json, "clrType", clrType is null ? null : TypeNames.Of(clrType));
        WriteString(json, "baseType", Meta.NameOf(Meta.Get(entity, "BaseType")));
        if (clrType is { IsAbstract: true })
            json.WriteBoolean("abstract", true);
        if (Meta.Flag(Meta.Get(entity, "HasSharedClrType")))
            json.WriteBoolean("sharedType", true);
        var primary = Meta.Call(entity, "FindPrimaryKey");
        if (primary is null && Meta.Get(entity, "BaseType") is null)
            json.WriteBoolean("keyless", true);
        if (Meta.Flag(Meta.Call(entity, "IsOwned")))
        {
            json.WriteBoolean("owned", true);
            var ownership = Meta.Call(entity, "FindOwnership");
            if (ownership is not null)
            {
                json.WriteStartObject("ownership");
                WriteString(json, "owner", Meta.NameOf(Meta.Get(ownership, "PrincipalEntityType")));
                WriteString(json, "navigation", Meta.NameOf(Meta.Get(ownership, "PrincipalToDependent")));
                if (!Meta.Flag(Meta.Get(ownership, "IsUnique")))
                    json.WriteBoolean("collection", true);
                json.WriteEndObject();
            }
        }
        // Relational mapping (absent without a relational provider: Cosmos, in-memory).
        WriteString(json, "table", Meta.Text(Meta.Call(entity, "GetTableName")));
        WriteString(json, "schema", Meta.Text(Meta.Call(entity, "GetSchema")));
        WriteString(json, "view", Meta.Text(Meta.Call(entity, "GetViewName")));
        WriteString(json, "viewSchema", Meta.Text(Meta.Call(entity, "GetViewSchema")));
        WriteString(json, "sqlQuery", Meta.Text(Meta.Call(entity, "GetSqlQuery")));
        WriteString(json, "mappingStrategy", Meta.Text(Meta.Call(entity, "GetMappingStrategy")));
        WriteString(json, "comment", Meta.Text(Meta.Call(entity, "GetComment")));
        var discriminator = Meta.Call(entity, "FindDiscriminatorProperty");
        if (discriminator is not null)
        {
            WriteString(json, "discriminator", Meta.NameOf(discriminator));
            WriteString(json, "discriminatorValue", Meta.Text(Meta.Call(entity, "GetDiscriminatorValue")));
        }

        // Columns are named in the entity's table (or view): an owned type sharing its owner's
        // table, or a complex property, has prefixed column names there.
        var table = StoreObject(entity, 0) ?? StoreObject(entity, 1);
        json.WriteStartArray("properties");
        foreach (var property in Declared(entity, "Properties"))
            WriteProperty(json, property, table);
        json.WriteEndArray();

        var complex = Declared(entity, "ComplexProperties").ToList();
        if (complex.Count > 0)
        {
            json.WriteStartArray("complexProperties");
            foreach (var property in complex)
                WriteComplex(json, property, table);
            json.WriteEndArray();
        }

        json.WriteStartArray("keys");
        foreach (var key in Declared(entity, "Keys"))
        {
            json.WriteStartObject();
            WriteNames(json, "properties", Meta.Get(key, "Properties"));
            if (Meta.Flag(Meta.Call(key, "IsPrimaryKey")))
                json.WriteBoolean("primary", true);
            WriteString(json, "name", Meta.Text(Meta.Call(key, "GetName")));
            json.WriteEndObject();
        }
        json.WriteEndArray();

        json.WriteStartArray("foreignKeys");
        foreach (var foreignKey in Declared(entity, "ForeignKeys"))
        {
            json.WriteStartObject();
            WriteNames(json, "properties", Meta.Get(foreignKey, "Properties"));
            WriteString(json, "principalEntity", Meta.NameOf(Meta.Get(foreignKey, "PrincipalEntityType")));
            WriteNames(json, "principalKey", Meta.Get(Meta.Get(foreignKey, "PrincipalKey"), "Properties"));
            WriteString(json, "deleteBehavior", Meta.Text(Meta.Get(foreignKey, "DeleteBehavior")));
            if (Meta.Flag(Meta.Get(foreignKey, "IsRequired")))
                json.WriteBoolean("required", true);
            if (Meta.Flag(Meta.Get(foreignKey, "IsUnique")))
                json.WriteBoolean("unique", true);
            if (Meta.Flag(Meta.Get(foreignKey, "IsOwnership")))
                json.WriteBoolean("ownership", true);
            WriteString(json, "dependentToPrincipal", Meta.NameOf(Meta.Get(foreignKey, "DependentToPrincipal")));
            WriteString(json, "principalToDependent", Meta.NameOf(Meta.Get(foreignKey, "PrincipalToDependent")));
            WriteString(json, "name", Meta.Text(Meta.Call(foreignKey, "GetConstraintName")));
            json.WriteEndObject();
        }
        json.WriteEndArray();

        json.WriteStartArray("navigations");
        foreach (var navigation in Declared(entity, "Navigations"))
        {
            json.WriteStartObject();
            WriteString(json, "name", Meta.NameOf(navigation));
            WriteString(json, "target", Meta.NameOf(Meta.Get(navigation, "TargetEntityType")));
            if (Meta.Flag(Meta.Get(navigation, "IsCollection")))
                json.WriteBoolean("collection", true);
            if (Meta.Flag(Meta.Get(navigation, "IsOnDependent")))
                json.WriteBoolean("onDependent", true);
            WriteString(json, "inverse", Meta.NameOf(Meta.Get(navigation, "Inverse")));
            json.WriteEndObject();
        }
        json.WriteEndArray();

        json.WriteStartArray("skipNavigations");
        foreach (var navigation in Declared(entity, "SkipNavigations"))
        {
            json.WriteStartObject();
            WriteString(json, "name", Meta.NameOf(navigation));
            WriteString(json, "target", Meta.NameOf(Meta.Get(navigation, "TargetEntityType")));
            if (Meta.Flag(Meta.Get(navigation, "IsCollection")))
                json.WriteBoolean("collection", true);
            WriteString(json, "joinEntity", Meta.NameOf(Meta.Get(navigation, "JoinEntityType")));
            WriteString(json, "inverse", Meta.NameOf(Meta.Get(navigation, "Inverse")));
            json.WriteEndObject();
        }
        json.WriteEndArray();

        json.WriteStartArray("indexes");
        foreach (var index in Declared(entity, "Indexes"))
        {
            json.WriteStartObject();
            WriteNames(json, "properties", Meta.Get(index, "Properties"));
            if (Meta.Flag(Meta.Get(index, "IsUnique")))
                json.WriteBoolean("unique", true);
            WriteString(json, "name", Meta.Text(Meta.Get(index, "Name")) ?? Meta.Text(Meta.Call(index, "GetDatabaseName")));
            WriteString(json, "filter", Meta.Text(Meta.Call(index, "GetFilter")));
            json.WriteEndObject();
        }
        json.WriteEndArray();
        json.WriteEndObject();
    }

    private static void WriteProperty(Utf8JsonWriter json, object property, object? table = null)
    {
        var clrType = Meta.Get(property, "ClrType") as Type;
        json.WriteStartObject();
        WriteString(json, "name", Meta.NameOf(property));
        WriteString(json, "clrType", clrType is null ? null : TypeNames.Of(clrType));
        // In the table of the entity (a complex property's column is prefixed), else EF Core 6+'s
        // `GetColumnName()`, else EF Core 5's name for it.
        var column = table is null ? null : Meta.Call(property, "GetColumnName", table);
        WriteString(json, "column", Meta.Text(column ?? Meta.Call(property, "GetColumnName") ?? Meta.Call(property, "GetColumnBaseName")));
        WriteString(json, "columnType", Meta.Text(Meta.Call(property, "GetColumnType")));
        if (Meta.Flag(Meta.Get(property, "IsNullable")))
            json.WriteBoolean("nullable", true);
        if (Meta.Flag(Meta.Call(property, "IsPrimaryKey")))
            json.WriteBoolean("primaryKey", true);
        if (Meta.Flag(Meta.Call(property, "IsForeignKey")))
            json.WriteBoolean("foreignKey", true);
        if (Meta.Flag(Meta.Call(property, "IsShadowProperty")))
            json.WriteBoolean("shadow", true);
        if (Meta.Flag(Meta.Get(property, "IsConcurrencyToken")))
            json.WriteBoolean("concurrencyToken", true);
        var generated = Meta.Text(Meta.Get(property, "ValueGenerated"));
        if (generated is not null && generated != "Never")
            WriteString(json, "valueGenerated", generated);
        if (Meta.Call(property, "GetMaxLength") is int maxLength)
            json.WriteNumber("maxLength", maxLength);
        WriteString(json, "defaultValueSql", Meta.Text(Meta.Call(property, "GetDefaultValueSql")));
        WriteString(json, "computedSql", Meta.Text(Meta.Call(property, "GetComputedColumnSql")));
        WriteString(json, "comment", Meta.Text(Meta.Call(property, "GetComment")));
        json.WriteEndObject();
    }

    private static void WriteComplex(Utf8JsonWriter json, object complexProperty, object? table)
    {
        var complexType = Meta.Get(complexProperty, "ComplexType");
        var clrType = Meta.Get(complexType, "ClrType") as Type;
        json.WriteStartObject();
        WriteString(json, "name", Meta.NameOf(complexProperty));
        WriteString(json, "clrType", clrType is null ? null : TypeNames.Of(clrType));
        if (Meta.Flag(Meta.Get(complexProperty, "IsNullable")))
            json.WriteBoolean("nullable", true);
        if (Meta.Flag(Meta.Get(complexProperty, "IsCollection")))
            json.WriteBoolean("collection", true);
        json.WriteStartArray("properties");
        foreach (var property in Meta.Items(Meta.Call(complexType, "GetProperties")))
            WriteProperty(json, property, table);
        json.WriteEndArray();
        json.WriteEndObject();
    }

    /// <summary>
    /// The table (<c>kind</c> 0) or view (1) of an entity type as a <c>StoreObjectIdentifier</c>
    /// (boxed), for the column names that depend on it; <c>null</c> when it has none or the version
    /// cannot tell.
    /// </summary>
    private static object? StoreObject(object entity, int kindValue)
    {
        var identifier = Find("Microsoft.EntityFrameworkCore.Metadata.StoreObjectIdentifier");
        var kind = Find("Microsoft.EntityFrameworkCore.Metadata.StoreObjectType");
        var create = identifier?.GetMethods(BindingFlags.Public | BindingFlags.Static).FirstOrDefault(m =>
            m.Name == "Create" && m.GetParameters() is [var first, var second]
            && first.ParameterType.IsInstanceOfType(entity) && second.ParameterType == kind);
        try
        {
            return create?.Invoke(null, [entity, Enum.ToObject(kind!, kindValue)]);
        }
        catch (TargetInvocationException)
        {
            return null;
        }
    }

    private static Type? Find(string name) =>
        AppDomain.CurrentDomain.GetAssemblies().Select(a => a.GetType(name)).FirstOrDefault(t => t is not null);

    /// <summary>
    /// Members declared on an entity type (<c>GetDeclaredProperties</c>…), so that a derived type
    /// shows its own members under its base, as a class diagram does; all of them when the
    /// version has no declared variant.
    /// </summary>
    private static IEnumerable<object> Declared(object entity, string what) =>
        Meta.Items(Meta.Call(entity, $"GetDeclared{what}") ?? Meta.Call(entity, $"Get{what}"));

    private static void WriteNames(Utf8JsonWriter json, string name, object? items)
    {
        json.WriteStartArray(name);
        foreach (var item in Meta.Items(items))
            json.WriteStringValue(Meta.NameOf(item));
        json.WriteEndArray();
    }

    private static void WriteString(Utf8JsonWriter json, string name, string? value)
    {
        if (value is not null)
            json.WriteString(name, value);
    }
}
