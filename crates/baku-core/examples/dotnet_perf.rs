//! Performance of the slow explorer stage: MSBuild evaluation through the .NET workspace host
//! (spec review §1.2: "MSBuild evaluation cannot be on the 2 s path"). For each count, generates
//! a solution of N SDK-style projects (central package management, `Directory.Build.props`, one
//! project in four multi-targeted, a chain of project references), starts a host, evaluates
//! every project in one batch, again in batches of 8 then 32 (as the UI does), then reads the disk
//! cache.
//!
//! ```bash
//! npm run dotnet:build                                         # the host, once
//! cargo run --release -p baku-core --example dotnet_perf               # 20 and 100 projects
//! cargo run --release -p baku-core --example dotnet_perf -- 20 100 500
//! ```
//!
//! `BAKU_WORKSPACE_HOST`: path of `Baku.WorkspaceHost.dll` (default: src-tauri/resources/dotnet).

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use baku_core::dotnet::{
    locate, EvaluateRequest, EvaluationCache, EvaluationKey, HostProcess, HOST_DLL,
};

fn generate(dir: &Path, count: usize) -> (PathBuf, Vec<String>) {
    std::fs::write(
        dir.join("Directory.Build.props"),
        "<Project><PropertyGroup><Nullable>enable</Nullable><LangVersion>latest</LangVersion></PropertyGroup></Project>",
    )
    .unwrap();
    std::fs::write(
        dir.join("Directory.Packages.props"),
        r#"<Project>
  <PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="Serilog" Version="4.1.0" />
    <PackageVersion Include="Dapper" Version="2.1.35" />
  </ItemGroup>
</Project>"#,
    )
    .unwrap();
    let mut slnx = String::from("<Solution>\n  <Folder Name=\"/src/\">\n");
    let mut projects = Vec::new();
    for i in 0..count {
        let name = format!("Project{i:03}");
        let project_dir = dir.join("src").join(&name);
        std::fs::create_dir_all(&project_dir).unwrap();
        let reference = if i > 0 {
            format!(
                r#"<ProjectReference Include="..\Project{:03}\Project{:03}.csproj" />"#,
                i - 1,
                i - 1
            )
        } else {
            String::new()
        };
        let frameworks = if i.is_multiple_of(4) {
            "<TargetFrameworks>net8.0;netstandard2.0</TargetFrameworks>"
        } else {
            "<TargetFramework>net8.0</TargetFramework>"
        };
        std::fs::write(
            project_dir.join(format!("{name}.csproj")),
            format!(
                r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>{frameworks}</PropertyGroup><ItemGroup>{reference}<PackageReference Include="Serilog" /><PackageReference Include="Dapper" /></ItemGroup></Project>"#
            ),
        )
        .unwrap();
        for file in 0..5 {
            std::fs::write(
                project_dir.join(format!("Class{file}.cs")),
                format!("namespace {name}; public sealed class Class{file} {{ }}"),
            )
            .unwrap();
        }
        let path = format!("src/{name}/{name}.csproj");
        slnx.push_str(&format!("    <Project Path=\"{path}\" />\n"));
        projects.push(path);
    }
    slnx.push_str("  </Folder>\n</Solution>\n");
    let solution = dir.join("Generated.slnx");
    std::fs::write(&solution, slnx).unwrap();
    (solution, projects)
}

fn ms(duration: Duration) -> String {
    format!("{:.0} ms", duration.as_secs_f64() * 1000.0)
}

fn main() {
    let counts: Vec<usize> = std::env::args()
        .skip(1)
        .filter_map(|a| a.parse().ok())
        .collect();
    let counts = if counts.is_empty() {
        vec![20, 100]
    } else {
        counts
    };
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK found");
        std::process::exit(1);
    };
    let host_dll = std::env::var_os("BAKU_WORKSPACE_HOST")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../src-tauri/resources/dotnet")
                .join(HOST_DLL)
        });
    println!(
        "dotnet {} (SDKs {}), {} logical CPUs",
        dotnet.executable.display(),
        dotnet.sdks.join(", "),
        std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
    );
    println!("| Projects | Host start + initialize | One batch (cold) | One batch (warm) | Batches 8 + 32 | Disk cache |");
    println!("| -------- | ----------------------- | ---------------- | ---------------- | -------------- | ---------- |");
    for count in counts {
        let temp = tempfile::tempdir().unwrap();
        let (solution, paths) = generate(temp.path(), count);
        let requests: Vec<EvaluateRequest> = paths
            .iter()
            .map(|path| EvaluateRequest {
                path: path.clone(),
                ..Default::default()
            })
            .collect();

        let start = Instant::now();
        let host = match HostProcess::start(&dotnet, &host_dll, temp.path()) {
            Ok(host) => host,
            Err(e) => {
                eprintln!("cannot start the host ({e}); build it with `npm run dotnet:build`");
                std::process::exit(1);
            }
        };
        let started = start.elapsed();

        let start = Instant::now();
        let cold = host
            .evaluate_many(&requests, Some(&solution), Some("Debug"))
            .unwrap();
        let cold_time = start.elapsed();
        assert!(
            cold.projects.iter().all(|p| p.error.is_none()),
            "{:?}",
            cold.projects.iter().find(|p| p.error.is_some())
        );

        let start = Instant::now();
        host.evaluate_many(&requests, Some(&solution), Some("Debug"))
            .unwrap();
        let warm_time = start.elapsed();

        let start = Instant::now();
        let (first, rest) = requests.split_at(requests.len().min(8));
        for chunk in std::iter::once(first).chain(rest.chunks(32)) {
            host.evaluate_many(chunk, Some(&solution), Some("Debug"))
                .unwrap();
        }
        let batched = start.elapsed();
        host.stop();

        let cache = EvaluationCache::new(temp.path().join(".cache"), Some(dotnet.sdk_dir()));
        let absolute: Vec<PathBuf> = paths.iter().map(|p| temp.path().join(p)).collect();
        let key = |i: usize| EvaluationKey {
            project: &absolute[i],
            solution: Some(&solution),
            configuration: Some("Debug"),
            target_framework: None,
        };
        for (i, project) in cold.projects.iter().enumerate() {
            cache.put(&key(i), project);
        }
        let start = Instant::now();
        let hits = (0..count)
            .filter(|&i| cache.get(&key(i), &paths[i]).is_some())
            .count();
        let cached = start.elapsed();
        assert_eq!(hits, count);

        println!(
            "| {count:>8} | {:>23} | {:>16} | {:>16} | {:>14} | {:>10} |",
            ms(started),
            ms(cold_time),
            ms(warm_time),
            ms(batched),
            ms(cached)
        );
    }
}
