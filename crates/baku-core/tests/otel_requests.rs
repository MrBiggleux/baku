//! End to end (ADR 0012, requests of an application under OpenTelemetry's automatic
//! instrumentation, the way .NET Framework applications are traced): the instrumentation
//! downloaded as Baku downloads it (pinned, SHA-256 checked), Baku's loopback OTLP reception,
//! an ASP.NET Core 8 + EF Core (SQLite) application started with the instrumentation's
//! environment, and its requests assembled from the spans and logs received: EF Core's
//! commands once each (not again as ADO.NET's), a plain ADO.NET command (any provider: the
//! instrumentation rewrites `DbCommand`), logs.
//!
//! Ignored by default (it downloads the instrumentation, about 22 MB, and builds a web
//! application):
//!
//! ```bash
//! cargo test -p baku-core --test otel_requests -- --ignored --nocapture
//! ```
//!
//! The instrumentation is installed in `BAKU_TOOLS_DIR` (kept between runs) or a temporary
//! folder. The .NET Framework's own profiler (`COR_*`) needs Windows: here, .NET's.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use baku_core::dotnet::locate;
use baku_core::logs_ingest::Ingest;
use baku_core::otel_requests::{instrumentation_env, Requests, TOOL};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::Value;

const PORT: u16 = 5196;

const PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup><TargetFramework>net8.0</TargetFramework><Nullable>enable</Nullable><ImplicitUsings>enable</ImplicitUsings></PropertyGroup>
  <ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" Version="8.0.11" /></ItemGroup>
</Project>
"#;

const PROGRAM: &str = r#"using Microsoft.EntityFrameworkCore;
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddDbContext<ShopDb>(o => o.UseSqlite("Data Source=shop.db"));
var app = builder.Build();
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<ShopDb>();
    db.Database.EnsureDeleted(); db.Database.EnsureCreated();
    for (var i = 1; i <= 3; i++) db.Orders.Add(new Order { Customer = $"C{i}", Lines = [new Line { Sku = "A", Qty = i }] });
    db.SaveChanges();
}
app.MapGet("/orders", async (ShopDb db, ILogger<Program> log) =>
{
    var orders = await db.Orders.ToListAsync();
    foreach (var o in orders) o.Lines = await db.Lines.Where(l => l.OrderId == o.Id).ToListAsync();
    log.LogWarning("Listed {Count} orders", orders.Count);
    return orders.Count;
});
app.MapGet("/raw", () =>
{
    using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=shop.db");
    connection.Open();
    using var command = connection.CreateCommand();
    command.CommandText = "SELECT COUNT(*) FROM Lines WHERE Qty > $min";
    command.Parameters.AddWithValue("$min", 1);
    return Convert.ToInt32(command.ExecuteScalar());
});
app.Run("http://localhost:PORT");
class ShopDb(DbContextOptions<ShopDb> o) : DbContext(o) { public DbSet<Order> Orders => Set<Order>(); public DbSet<Line> Lines => Set<Line>(); }
class Order { public int Id { get; set; } public string Customer { get; set; } = ""; public List<Line> Lines { get; set; } = []; }
class Line { public int Id { get; set; } public int OrderId { get; set; } public string Sku { get; set; } = ""; public int Qty { get; set; } }
"#;

/// The application, stopped however the test ends.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn instrumentation() -> Option<PathBuf> {
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(TOOL)?;
    let dir = std::env::var_os("BAKU_TOOLS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("baku-tools-{}", std::process::id())));
    let entry = ToolStore::new(dir)
        .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
        .map_err(|e| eprintln!("instrumentation not installed: {e:?}"))
        .ok()?;
    entry.parent().map(Path::to_path_buf)
}

fn get(path: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", PORT)).expect("connects");
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
    )
    .unwrap();
    let mut answer = String::new();
    let _ = stream.read_to_string(&mut answer);
    answer
}

#[test]
#[ignore = "downloads the OpenTelemetry instrumentation and builds a web application"]
fn assembles_the_requests_of_an_instrumented_application() {
    let Some(install) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK");
        return;
    };
    let Some(home) = instrumentation() else {
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let app_dir = temp.path().join("Shop");
    std::fs::create_dir_all(&app_dir).unwrap();
    std::fs::write(app_dir.join("Shop.csproj"), PROJECT).unwrap();
    std::fs::write(
        app_dir.join("Program.cs"),
        PROGRAM.replace("PORT", &PORT.to_string()),
    )
    .unwrap();
    let out = temp.path().join("out");
    let build = Command::new(&install.executable)
        .args(["build", "-c", "Release", "--nologo", "-v", "q", "-o"])
        .arg(&out)
        .arg(app_dir.join("Shop.csproj"))
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .output()
        .unwrap();
    assert!(
        build.status.success(),
        "{}",
        String::from_utf8_lossy(&build.stdout)
    );

    let ingest = Ingest::default();
    let port = ingest.trace_port().expect("an OTLP port");
    let service = "Shop.Traced";
    let app = Running(
        Command::new(&install.executable)
            .arg(out.join("Shop.dll"))
            .current_dir(&out)
            .envs(instrumentation_env(
                &home,
                port,
                service,
                &temp.path().join("otel-logs"),
            ))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("the application starts"),
    );
    let started = Instant::now();
    while TcpStream::connect(("127.0.0.1", PORT)).is_err() {
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the application listens"
        );
        std::thread::sleep(Duration::from_millis(200));
    }
    assert!(get("/orders").contains("200 OK"));
    assert!(get("/raw").contains("200 OK"));

    let mut requests = Requests::new(service);
    let mut found: Vec<Value> = Vec::new();
    let deadline = Instant::now() + Duration::from_secs(30);
    while found.len() < 2 && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(300));
        found.extend(requests.poll());
    }
    drop(app);
    ingest.stop();

    let by_path = |path: &str| {
        found
            .iter()
            .find(|r| r["path"] == path)
            .unwrap_or_else(|| panic!("{path} in {found:#?}"))
    };
    let orders = by_path("/orders");
    assert_eq!(orders["method"], "GET");
    assert_eq!(orders["status"], 200);
    let sql = orders["sql"].as_array().unwrap();
    assert_eq!(sql.len(), 4, "each EF Core command once: {sql:#?}");
    assert!(sql.iter().all(|s| s["source"] == "ef"), "{sql:#?}");
    assert_eq!(
        sql.iter()
            .filter(|s| s["text"].as_str().unwrap().contains("FROM \"Lines\""))
            .count(),
        3,
        "the N+1 loop"
    );
    let logs = orders["logs"].as_array().unwrap();
    assert!(
        logs.iter().any(|l| l["message"]
            .as_str()
            .unwrap_or("")
            .contains("Listed 3 orders")
            && l["level"] == 3),
        "{logs:#?}"
    );
    let raw = by_path("/raw");
    let sql = raw["sql"].as_array().unwrap();
    assert_eq!(sql.len(), 1, "{sql:#?}");
    assert_eq!(sql[0]["source"], "ado");
    assert_eq!(
        sql[0]["text"],
        "SELECT COUNT(*) FROM Lines WHERE Qty > $min"
    );
    println!(
        "/orders {} ms, {} commands; /raw {} ms",
        orders["duration"],
        orders["sql"].as_array().unwrap().len(),
        raw["duration"]
    );
}
