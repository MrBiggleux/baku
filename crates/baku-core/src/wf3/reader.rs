//! Running `Baku.Wf3 read` (ADR 0020, decision W2) on one project: `dotnet Baku.Wf3.dll read
//! --project <file> --output <result.json>`. The reader is static (decision W3): it never loads
//! the user's assemblies, so it runs the same on every system, with any .NET runtime from 8 on.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use super::model::{
    Wf3Conversion, Wf3ConvertRequest, Wf3HostsRequest, Wf3HostsResult, Wf3ReadResult,
};
use crate::dotnet::{quiet, DotnetInstall};
use crate::process::lifetime::Supervised;
use crate::{Error, ErrorCode};

/// File name of the reader, published in Baku's resources (`dotnet/wf3/`).
pub const READER_DLL: &str = "Baku.Wf3.dll";

/// Output format the reader writes (`Wf3ReadResult.formatVersion`).
const FORMAT_VERSION: u32 = 1;

/// Roslyn parses the whole project: generous for a large one, never endless.
pub const READ_TIMEOUT: Duration = Duration::from_secs(90);

/// A conversion reads the project, then generates: as long as a read, twice.
pub const CONVERT_TIMEOUT: Duration = Duration::from_secs(180);

/// The command line of a read (tested; `read` starts it).
pub fn command_line(reader_dll: &Path, project: &Path, output: &Path) -> Vec<String> {
    vec![
        reader_dll.display().to_string(),
        "read".into(),
        "--project".into(),
        project.display().to_string(),
        "--output".into(),
        output.display().to_string(),
    ]
}

/// Reads the workflows of `project` (a `.csproj` / `.vbproj`); `temp` is a folder for the
/// result file.
pub fn read(
    dotnet: &DotnetInstall,
    reader_dll: &Path,
    project: &Path,
    temp: &Path,
    timeout: Duration,
) -> Result<Wf3ReadResult, Error> {
    if !project.is_file() {
        return Err(Error::new(ErrorCode::NotFound).subject(project.display().to_string()));
    }
    let started = Instant::now();
    let text = run(dotnet, reader_dll, project, temp, timeout, |output| {
        command_line(reader_dll, project, output)
    })?;
    let mut result = parse(&text)?;
    if result.duration_ms == 0 {
        result.duration_ms = started.elapsed().as_millis() as u64;
    }
    Ok(result)
}

/// Converts workflows of a project (WF-M2): the generated project and files, written by the
/// UI after its preview; nothing is written here.
pub fn convert(
    dotnet: &DotnetInstall,
    reader_dll: &Path,
    request: &Wf3ConvertRequest,
    temp: &Path,
    timeout: Duration,
) -> Result<Wf3Conversion, Error> {
    let project = Path::new(&request.project);
    if !project.is_file() {
        return Err(Error::new(ErrorCode::NotFound).subject(&request.project));
    }
    std::fs::create_dir_all(temp)
        .map_err(|e| Error::from(e).subject(temp.display().to_string()))?;
    let request_file = temp.join(format!(
        "wf3-request-{}-{}.json",
        std::process::id(),
        unique()
    ));
    let json =
        serde_json::to_string(request).map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    std::fs::write(&request_file, json)
        .map_err(|e| Error::from(e).subject(request_file.display().to_string()))?;
    let text = run(dotnet, reader_dll, project, temp, timeout, |output| {
        convert_command_line(reader_dll, &request_file, output)
    });
    let _ = std::fs::remove_file(&request_file);
    let conversion: Wf3Conversion =
        serde_json::from_str(&text?).map_err(|e| Error::new(ErrorCode::Wf3ReadFailed).detail(e))?;
    if conversion.format_version != FORMAT_VERSION {
        return Err(Error::new(ErrorCode::Wf3ReadFailed).detail(format!(
            "format {} (expected {FORMAT_VERSION})",
            conversion.format_version
        )));
    }
    Ok(conversion)
}

/// Finds the WF3 host code of the projects of a solution (WF-M4): `runtime`,
/// `create-workflow`, services, persistence, configuration sections.
pub fn hosts(
    dotnet: &DotnetInstall,
    reader_dll: &Path,
    request: &Wf3HostsRequest,
    temp: &Path,
    timeout: Duration,
) -> Result<Wf3HostsResult, Error> {
    let Some(first) = request.projects.first() else {
        return Ok(Wf3HostsResult {
            format_version: FORMAT_VERSION,
            ..Default::default()
        });
    };
    std::fs::create_dir_all(temp)
        .map_err(|e| Error::from(e).subject(temp.display().to_string()))?;
    let request_file = temp.join(format!(
        "wf3-hosts-{}-{}.json",
        std::process::id(),
        unique()
    ));
    let json =
        serde_json::to_string(request).map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    std::fs::write(&request_file, json)
        .map_err(|e| Error::from(e).subject(request_file.display().to_string()))?;
    let text = run(
        dotnet,
        reader_dll,
        Path::new(first),
        temp,
        timeout,
        |output| tool_command_line(reader_dll, "hosts", &request_file, output),
    );
    let _ = std::fs::remove_file(&request_file);
    let result: Wf3HostsResult =
        serde_json::from_str(&text?).map_err(|e| Error::new(ErrorCode::Wf3ReadFailed).detail(e))?;
    if result.format_version != FORMAT_VERSION {
        return Err(Error::new(ErrorCode::Wf3ReadFailed).detail(format!(
            "format {} (expected {FORMAT_VERSION})",
            result.format_version
        )));
    }
    Ok(result)
}

/// The command line of a command taking a request file (`convert`, `hosts`).
pub fn tool_command_line(
    reader_dll: &Path,
    command: &str,
    request: &Path,
    output: &Path,
) -> Vec<String> {
    vec![
        reader_dll.display().to_string(),
        command.into(),
        "--request".into(),
        request.display().to_string(),
        "--output".into(),
        output.display().to_string(),
    ]
}

/// The command line of a conversion.
pub fn convert_command_line(reader_dll: &Path, request: &Path, output: &Path) -> Vec<String> {
    tool_command_line(reader_dll, "convert", request, output)
}

/// Runs `Baku.Wf3` with the arguments `args` gives for its output file, and returns that file.
fn run(
    dotnet: &DotnetInstall,
    reader_dll: &Path,
    project: &Path,
    temp: &Path,
    timeout: Duration,
    args: impl FnOnce(&Path) -> Vec<String>,
) -> Result<String, Error> {
    crate::trust::require(project.parent().unwrap_or(temp))?;
    if !reader_dll.is_file() {
        return Err(
            Error::new(ErrorCode::Wf3ReaderMissing).subject(reader_dll.display().to_string())
        );
    }
    std::fs::create_dir_all(temp)
        .map_err(|e| Error::from(e).subject(temp.display().to_string()))?;
    let output = temp.join(format!("wf3-{}-{}.json", std::process::id(), unique()));
    let mut command = Command::new(&dotnet.executable);
    quiet(&mut command)
        .args(args(&output))
        .current_dir(project.parent().unwrap_or(temp))
        .env("DOTNET_ROOT", &dotnet.root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child =
        Supervised::spawn(command).map_err(|e| Error::new(ErrorCode::Wf3ReadFailed).detail(e))?;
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
        return Err(Error::new(ErrorCode::Timeout).subject("Baku.Wf3"));
    }
    let stderr = stderr.and_then(|t| t.join().ok()).unwrap_or_default();
    let text = std::fs::read_to_string(&output);
    let _ = std::fs::remove_file(&output);
    text.map_err(|_| {
        Error::new(ErrorCode::Wf3ReadFailed)
            .subject(project.display().to_string())
            .detail(tail(&stderr))
    })
}

/// Reads the reader's result file, checking its format.
pub fn parse(text: &str) -> Result<Wf3ReadResult, Error> {
    let result: Wf3ReadResult =
        serde_json::from_str(text).map_err(|e| Error::new(ErrorCode::Wf3ReadFailed).detail(e))?;
    if result.format_version != FORMAT_VERSION {
        return Err(Error::new(ErrorCode::Wf3ReadFailed).detail(format!(
            "format {} (expected {FORMAT_VERSION})",
            result.format_version
        )));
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

    const SAMPLE: &str = r#"{
      "formatVersion": 1,
      "project": "/w/Workflows.csproj",
      "workflows": [{
        "name": "OrderWorkflow",
        "fullName": "Contoso.OrderWorkflow",
        "kind": "sequential",
        "source": "code",
        "file": "/w/OrderWorkflow.designer.cs",
        "root": {
          "name": "OrderWorkflow", "type": "SequentialWorkflowActivity", "kind": "sequential-workflow",
          "properties": [],
          "children": [{
            "name": "validate", "type": "CodeActivity", "kind": "code",
            "properties": [{ "name": "ExecuteCode", "value": "OnValidate", "kind": "handler" }],
            "children": [],
            "location": { "file": "/w/OrderWorkflow.designer.cs", "line": 42, "column": 13 }
          }]
        },
        "fields": [{ "name": "Amount", "type": "decimal", "dependencyProperty": true }],
        "ruleSets": [{ "name": "Discounts", "chaining": "full", "rules": [{
          "name": "Big", "priority": 1, "active": true, "reevaluation": "always",
          "condition": "this.Amount > 1000m", "then": ["this.discount = 0.1m"], "else": []
        }]}],
        "conditions": [],
        "findings": [{ "code": "forward-chaining", "severity": "warning", "detail": "Discounts" }],
        "activityCount": 2,
        "complexity": 2,
        "recommended": "csharp",
        "recommendedBecause": ["simple"]
      }],
      "customActivities": [],
      "problems": [],
      "durationMs": 120
    }"#;

    #[test]
    fn parses_and_writes_back_the_contract() {
        let result = parse(SAMPLE).unwrap();
        let workflow = &result.workflows[0];
        assert_eq!(workflow.root.children[0].type_name, "CodeActivity");
        assert_eq!(
            workflow.rule_sets[0].rules[0].then,
            ["this.discount = 0.1m"]
        );
        assert_eq!(workflow.fields[0].dependency_property, Some(true));
        // Written back as the UI reads it: same names, absent options left out.
        let json = serde_json::to_value(&result).unwrap();
        let rule = &json["workflows"][0]["ruleSets"][0]["rules"][0];
        assert!(rule.get("else").is_some());
        assert_eq!(
            json["workflows"][0]["root"]["type"],
            "SequentialWorkflowActivity"
        );
        assert!(json["workflows"][0].get("codeFile").is_none());
        assert_eq!(
            json["workflows"][0]["root"]["children"][0]["location"]["line"],
            42
        );
    }

    #[test]
    fn refuses_another_format() {
        let other = SAMPLE.replace("\"formatVersion\": 1", "\"formatVersion\": 2");
        let error = parse(&other).unwrap_err();
        assert_eq!(error.code, ErrorCode::Wf3ReadFailed);
        assert!(parse("not json").is_err());
    }

    #[test]
    fn builds_the_command_line_of_a_conversion() {
        let args = convert_command_line(
            Path::new("/r/Baku.Wf3.dll"),
            Path::new("/t/request.json"),
            Path::new("/t/o.json"),
        );
        assert_eq!(
            args,
            [
                "/r/Baku.Wf3.dll",
                "convert",
                "--request",
                "/t/request.json",
                "--output",
                "/t/o.json"
            ]
        );
    }

    #[test]
    fn builds_the_command_line() {
        let args = command_line(
            Path::new("/r/Baku.Wf3.dll"),
            Path::new("/w/A.csproj"),
            Path::new("/t/o.json"),
        );
        assert_eq!(
            args,
            [
                "/r/Baku.Wf3.dll",
                "read",
                "--project",
                "/w/A.csproj",
                "--output",
                "/t/o.json"
            ]
        );
    }
}
