using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;

[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace Baku.Scratch.Tests;

public sealed class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public decimal Price { get; set; }
}

/// <summary>The application's context of the tests: a SQLite file, created by its constructor.</summary>
public sealed class ShopContext : DbContext
{
    public static string File { get; } = Path.Combine(Path.GetTempPath(), $"baku-scratch-{Environment.ProcessId}.db");

    public DbSet<Product> Products => Set<Product>();

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder) => optionsBuilder.UseSqlite($"Data Source={File}");
}

public sealed class KernelTests
{
    private static (Kernel Kernel, MemoryStream Output) Start(params string[] args)
    {
        var output = new MemoryStream();
        return (new Kernel(Options.Parse(args), new Protocol(output)), output);
    }

    private static List<JsonObject> Lines(MemoryStream output) =>
        System.Text.Encoding.UTF8.GetString(output.ToArray())
            .Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(l => JsonNode.Parse(l)!.AsObject())
            .ToList();

    private static async Task<(JsonObject Result, List<JsonObject> Events)> Call(
        Kernel kernel, MemoryStream output, string method, JsonObject parameters)
    {
        output.SetLength(0);
        await kernel.HandleAsync(new JsonObject { ["id"] = 7, ["method"] = method, ["params"] = parameters });
        var lines = Lines(output);
        var answer = lines.Single(l => l["id"] is not null);
        Assert.True(answer["error"] is null, answer["error"]?.ToJsonString());
        return (answer["result"]!.AsObject(), lines.Where(l => l["event"] is not null).ToList());
    }

    [Fact]
    public async Task Runs_a_scratch_and_dumps_a_grid_then_its_value()
    {
        var (kernel, output) = Start();
        var (result, events) = await Call(kernel, output, "run", new JsonObject
        {
            ["code"] = """
                var rows = new[] { new { Id = 1, Name = "Ada" }, new { Id = 2, Name = "Linus" } };
                rows.Dump("People");
                await Task.Delay(1);
                rows.Sum(r => r.Id) * 10
                """,
        });
        Assert.True((bool)result["success"]!);
        Assert.False((bool)result["failed"]!);
        Assert.Equal(2, events.Count);
        var grid = events[0]["node"]!;
        Assert.Equal("People", (string?)events[0]["title"]);
        Assert.Equal("l", (string?)grid["k"]);
        Assert.Equal(["Id", "Name"], grid["cols"]!.AsArray().Select(c => (string)c!));
        Assert.Equal("Linus", (string?)grid["rows"]![1]![1]!["v"]);
        Assert.Equal("30", (string?)events[1]["node"]!["v"]);
        Assert.Equal(7, (int)events[1]["run"]!);
    }

    [Fact]
    public async Task Reports_compile_errors_on_the_users_lines()
    {
        var (kernel, output) = Start();
        var (result, events) = await Call(kernel, output, "run", new JsonObject { ["code"] = "var a = 1;\nint b = \"x\";" });
        Assert.False((bool)result["success"]!);
        Assert.Empty(events);
        var error = result["diagnostics"]!.AsArray().Single()!;
        Assert.Equal("CS0029", (string?)error["id"]);
        Assert.Equal(2, (int)error["line"]!);
    }

    [Fact]
    public async Task Dumps_the_exception_of_a_failing_scratch()
    {
        var (kernel, output) = Start();
        var (result, events) = await Call(kernel, output, "run", new JsonObject { ["code"] = "throw new InvalidOperationException(\"boom\");" });
        Assert.True((bool)result["failed"]!);
        Assert.Equal("x", (string?)events.Single()["node"]!["k"]);
        Assert.Equal("boom", (string?)events.Single()["node"]!["message"]);
    }

    [Fact]
    public async Task Completes_members_and_extension_methods()
    {
        var (kernel, output) = Start();
        var code = "var list = new List<int> { 1 };\nlist.";
        var (_, _) = (0, 0);
        output.SetLength(0);
        await kernel.HandleAsync(new JsonObject
        {
            ["id"] = 1,
            ["method"] = "complete",
            ["params"] = new JsonObject { ["code"] = code, ["position"] = code.Length },
        });
        var items = Lines(output).Single()["result"]!.AsArray().Select(i => (string)i!["label"]!).ToList();
        Assert.Contains("Count", items);
        Assert.Contains("Where", items);
        Assert.Contains("Dump", items);
        Assert.DoesNotContain("var", items);
    }

    [Fact]
    public async Task Queries_the_applications_DbContext_with_its_sql()
    {
        using (var seed = new ShopContext())
        {
            seed.Database.EnsureDeleted();
            seed.Database.EnsureCreated();
            seed.Products.AddRange(new Product { Name = "Tea", Price = 3 }, new Product { Name = "Cake", Price = 12 });
            seed.SaveChanges();
        }
        var (kernel, output) = Start("--app", typeof(KernelTests).Assembly.Location);
        var (info, _) = await Call(kernel, output, "initialize", []);
        Assert.Contains("Baku.Scratch.Tests.ShopContext", info["contexts"]!.AsArray().Select(c => (string)c!["fullName"]!));
        Assert.Contains("Microsoft.EntityFrameworkCore", info["usings"]!.AsArray().Select(u => (string)u!));

        var (result, events) = await Call(kernel, output, "run", new JsonObject
        {
            ["context"] = "ShopContext",
            ["code"] = "db.Products.Where(p => p.Price > 5).OrderBy(p => p.Name)",
        });
        Assert.True((bool)result["success"]!, result.ToJsonString());
        var node = events.Single()["node"]!;
        Assert.Contains("SELECT", (string?)node["sql"], StringComparison.Ordinal);
        Assert.Equal("IQueryable<Product>", (string?)node["t"]);
        Assert.Equal(1, (int)node["count"]!);

        var (sql, sets) = await Call(kernel, output, "sql", new JsonObject
        {
            ["context"] = "ShopContext",
            ["query"] = "SELECT Name, Price FROM Products ORDER BY Name; SELECT COUNT(*) AS Total FROM Products",
        });
        Assert.Equal(2, (int)sql["resultSets"]!);
        Assert.Equal(["Name", "Price"], sets[0]["node"]!["cols"]!.AsArray().Select(c => (string)c!));
        Assert.Equal("Cake", (string?)sets[0]["node"]!["rows"]![0]![0]!["v"]);
        Assert.Equal("2", (string?)sets[1]["node"]!["rows"]![0]![0]!["v"]);
    }
}
