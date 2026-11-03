// The model of the tests: inheritance (TPH), an owned type, a complex property, a many-to-many
// relation through a join entity, a one-to-many relation with a restricted delete, a keyless
// view, a unique index and a schema, as a real application would declare them.
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Baku.EfProbe.Tests;

public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Email { get; set; }
    public Address Address { get; set; } = new();
    public Money Credit { get; set; } = new();
    public List<Order> Orders { get; set; } = [];
}

public class Address
{
    public string Street { get; set; } = "";
    public string City { get; set; } = "";
}

public class Money
{
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "EUR";
}

public class Order
{
    public int Id { get; set; }
    public DateTime Placed { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public List<Product> Products { get; set; } = [];
}

public abstract class Product
{
    public int Id { get; set; }
    public string Sku { get; set; } = "";
    public decimal Price { get; set; }
    public List<Order> Orders { get; set; } = [];
}

public class Book : Product
{
    public string Isbn { get; set; } = "";
}

public class Course : Product
{
    public int Hours { get; set; }
}

public class SalesTotal
{
    public string Customer { get; set; } = "";
    public decimal Total { get; set; }
}

public class ShopContext(DbContextOptions<ShopContext> options) : DbContext(options)
{
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<SalesTotal> SalesTotals => Set<SalesTotal>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Customer>(c =>
        {
            c.ToTable("Customers", "sales");
            c.Property(x => x.Name).HasMaxLength(120);
            c.OwnsOne(x => x.Address);
            c.ComplexProperty(x => x.Credit);
            c.HasIndex(x => x.Name).IsUnique();
        });
        modelBuilder.Entity<Order>().HasOne(o => o.Customer).WithMany(c => c.Orders).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<Order>().HasMany(o => o.Products).WithMany(p => p.Orders);
        modelBuilder.Entity<Product>().HasDiscriminator<string>("Kind").HasValue<Book>("book").HasValue<Course>("course");
        modelBuilder.Entity<Product>().Property(p => p.Price).HasColumnType("decimal(18,2)");
        modelBuilder.Entity<SalesTotal>().HasNoKey().ToView("SalesTotals");
    }
}

/// <summary>Found and used by the probe as `dotnet ef` would.</summary>
public class ShopContextFactory : IDesignTimeDbContextFactory<ShopContext>
{
    public ShopContext CreateDbContext(string[] args) => Create();

    public static ShopContext Create() =>
        new(new DbContextOptionsBuilder<ShopContext>().UseSqlite("Data Source=:memory:").Options);
}

/// <summary>A context created by its parameterless constructor.</summary>
public class AuditContext : DbContext
{
    public DbSet<AuditEntry> Entries => Set<AuditEntry>();

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder) =>
        optionsBuilder.UseSqlite("Data Source=:memory:");
}

public class AuditEntry
{
    public long Id { get; set; }
    public string Text { get; set; } = "";
}

/// <summary>A context the probe cannot create: its error is reported, the others are read.</summary>
public class BrokenContext : DbContext
{
    public BrokenContext(string reason) => throw new InvalidOperationException(reason);
}
