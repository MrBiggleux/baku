// The probe's model writer and context discovery on a model EF Core 8 builds in memory (no
// database opened): what Baku shows must match what EF computed from conventions, attributes
// and Fluent API.
using System.Reflection;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Baku.EfProbe.Tests;

public class ProbeTests
{
    private static JsonElement Write(DbContext context)
    {
        using var buffer = new MemoryStream();
        using (var json = new Utf8JsonWriter(buffer))
            ModelWriter.Write(json, Contexts.Model(context));
        return JsonDocument.Parse(buffer.ToArray()).RootElement.Clone();
    }

    private static JsonElement Entity(JsonElement model, string name) =>
        model.GetProperty("entities").EnumerateArray().Single(e => e.GetProperty("name").GetString() == name);

    private static JsonElement Named(JsonElement items, string name) =>
        items.EnumerateArray().Single(e => e.GetProperty("name").GetString() == name);

    private static string[] Strings(JsonElement items) =>
        items.EnumerateArray().Select(i => i.GetString()!).ToArray();

    private static bool Flag(JsonElement item, string name) =>
        item.TryGetProperty(name, out var value) && value.GetBoolean();

    private const string Ns = "Baku.EfProbe.Tests";

    [Fact]
    public void Writes_entities_tables_properties_and_keys()
    {
        using var context = ShopContextFactory.Create();
        var model = Write(context);
        Assert.StartsWith("8.0", model.GetProperty("productVersion").GetString(), StringComparison.Ordinal);
        var customer = Entity(model, $"{Ns}.Customer");
        Assert.Equal("Customer", customer.GetProperty("shortName").GetString());
        Assert.Equal("Customers", customer.GetProperty("table").GetString());
        Assert.Equal("sales", customer.GetProperty("schema").GetString());
        var id = Named(customer.GetProperty("properties"), "Id");
        Assert.True(Flag(id, "primaryKey"));
        Assert.Equal("int", id.GetProperty("clrType").GetString());
        Assert.Equal("INTEGER", id.GetProperty("columnType").GetString());
        Assert.Equal("OnAdd", id.GetProperty("valueGenerated").GetString());
        var name = Named(customer.GetProperty("properties"), "Name");
        Assert.Equal(120, name.GetProperty("maxLength").GetInt32());
        Assert.False(Flag(name, "nullable"));
        Assert.True(Flag(Named(customer.GetProperty("properties"), "Email"), "nullable"));
        // Nullable reference types are not in the CLR type: `nullable` tells them.
        Assert.Equal("string", Named(customer.GetProperty("properties"), "Email").GetProperty("clrType").GetString());
        var key = customer.GetProperty("keys")[0];
        Assert.True(Flag(key, "primary"));
        Assert.Equal(["Id"], Strings(key.GetProperty("properties")));
        var index = customer.GetProperty("indexes")[0];
        Assert.True(Flag(index, "unique"));
        Assert.Equal(["Name"], Strings(index.GetProperty("properties")));
    }

    [Fact]
    public void Writes_relations_and_their_navigations()
    {
        using var context = ShopContextFactory.Create();
        var model = Write(context);
        var order = Entity(model, $"{Ns}.Order");
        var foreignKey = order.GetProperty("foreignKeys")[0];
        Assert.Equal($"{Ns}.Customer", foreignKey.GetProperty("principalEntity").GetString());
        Assert.Equal(["CustomerId"], Strings(foreignKey.GetProperty("properties")));
        Assert.Equal(["Id"], Strings(foreignKey.GetProperty("principalKey")));
        Assert.Equal("Restrict", foreignKey.GetProperty("deleteBehavior").GetString());
        Assert.True(Flag(foreignKey, "required"));
        Assert.Equal("Customer", foreignKey.GetProperty("dependentToPrincipal").GetString());
        Assert.Equal("Orders", foreignKey.GetProperty("principalToDependent").GetString());
        Assert.Equal("FK_Orders_Customers_CustomerId", foreignKey.GetProperty("name").GetString());
        var customer = Named(order.GetProperty("navigations"), "Customer");
        Assert.True(Flag(customer, "onDependent"));
        Assert.Equal("Orders", customer.GetProperty("inverse").GetString());
        Assert.True(Flag(Named(Entity(model, $"{Ns}.Customer").GetProperty("navigations"), "Orders"), "collection"));

        // Many-to-many: skip navigations through the shared-type join entity.
        var products = Named(order.GetProperty("skipNavigations"), "Products");
        Assert.Equal($"{Ns}.Product", products.GetProperty("target").GetString());
        Assert.Equal("OrderProduct", products.GetProperty("joinEntity").GetString());
        Assert.Equal("Orders", products.GetProperty("inverse").GetString());
        var join = Entity(model, "OrderProduct");
        Assert.True(Flag(join, "sharedType"));
        Assert.Equal("Dictionary<string, object>", join.GetProperty("clrType").GetString());
        Assert.Equal(2, join.GetProperty("foreignKeys").GetArrayLength());
    }

    [Fact]
    public void Writes_inheritance_owned_complex_and_keyless_types()
    {
        using var context = ShopContextFactory.Create();
        var model = Write(context);
        var product = Entity(model, $"{Ns}.Product");
        Assert.True(Flag(product, "abstract"));
        Assert.Equal("TPH", product.GetProperty("mappingStrategy").GetString());
        var kind = Named(product.GetProperty("properties"), "Kind");
        Assert.True(Flag(kind, "shadow"));
        Assert.Equal("decimal(18,2)", Named(product.GetProperty("properties"), "Price").GetProperty("columnType").GetString());
        var book = Entity(model, $"{Ns}.Book");
        Assert.Equal($"{Ns}.Product", book.GetProperty("baseType").GetString());
        Assert.Equal("Kind", book.GetProperty("discriminator").GetString());
        Assert.Equal("book", book.GetProperty("discriminatorValue").GetString());
        // Declared members only: the base type has the others.
        Assert.Equal(["Isbn"], book.GetProperty("properties").EnumerateArray().Select(p => p.GetProperty("name").GetString()!).ToArray());
        Assert.Equal("Products", book.GetProperty("table").GetString());

        var address = Entity(model, $"{Ns}.Address");
        Assert.True(Flag(address, "owned"));
        Assert.Equal($"{Ns}.Customer", address.GetProperty("ownership").GetProperty("owner").GetString());
        Assert.Equal("Address", address.GetProperty("ownership").GetProperty("navigation").GetString());
        Assert.Equal("Address_City", Named(address.GetProperty("properties"), "City").GetProperty("column").GetString());
        Assert.True(Flag(address.GetProperty("foreignKeys")[0], "ownership"));

        var credit = Named(Entity(model, $"{Ns}.Customer").GetProperty("complexProperties"), "Credit");
        Assert.Equal("Money", credit.GetProperty("clrType").GetString());
        Assert.Equal("Credit_Amount", Named(credit.GetProperty("properties"), "Amount").GetProperty("column").GetString());

        var totals = Entity(model, $"{Ns}.SalesTotal");
        Assert.True(Flag(totals, "keyless"));
        Assert.Equal("SalesTotals", totals.GetProperty("view").GetString());
        Assert.False(totals.TryGetProperty("table", out _));
    }

    [Fact]
    public void Finds_the_contexts_and_their_factories()
    {
        var assembly = typeof(ShopContext).Assembly;
        var ef = typeof(DbContext).Assembly;
        var contexts = new Contexts(EfKind.Core, ef, assembly, assembly, new Reporter()).Find();
        Assert.Equal(["AuditContext", "BrokenContext", "ShopContext"], contexts.Select(c => c.Type.Name).ToArray());
        Assert.Equal(typeof(ShopContextFactory), contexts.Single(c => c.Type == typeof(ShopContext)).Factory);
        Assert.Null(contexts.Single(c => c.Type == typeof(AuditContext)).Factory);
    }

    [Fact]
    public void Runs_end_to_end_and_reports_each_context()
    {
        var output = Path.Combine(Path.GetTempPath(), $"efprobe-{Guid.NewGuid():N}.json");
        try
        {
            var assembly = typeof(ShopContext).Assembly.Location;
            var code = Program.Run(Options.Parse(["--assembly", assembly, "--output", output]));
            Assert.Equal(0, code);
            using var doc = JsonDocument.Parse(File.ReadAllText(output));
            var root = doc.RootElement;
            Assert.Equal(1, root.GetProperty("formatVersion").GetInt32());
            Assert.Equal("ef-core", root.GetProperty("framework").GetString());
            Assert.StartsWith("8.0", root.GetProperty("efVersion").GetString(), StringComparison.Ordinal);
            var contexts = root.GetProperty("contexts");
            var shop = Named(contexts, "ShopContext");
            // No Microsoft.EntityFrameworkCore.Design here: the factory is used directly.
            Assert.Equal(typeof(ShopContextFactory).FullName, shop.GetProperty("factory").GetString());
            Assert.Equal("Microsoft.EntityFrameworkCore.Sqlite", shop.GetProperty("provider").GetString());
            Assert.True(shop.GetProperty("model").GetProperty("entities").GetArrayLength() >= 8);
            Assert.Equal(1, Named(contexts, "AuditContext").GetProperty("model").GetProperty("entities").GetArrayLength());
            var broken = Named(contexts, "BrokenContext");
            Assert.False(broken.TryGetProperty("model", out _));
            Assert.Contains("parameterless", broken.GetProperty("error").GetString(), StringComparison.Ordinal);

            var one = Program.Run(Options.Parse(["--assembly", assembly, "--output", output, "--context", "Missing"]));
            Assert.Equal(0, one);
            using var missing = JsonDocument.Parse(File.ReadAllText(output));
            Assert.Contains("Missing", missing.RootElement.GetProperty("error").GetString(), StringComparison.Ordinal);
        }
        finally
        {
            File.Delete(output);
        }
    }

    [Fact]
    public void Names_types_as_csharp_does()
    {
        Assert.Equal("int?", TypeNames.Of(typeof(int?)));
        Assert.Equal("byte[]", TypeNames.Of(typeof(byte[])));
        Assert.Equal("List<Order>", TypeNames.Of(typeof(List<Order>)));
        Assert.Equal("Dictionary<string, object>", TypeNames.Of(typeof(Dictionary<string, object>)));
        Assert.Equal("DateTime", TypeNames.Of(typeof(DateTime)));
    }

    [Fact]
    public void Parses_its_command_line()
    {
        var options = Options.Parse(["--assembly", "a.dll", "--output", "o.json", "--context", "Shop", "--", "--environment", "Test"]);
        Assert.Equal("a.dll", options.StartupAssembly);
        Assert.Equal("Shop", options.Context);
        Assert.Equal(["--environment", "Test"], options.ApplicationArguments);
        Assert.Throws<ArgumentException>(() => Options.Parse(["--output", "o.json"]));
        Assert.Throws<ArgumentException>(() => Options.Parse(["stray"]));
    }

    [Fact]
    public void Reads_members_through_interfaces_and_extensions()
    {
        using var context = ShopContextFactory.Create();
        var entity = Meta.Items(Meta.Call(Contexts.Model(context), "GetEntityTypes")).First(e => Meta.NameOf(e) == $"{Ns}.Customer");
        // An extension method of the relational assembly, and a member that does not exist.
        Assert.Equal("Customers", Meta.Call(entity, "GetTableName"));
        Assert.Null(Meta.Call(entity, "NoSuchMethod"));
        Assert.Null(Meta.Get(entity, "NoSuchProperty"));
        Assert.Equal(typeof(Customer), Meta.Get(entity, "ClrType"));
        Assert.NotNull(typeof(Meta).GetMethod("Types", BindingFlags.Public | BindingFlags.Static));
    }
}
