//! End to end (ADR 0012, "Requests" view): the real diagnostics host follows the requests of a
//! real ASP.NET Core 8 + EF Core (SQLite) application: an N+1 loop of queries, a caught
//! exception, logs, and an outgoing HTTP call to itself (a second request of the same trace).
//!
//! Ignored by default (it builds the host and a web application, restoring EF Core):
//!
//! ```bash
//! cargo test -p baku-core --test requests -- --ignored --nocapture
//! ```

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use baku_core::diagnostics::{DiagnosticsHost, HOST_DLL};
use baku_core::dotnet::{locate, DotnetInstall};
use serde_json::{json, Value};

const PORT: u16 = 5197;

const PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup><TargetFramework>net8.0</TargetFramework><Nullable>enable</Nullable><ImplicitUsings>enable</ImplicitUsings></PropertyGroup>
  <ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" Version="8.0.11" /></ItemGroup>
</Project>
"#;

const PROGRAM: &str = r#"using Microsoft.EntityFrameworkCore;
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddDbContext<ShopDb>(o => o.UseSqlite("Data Source=shop.db"));
builder.Services.AddHttpClient();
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
    log.LogInformation("Listed {Count} orders", orders.Count);
    try { int.Parse("not a number"); } catch (FormatException) { log.LogWarning("Bad number ignored"); }
    return orders.Count;
});
app.MapGet("/remote", async (IHttpClientFactory f) => (await f.CreateClient().GetAsync("http://localhost:PORT/orders")).StatusCode.ToString());
app.Run("http://localhost:PORT");
class ShopDb(DbContextOptions<ShopDb> o) : DbContext(o) { public DbSet<Order> Orders => Set<Order>(); public DbSet<Line> Lines => Set<Line>(); }
class Order { public int Id { get; set; } public string Customer { get; set; } = ""; public List<Line> Lines { get; set; } = []; }
class Line { public int Id { get; set; } public int OrderId { get; set; } public string Sku { get; set; } = ""; public int Qty { get; set; } }
"#;

fn dotnet(dotnet: &DotnetInstall) -> Command {
    let mut command = Command::new(&dotnet.executable);
    command
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1");
    command
}

fn build(dotnet_install: &DotnetInstall, project: &Path, out: &Path) {
    let output = dotnet(dotnet_install)
        .args(["build", "-c", "Release", "--nologo", "-v", "q", "-o"])
        .arg(out)
        .arg(project)
        .output()
        .expect("dotnet build");
    assert!(
        output.status.success(),
        "{} does not build:\n{}",
        project.display(),
        String::from_utf8_lossy(&output.stdout)
    );
}

/// The application, stopped however the test ends (a panic too: its port stays free).
struct Running(std::process::Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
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
#[ignore = "builds the diagnostics host and an ASP.NET Core application"]
fn follows_the_requests_of_an_aspnet_core_application() {
    let Some(install) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK");
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let host_out = Path::new(env!("CARGO_TARGET_TMPDIR")).join("diagnostics-host-requests");
    build(
        &install,
        &Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../dotnet/Baku.DiagnosticsHost/Baku.DiagnosticsHost.csproj"),
        &host_out,
    );
    let app_dir = temp.path().join("Shop");
    std::fs::create_dir_all(&app_dir).unwrap();
    std::fs::write(app_dir.join("Shop.csproj"), PROJECT).unwrap();
    std::fs::write(
        app_dir.join("Program.cs"),
        PROGRAM.replace("PORT", &PORT.to_string()),
    )
    .unwrap();
    let app_out = temp.path().join("out");
    build(&install, &app_dir.join("Shop.csproj"), &app_out);
    let app = Running(
        dotnet(&install)
            .arg(app_out.join("Shop.dll"))
            .current_dir(&app_out)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("the application starts"),
    );
    let started = Instant::now();
    while TcpStream::connect(("127.0.0.1", PORT)).is_err() {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "the application listens"
        );
        std::thread::sleep(Duration::from_millis(200));
    }

    // An application already running (its first request warms it up), as the profiler finds it.
    assert!(get("/orders").contains("200 OK"));
    let host = DiagnosticsHost::start(&install, &host_out.join(HOST_DLL)).expect("host starts");
    let timeout = Duration::from_secs(30);
    let session = host
        .call("requests/start", json!({ "pid": app.0.id() }), timeout)
        .expect("requests session");
    let id = session["id"].as_str().unwrap().to_owned();
    // Enabling the sources in the process takes a moment.
    std::thread::sleep(Duration::from_secs(3));
    assert!(get("/remote").contains("OK"));
    let mut requests: Vec<Value> = Vec::new();
    let deadline = Instant::now() + Duration::from_secs(20);
    while requests.len() < 2 && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(300));
        let read = host
            .call("requests/read", json!({ "id": id, "since": 0 }), timeout)
            .expect("read");
        assert!(read["error"].is_null(), "{read}");
        if std::env::var_os("BAKU_TEST_VERBOSE").is_some() {
            eprintln!("{read}");
        }
        requests = read["requests"].as_array().unwrap().clone();
    }
    let _ = host.call("requests/stop", json!({ "id": id }), timeout);
    drop(app);

    let by_path = |path: &str| {
        requests
            .iter()
            .find(|r| r["path"] == path)
            .unwrap_or_else(|| panic!("{path} in {requests:#?}"))
            .clone()
    };
    let orders = by_path("/orders");
    let remote = by_path("/remote");
    assert_eq!(orders["method"], "GET");
    assert_eq!(orders["status"], 200);
    let sql = orders["sql"].as_array().unwrap();
    assert_eq!(sql.len(), 4, "{sql:#?}");
    assert!(sql.iter().all(|s| s["source"] == "ef"));
    let lines = sql
        .iter()
        .filter(|s| s["text"].as_str().unwrap().contains("FROM \"Lines\""))
        .count();
    assert_eq!(lines, 3, "the N+1 loop");
    let exceptions = orders["exceptions"].as_array().unwrap();
    assert!(
        exceptions
            .iter()
            .any(|e| e["type"] == "System.FormatException" && e["unhandled"] == false),
        "the caught exception: {exceptions:#?}"
    );
    let logs = orders["logs"].as_array().unwrap();
    assert!(logs.iter().any(|l| l["message"] == "Listed 3 orders"));
    assert!(logs
        .iter()
        .any(|l| l["message"] == "Bad number ignored" && l["level"] == 3));
    let http = remote["http"].as_array().unwrap();
    assert_eq!(http.len(), 1, "{http:#?}");
    assert!(http[0]["uri"].as_str().unwrap().ends_with("/orders"));
    assert_eq!(http[0]["status"], "OK");
    assert!(remote["duration"].as_f64().unwrap() >= orders["duration"].as_f64().unwrap());
    assert_eq!(remote["traceId"], orders["traceId"], "one trace");
    println!(
        "/remote {:.1} ms, /orders {:.1} ms with {} queries",
        remote["duration"].as_f64().unwrap(),
        orders["duration"].as_f64().unwrap(),
        sql.len()
    );
}
