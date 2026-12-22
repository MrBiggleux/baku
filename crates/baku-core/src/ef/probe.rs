//! Running the EF probe (`dotnet/Baku.EfProbe`, ADR 0018 decision 18) on a built startup
//! project, the way `dotnet ef` runs `ef.dll`: `dotnet exec` with the application's deps file
//! and runtime configuration, in the startup project's folder. The result file is read here;
//! EF6 contexts come back as EDMX and go through `edmx::read`.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::edmx;
use super::model::EfModel;
use crate::dotnet::{quiet, DotnetInstall};
use crate::process::lifetime::Supervised;
use crate::{Error, ErrorCode};

/// File name of the probe, published in Baku's resources (`dotnet/efprobe/`).
pub const PROBE_DLL: &str = "Baku.EfProbe.dll";

/// Output format the probe writes (`Program.FormatVersion`).
const FORMAT_VERSION: u32 = 1;

/// A context is created with the application's own code (its host may start slowly).
pub const PROBE_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeRequest {
    /// Built assembly of the startup project (absolute): its `.deps.json` and
    /// `.runtimeconfig.json` sit next to it.
    pub startup_assembly: String,
    /// Built assembly of the project holding the contexts (absolute; the startup one when the
    /// same).
    pub assembly: String,
    /// Folder the probe runs in (the startup project's: `appsettings.json` of a host).
    pub working_dir: String,
    /// One context (name or full name); all when absent.
    #[serde(default)]
    pub context: Option<String>,
    /// The startup project targets the .NET Framework.
    #[serde(default)]
    pub netfx: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    /// `ef-core` or `ef6`.
    #[serde(default)]
    pub framework: Option<String>,
    #[serde(default)]
    pub ef_version: Option<String>,
    /// `.NET 8.0.11`.
    #[serde(default)]
    pub runtime: Option<String>,
    #[serde(default)]
    pub contexts: Vec<ProbedContext>,
    /// Why nothing could be read (no EF assembly, the assembly cannot be loaded).
    #[serde(default)]
    pub error: Option<String>,
    /// Messages of the EF tools (model validation warnings…).
    #[serde(default)]
    pub messages: Vec<ProbeMessage>,
    /// Time inside the probe, and of the whole run (process start included).
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default)]
    pub total_ms: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbedContext {
    pub name: String,
    #[serde(default)]
    pub full_name: Option<String>,
    #[serde(default)]
    pub assembly: Option<String>,
    /// Design-time factory used.
    #[serde(default)]
    pub factory: Option<String>,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub model: Option<EfModel>,
    /// EF6: the EDMX written by `EdmxWriter` (read into `model`, then dropped).
    #[serde(default, skip_serializing)]
    pub edmx: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeMessage {
    pub level: String,
    pub text: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Output {
    format_version: u32,
    #[serde(flatten)]
    result: ProbeResult,
}

/// Where Baku's NuGet packages are (`NUGET_PACKAGES`, else `~/.nuget/packages`): the probe's
/// additional probing path, as `dotnet ef` passes it.
pub fn nuget_packages() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("NUGET_PACKAGES").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .filter(|v| !v.is_empty())
        .map(|home| PathBuf::from(home).join(".nuget").join("packages"))
}

/// The command line of a probe run (tested; `run` starts it).
pub fn command_line(
    probe_dll: &Path,
    request: &ProbeRequest,
    output: &Path,
    packages: Option<&Path>,
) -> Result<Vec<String>, Error> {
    if request.netfx {
        // The probe is a .NET program: an application on the .NET Framework would need
        // `ef6.exe`'s AppDomain set-up, on Windows (ADR 0018).
        return Err(Error::new(ErrorCode::EfUnsupported)
            .subject(&request.startup_assembly)
            .detail("netfx"));
    }
    // An evaluated `.exe` whose build produced the `.dll` (see `contexts_assembly`).
    let given = Path::new(&request.startup_assembly);
    let startup = &[given.to_path_buf(), given.with_extension("dll")]
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| Error::new(ErrorCode::EfNotBuilt).subject(&request.startup_assembly))?;
    let stem = startup.with_extension("");
    let deps = PathBuf::from(format!("{}.deps.json", stem.display()));
    let runtime = PathBuf::from(format!("{}.runtimeconfig.json", stem.display()));
    if !runtime.is_file() {
        // A class library: `dotnet ef` needs an application as startup project too.
        return Err(Error::new(ErrorCode::EfUnsupported)
            .subject(&request.startup_assembly)
            .detail("no-runtimeconfig"));
    }
    let assembly = contexts_assembly(startup, &request.assembly)
        .ok_or_else(|| Error::new(ErrorCode::EfNotBuilt).subject(&request.assembly))?;
    let mut args = vec!["exec".to_owned()];
    if deps.is_file() {
        args.extend(["--depsfile".into(), deps.display().to_string()]);
    }
    args.extend(["--runtimeconfig".into(), runtime.display().to_string()]);
    if let Some(packages) = packages.filter(|p| p.is_dir()) {
        args.extend([
            "--additionalprobingpath".into(),
            packages.display().to_string(),
        ]);
    }
    args.extend([
        probe_dll.display().to_string(),
        "--assembly".into(),
        assembly.display().to_string(),
        "--startup-assembly".into(),
        startup.display().to_string(),
        "--output".into(),
        output.display().to_string(),
        "--working-dir".into(),
        request.working_dir.clone(),
    ]);
    let config = PathBuf::from(format!("{}.config", startup.display()));
    if config.is_file() {
        args.extend(["--config".into(), config.display().to_string()]);
    }
    if let Some(context) = request.context.as_deref().filter(|c| !c.is_empty()) {
        args.extend(["--context".into(), context.to_owned()]);
    }
    Ok(args)
}

/// The assembly holding the contexts, as the startup application loads it: the copy in the
/// startup project's output folder first (built with it, matching its `.deps.json`), then the
/// path given, then that path as a `.dll`. The path given comes from the evaluation of the
/// project, which can name an output that the build does not produce (an `.exe` without the
/// target framework folder when the SDK of the evaluation differs from the build's).
fn contexts_assembly(startup: &Path, assembly: &str) -> Option<PathBuf> {
    let given = Path::new(assembly);
    let dll = given.with_extension("dll");
    let copied = dll
        .file_name()
        .zip(startup.parent())
        .map(|(name, folder)| folder.join(name));
    copied
        .into_iter()
        .chain([given.to_path_buf(), dll])
        .find(|path| path.is_file())
}

/// Runs the probe and reads its result; `temp` is a folder for the result file.
pub fn run(
    dotnet: &DotnetInstall,
    probe_dll: &Path,
    request: &ProbeRequest,
    temp: &Path,
    timeout: Duration,
) -> Result<ProbeResult, Error> {
    // The probe loads the assemblies of the workspace.
    crate::trust::require(Path::new(&request.working_dir))?;
    if !probe_dll.is_file() {
        return Err(Error::new(ErrorCode::EfProbeMissing).subject(probe_dll.display().to_string()));
    }
    std::fs::create_dir_all(temp)
        .map_err(|e| Error::from(e).subject(temp.display().to_string()))?;
    let output = temp.join(format!("probe-{}-{}.json", std::process::id(), unique()));
    let args = command_line(probe_dll, request, &output, nuget_packages().as_deref())?;
    let started = Instant::now();
    let mut command = Command::new(&dotnet.executable);
    quiet(&mut command)
        .args(&args)
        .current_dir(&request.working_dir)
        .env("DOTNET_ROOT", &dotnet.root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child =
        Supervised::spawn(command).map_err(|e| Error::new(ErrorCode::EfProbeFailed).detail(e))?;
    let stderr = child.child().stderr.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = pipe.read_to_end(&mut text);
            String::from_utf8_lossy(&text).into_owned()
        })
    });
    if !child.wait_exit(timeout) {
        child.kill();
        let _ = std::fs::remove_file(&output);
        return Err(Error::new(ErrorCode::Timeout).subject("Baku.EfProbe"));
    }
    let stderr = stderr.and_then(|t| t.join().ok()).unwrap_or_default();
    let text = std::fs::read_to_string(&output);
    let _ = std::fs::remove_file(&output);
    let Ok(text) = text else {
        return Err(Error::new(ErrorCode::EfProbeFailed).detail(tail(&stderr)));
    };
    let mut result = parse(&text)?;
    result.total_ms = started.elapsed().as_millis() as u64;
    Ok(result)
}

/// Reads the probe's result file; EF6 EDMX documents become models.
pub fn parse(text: &str) -> Result<ProbeResult, Error> {
    let output: Output =
        serde_json::from_str(text).map_err(|e| Error::new(ErrorCode::EfProbeFailed).detail(e))?;
    if output.format_version != FORMAT_VERSION {
        return Err(Error::new(ErrorCode::EfProbeFailed).detail(format!(
            "format {} (expected {FORMAT_VERSION})",
            output.format_version
        )));
    }
    let mut result = output.result;
    for context in result.contexts.iter_mut() {
        if let Some(text) = context.edmx.take() {
            match edmx::read(&text, &context.name) {
                Ok(model) => context.model = Some(model),
                Err(e) => context.error = Some(e.detail.unwrap_or_else(|| "EDMX".into())),
            }
        }
    }
    Ok(result)
}

/// The last lines of an error output.
fn tail(text: &str) -> String {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(12)..].join("\n")
}

fn unique() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_probe_output_of_an_ef_core_8_application() {
        // Written by Baku.EfProbe on a real EF Core 8 application (SQLite, minimal hosting).
        let result = parse(include_str!("fixtures/probe-ef8.json")).unwrap();
        assert_eq!(result.framework.as_deref(), Some("ef-core"));
        assert_eq!(result.ef_version.as_deref(), Some("8.0.32"));
        let shop = result
            .contexts
            .iter()
            .find(|c| c.name == "ShopContext")
            .unwrap();
        assert_eq!(
            shop.provider.as_deref(),
            Some("Microsoft.EntityFrameworkCore.Sqlite")
        );
        let model = shop.model.as_ref().unwrap();
        let customer = model
            .entities
            .iter()
            .find(|e| e.name == "Spike.Customer")
            .unwrap();
        assert_eq!(customer.table.as_deref(), Some("Customers"));
        assert_eq!(
            customer.complex_properties[0].properties[0]
                .column
                .as_deref(),
            Some("Credit_Amount")
        );
        let address = model
            .entities
            .iter()
            .find(|e| e.name == "Spike.Address")
            .unwrap();
        assert!(address.owned);
        assert_eq!(address.ownership.as_ref().unwrap().owner, "Spike.Customer");
        let book = model
            .entities
            .iter()
            .find(|e| e.name == "Spike.Book")
            .unwrap();
        assert_eq!(book.base_type.as_deref(), Some("Spike.Product"));
        assert_eq!(book.mapping_strategy.as_deref(), Some("TPH"));
        let order = model
            .entities
            .iter()
            .find(|e| e.name == "Spike.Order")
            .unwrap();
        assert_eq!(
            order.skip_navigations[0].join_entity.as_deref(),
            Some("OrderProduct")
        );
        assert!(model
            .entities
            .iter()
            .any(|e| e.keyless && e.view.as_deref() == Some("SalesTotals")));
        assert!(!result.messages.is_empty());
    }

    #[test]
    fn reads_ef6_contexts_through_the_edmx_reader() {
        let edmx = include_str!("fixtures/codefirst.edmx");
        let text = serde_json::json!({
            "formatVersion": 1,
            "framework": "ef6",
            "efVersion": "6.5.2",
            "contexts": [
                { "name": "BlogContext", "edmx": edmx, "durationMs": 3 },
                { "name": "Broken", "error": "SqlException: no server", "durationMs": 1 }
            ],
            "messages": [],
            "durationMs": 5
        })
        .to_string();
        let result = parse(&text).unwrap();
        assert_eq!(result.contexts[0].model.as_ref().unwrap().entities.len(), 2);
        assert!(result.contexts[0].edmx.is_none());
        assert_eq!(
            result.contexts[1].error.as_deref(),
            Some("SqlException: no server")
        );
        let wrong = parse(r#"{"formatVersion": 9}"#).unwrap_err();
        assert_eq!(wrong.code, ErrorCode::EfProbeFailed);
    }

    #[test]
    fn builds_the_command_line_like_dotnet_ef() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        for file in [
            "Api.dll",
            "Api.deps.json",
            "Api.runtimeconfig.json",
            "Data.dll",
        ] {
            std::fs::write(bin.join(file), "").unwrap();
        }
        let request = ProbeRequest {
            startup_assembly: bin.join("Api.dll").display().to_string(),
            assembly: bin.join("Data.dll").display().to_string(),
            working_dir: dir.path().display().to_string(),
            context: Some("ShopContext".into()),
            netfx: false,
        };
        let args = command_line(
            Path::new("/baku/Baku.EfProbe.dll"),
            &request,
            Path::new("/tmp/out.json"),
            Some(dir.path()),
        )
        .unwrap();
        assert_eq!(args[0], "exec");
        assert_eq!(args[1], "--depsfile");
        assert!(args[2].ends_with("Api.deps.json"));
        assert!(args[4].ends_with("Api.runtimeconfig.json"));
        assert_eq!(args[5], "--additionalprobingpath");
        assert_eq!(args[7], "/baku/Baku.EfProbe.dll");
        assert!(args.ends_with(&["--context".into(), "ShopContext".into()]));

        // An evaluated path that the build did not produce: the copy next to the startup one.
        let elsewhere = ProbeRequest {
            assembly: dir
                .path()
                .join("Data/bin/Debug/Data.exe")
                .display()
                .to_string(),
            ..request.clone()
        };
        let args = command_line(Path::new("p.dll"), &elsewhere, Path::new("o"), None).unwrap();
        let at = args.iter().position(|a| a == "--assembly").unwrap();
        assert_eq!(args[at + 1], bin.join("Data.dll").display().to_string());
        std::fs::remove_file(bin.join("Data.dll")).unwrap();
        let error = command_line(Path::new("p.dll"), &elsewhere, Path::new("o"), None).unwrap_err();
        assert_eq!(error.code, ErrorCode::EfNotBuilt);
        std::fs::write(bin.join("Data.dll"), "").unwrap();

        let mut missing = request.clone();
        missing.startup_assembly = bin.join("Other.dll").display().to_string();
        let error = command_line(Path::new("p.dll"), &missing, Path::new("o"), None).unwrap_err();
        assert_eq!(error.code, ErrorCode::EfNotBuilt);
        std::fs::remove_file(bin.join("Api.runtimeconfig.json")).unwrap();
        let library = command_line(Path::new("p.dll"), &request, Path::new("o"), None).unwrap_err();
        assert_eq!(
            (library.code, library.detail.as_deref()),
            (ErrorCode::EfUnsupported, Some("no-runtimeconfig"))
        );
        let netfx = ProbeRequest {
            netfx: true,
            ..request
        };
        let error = command_line(Path::new("p.dll"), &netfx, Path::new("o"), None).unwrap_err();
        assert_eq!(error.detail.as_deref(), Some("netfx"));
    }
}
