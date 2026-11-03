//! The Entity Framework probe on a real application (ADR 0018): a temporary EF Core 8 console
//! application with a design-time factory, built with `dotnet build`, then probed by
//! `baku_core::ef::probe::run` as Baku does after its own build. Needs a .NET SDK, the network
//! (nuget.org, or the packages in the local cache) and the probe built
//! (`dotnet build dotnet/Baku.EfProbe -o <dir>`, its folder in `BAKU_EF_PROBE_DIR`, or
//! `npm run dotnet:build`); ignored by default, run by hand:
//!
//! ```sh
//! cargo test -p baku-core --test ef_probe -- --ignored
//! ```

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use baku_core::dotnet::locate;
use baku_core::ef::probe::{self, ProbeRequest};

const PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <UseAppHost>false</UseAppHost>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" Version="8.0.32" />
  </ItemGroup>
</Project>
"#;

const PROGRAM: &str = r#"using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

Console.WriteLine("shop");

public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Order> Orders { get; set; } = new();
}

public class Order
{
    public int Id { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
}

public class ShopContext(DbContextOptions<ShopContext> options) : DbContext(options)
{
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Order> Orders => Set<Order>();
}

public class ShopFactory : IDesignTimeDbContextFactory<ShopContext>
{
    public ShopContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<ShopContext>().UseSqlite("Data Source=shop.db").Options);
}
"#;

fn probe_dll() -> Option<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    [
        std::env::var_os("BAKU_EF_PROBE_DIR").map(PathBuf::from),
        Some(root.join("src-tauri/resources/dotnet/efprobe")),
    ]
    .into_iter()
    .flatten()
    .map(|dir| dir.join(probe::PROBE_DLL))
    .find(|p| p.is_file())
}

#[test]
#[ignore = "needs a .NET SDK, the EF Core packages and the built probe; run by hand"]
fn probes_a_real_ef_core_8_application() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let Some(probe_dll) = probe_dll() else {
        eprintln!("probe not built: skipped");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("Shop.csproj"), PROJECT).unwrap();
    std::fs::write(dir.path().join("Program.cs"), PROGRAM).unwrap();
    let built = Command::new(&dotnet.executable)
        .args(["build", "-nologo", "-v", "q"])
        .current_dir(dir.path())
        .status()
        .unwrap();
    assert!(built.success(), "dotnet build failed");
    let bin = dir.path().join("bin/Debug/net8.0");
    let request = ProbeRequest {
        startup_assembly: bin.join("Shop.dll").display().to_string(),
        assembly: bin.join("Shop.dll").display().to_string(),
        working_dir: dir.path().display().to_string(),
        context: None,
        netfx: false,
    };
    let temp = dir.path().join("probe");
    let result = probe::run(
        &dotnet,
        &probe_dll,
        &request,
        &temp,
        Duration::from_secs(120),
    )
    .unwrap();
    eprintln!(
        "probe: {} ms inside, {} ms in all",
        result.duration_ms, result.total_ms
    );
    assert_eq!(result.framework.as_deref(), Some("ef-core"));
    assert_eq!(result.ef_version.as_deref(), Some("8.0.32"));
    let shop = &result.contexts[0];
    assert_eq!(shop.name, "ShopContext");
    assert_eq!(shop.factory.as_deref(), Some("ShopFactory"));
    let model = shop.model.as_ref().expect("a model");
    let order = model.entities.iter().find(|e| e.name == "Order").unwrap();
    assert_eq!(order.table.as_deref(), Some("Orders"));
    assert_eq!(order.foreign_keys[0].principal_entity, "Customer");
    assert!(order
        .navigations
        .iter()
        .any(|n| n.name == "Customer" && n.on_dependent));
}
