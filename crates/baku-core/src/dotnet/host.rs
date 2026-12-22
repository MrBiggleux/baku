//! A running workspace host: `dotnet Baku.WorkspaceHost.dll` started in the workspace root (so
//! that its `global.json` chooses the SDK), stdin / stdout for the protocol, stderr kept for
//! error reports. The host also stops by itself when its stdin closes (Baku gone).

use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use super::locate::quiet;
use super::rpc::{RpcClient, RpcError, MSBUILD_UNAVAILABLE};
use super::{DotnetInstall, EvaluateManyResult, EvaluateRequest, InitializeResult, LoadedSolution};
use crate::process::lifetime::Supervised;
use crate::{Error, ErrorCode};

/// File name of the host, launched by `dotnet`.
pub const HOST_DLL: &str = "Baku.WorkspaceHost.dll";

/// Lines of stderr kept for error reports.
const STDERR_LINES: usize = 40;

/// First start: the runtime loads MSBuild and resolves the SDK (a few seconds when cold).
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(60);

pub struct HostProcess {
    child: Mutex<Supervised>,
    client: RpcClient,
    stderr: Arc<Mutex<VecDeque<String>>>,
    /// Directory the host was started in (workspace root).
    pub cwd: PathBuf,
    pub info: InitializeResult,
}

impl HostProcess {
    /// Starts the host and initialises it. Fails with `dotnet-host-missing` when the DLL is not
    /// there, `dotnet-sdk-missing` when MSBuild cannot be located, `dotnet-host-failed` else.
    pub fn start(dotnet: &DotnetInstall, host_dll: &Path, cwd: &Path) -> Result<Self, Error> {
        // `global.json`, `Directory.Build.props` and the imports of the workspace take part.
        crate::trust::require(cwd)?;
        if !host_dll.is_file() {
            return Err(
                Error::new(ErrorCode::DotnetHostMissing).subject(host_dll.display().to_string())
            );
        }
        let mut command = Command::new(&dotnet.executable);
        quiet(&mut command)
            .arg(host_dll)
            .current_dir(cwd)
            // The host's MSBuild locator resolves the SDK of this installation.
            .env("DOTNET_ROOT", &dotnet.root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = Supervised::spawn(command).map_err(|e| {
            Error::new(ErrorCode::DotnetSdkMissing)
                .subject(dotnet.executable.display().to_string())
                .detail(e)
        })?;
        let pipes = child.child();
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (pipes.stdin.take(), pipes.stdout.take(), pipes.stderr.take())
        else {
            return Err(Error::new(ErrorCode::Internal).detail("host pipes unavailable"));
        };

        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let lines = tail.clone();
        let _ = std::thread::Builder::new()
            .name("dotnet-host-stderr".into())
            .spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    if let Ok(mut lines) = lines.lock() {
                        if lines.len() == STDERR_LINES {
                            lines.pop_front();
                        }
                        lines.push_back(line);
                    }
                }
            });

        let mut host = Self {
            child: Mutex::new(child),
            client: RpcClient::new(Box::new(stdin), Box::new(stdout)),
            stderr: tail,
            cwd: cwd.to_owned(),
            info: InitializeResult {
                host_version: String::new(),
                runtime_version: String::new(),
                msbuild: None,
                msbuild_error: None,
            },
        };
        let info: InitializeResult = host.call(
            "initialize",
            json!({ "processId": std::process::id() }),
            INITIALIZE_TIMEOUT,
        )?;
        if info.msbuild.is_none() {
            host.stop();
            return Err(Error::new(ErrorCode::DotnetSdkMissing).detail(
                info.msbuild_error
                    .unwrap_or_else(|| "MSBuild not found".into()),
            ));
        }
        host.info = info;
        Ok(host)
    }

    /// Still running and connected.
    pub fn is_running(&self) -> bool {
        !self.client.is_closed()
            && self
                .child
                .lock()
                .map(|mut c| c.is_running())
                .unwrap_or(false)
    }

    /// Last lines the host wrote on stderr.
    pub fn stderr_tail(&self) -> String {
        self.stderr
            .lock()
            .map(|l| l.iter().cloned().collect::<Vec<_>>().join("\n"))
            .unwrap_or_default()
    }

    /// Request with a typed answer; protocol failures become structured errors.
    pub fn call<T: DeserializeOwned>(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<T, Error> {
        let value = self
            .client
            .request(method, params, timeout)
            .map_err(|e| self.error(method, e))?;
        serde_json::from_value(value).map_err(|e| {
            Error::new(ErrorCode::DotnetHostFailed)
                .subject(method.to_owned())
                .detail(e)
        })
    }

    /// Request that the caller may cancel (`cancel` set): cancelled on the host too
    /// (`$/cancelRequest`), answered as `cancelled`. The NuGet manager's searches (issue #35).
    pub fn call_cancellable(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
        cancel: &std::sync::atomic::AtomicBool,
    ) -> Result<Value, Error> {
        self.client
            .request_with(method, params, timeout, Some(cancel))
            .map_err(|e| self.error(method, e))
    }

    fn error(&self, method: &str, error: RpcError) -> Error {
        match error {
            RpcError::Timeout => Error::new(ErrorCode::Timeout).subject("MSBuild"),
            RpcError::Cancelled => Error::new(ErrorCode::Cancelled).subject(method.to_owned()),
            RpcError::Remote { code, message, .. } if code == MSBUILD_UNAVAILABLE => {
                Error::new(ErrorCode::DotnetSdkMissing).detail(message)
            }
            RpcError::Remote { code, .. } if code == super::rpc::REQUEST_CANCELLED => {
                Error::new(ErrorCode::Cancelled).subject(method.to_owned())
            }
            RpcError::Remote { message, .. } => Error::new(ErrorCode::DotnetHostFailed)
                .subject(method.to_owned())
                .detail(message),
            RpcError::Closed | RpcError::Io(_) => {
                // Give the stderr thread a moment to collect the last words of the host.
                std::thread::sleep(Duration::from_millis(50));
                let tail = self.stderr_tail();
                Error::new(ErrorCode::DotnetHostFailed)
                    .subject(method.to_owned())
                    .detail(if tail.is_empty() {
                        error.to_string()
                    } else {
                        tail
                    })
            }
        }
    }

    /// Evaluates projects (`project/evaluateMany`); the timeout grows with the batch.
    pub fn evaluate_many(
        &self,
        projects: &[EvaluateRequest],
        solution_path: Option<&Path>,
        configuration: Option<&str>,
    ) -> Result<EvaluateManyResult, Error> {
        let timeout = Duration::from_secs(60 + 10 * projects.len() as u64);
        let (configuration, platform) = split_configuration(configuration);
        self.call(
            "project/evaluateMany",
            json!({
                "projects": projects,
                "solutionPath": solution_path,
                "configuration": configuration,
                "platform": platform,
            }),
            timeout,
        )
    }

    /// Solution model of a `.sln` / `.slnx` (`solution/load`).
    pub fn load_solution(&self, path: &Path) -> Result<LoadedSolution, Error> {
        self.call(
            "solution/load",
            json!({ "path": path }),
            Duration::from_secs(30),
        )
    }

    /// Properties of a project with their origin (`project/properties`, issue #33); passed to
    /// the UI as they are (shapes: `Model.cs`, `src/lib/types.ts` `ProjectProperties`).
    pub fn project_properties(
        &self,
        project: &Path,
        solution_path: Option<&Path>,
    ) -> Result<Value, Error> {
        self.call(
            "project/properties",
            json!({ "path": project, "solutionPath": solution_path }),
            Duration::from_secs(90),
        )
    }

    /// Checks regular expressions with .NET itself (`regex/check`): `patterns` is
    /// `[{ pattern, options }]`; answers `[{ ok, offset?, error?, message? }]` in the same order.
    pub fn check_regexes(&self, patterns: &Value) -> Result<Value, Error> {
        self.call(
            "regex/check",
            json!({ "patterns": patterns }),
            Duration::from_secs(10),
        )
    }

    /// Writes a new strong name key (`<name>.snk`) next to a project (`project/createKey`);
    /// answers `{ path, name }`.
    pub fn create_key(&self, project: &Path, name: &str) -> Result<Value, Error> {
        self.call(
            "project/createKey",
            json!({ "path": project, "name": name }),
            Duration::from_secs(30),
        )
    }

    /// Writes properties and project references (`project/setProperties`); `edit` holds
    /// `changes`, `addReferences`, `removeReferences`, and the assembly references of issue
    /// #65, `addAssemblies`, `removeAssemblies`. Answers the files written and the
    /// properties evaluated again.
    pub fn set_project_properties(
        &self,
        project: &Path,
        solution_path: Option<&Path>,
        edit: &Value,
    ) -> Result<Value, Error> {
        let mut params = json!({ "path": project, "solutionPath": solution_path });
        if let (Some(target), Some(source)) = (params.as_object_mut(), edit.as_object()) {
            for key in [
                "changes",
                "addReferences",
                "removeReferences",
                "addAssemblies",
                "removeAssemblies",
            ] {
                if let Some(value) = source.get(key) {
                    target.insert(key.to_owned(), value.clone());
                }
            }
        }
        self.call("project/setProperties", params, Duration::from_secs(90))
    }

    /// Build action, copy, custom tool and resource name of a file of a project
    /// (`project/fileProperties`; shape: `Model.cs`, `src/lib/types.ts` `FileProperties`).
    pub fn file_properties(
        &self,
        project: &Path,
        solution_path: Option<&Path>,
        file: &Path,
    ) -> Result<Value, Error> {
        self.call(
            "project/fileProperties",
            json!({ "path": project, "solutionPath": solution_path, "file": file }),
            Duration::from_secs(60),
        )
    }

    /// Changes them (`project/setFileProperties`): `edit` holds `buildAction` and `metadata`,
    /// each absent when unchanged. Answers the files written and the properties read again.
    pub fn set_file_properties(
        &self,
        project: &Path,
        solution_path: Option<&Path>,
        file: &Path,
        edit: &Value,
    ) -> Result<Value, Error> {
        self.call(
            "project/setFileProperties",
            json!({
                "path": project,
                "solutionPath": solution_path,
                "file": file,
                "buildAction": edit.get("buildAction"),
                "metadata": edit.get("metadata"),
            }),
            Duration::from_secs(90),
        )
    }

    /// Adds files to a classic project, which lists each of them (`project/includeFiles`; an
    /// SDK-style project is left as it is). Answers `{ written, included }`.
    pub fn include_files(
        &self,
        project: &Path,
        solution_path: Option<&Path>,
        files: &[PathBuf],
    ) -> Result<Value, Error> {
        self.call(
            "project/includeFiles",
            json!({ "path": project, "solutionPath": solution_path, "files": files }),
            Duration::from_secs(60),
        )
    }

    /// Applies operations to a solution (`solution/edit`, issue #34); answers its new model.
    pub fn edit_solution(
        &self,
        solution: &Path,
        operations: &Value,
    ) -> Result<LoadedSolution, Error> {
        self.call(
            "solution/edit",
            json!({ "path": solution, "operations": operations }),
            Duration::from_secs(30),
        )
    }

    /// The configuration manager's view of a solution (`solution/configurations`): its build types
    /// and platforms, and each project's mapping.
    pub fn solution_configurations(&self, solution: &Path) -> Result<Value, Error> {
        self.call(
            "solution/configurations",
            json!({ "path": solution }),
            Duration::from_secs(30),
        )
    }

    /// Applies the configuration manager's operations (`solution/editConfigurations`); answers
    /// the new view.
    pub fn edit_configurations(&self, solution: &Path, operations: &Value) -> Result<Value, Error> {
        self.call(
            "solution/editConfigurations",
            json!({ "path": solution, "operations": operations }),
            Duration::from_secs(60),
        )
    }

    /// Writes a `.sln` again as a `.slnx` next to it (`solution/migrate`).
    pub fn migrate_solution(&self, solution: &Path) -> Result<LoadedSolution, Error> {
        self.call(
            "solution/migrate",
            json!({ "path": solution }),
            Duration::from_secs(30),
        )
    }

    /// Asks the host to stop (`shutdown`, `exit`), waits two seconds at most for its end, then
    /// kills its process tree (MSBuild nodes it started). Called when the tab closes and when
    /// Baku exits; a host dropped without it is killed.
    pub fn stop(&self) {
        if !self.client.is_closed() {
            let _ = self
                .client
                .request("shutdown", Value::Null, Duration::from_secs(2));
            let _ = self.client.notify("exit", Value::Null);
        }
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        child.wait_exit(Duration::from_secs(2));
        child.kill();
    }
}

/// A solution configuration (`Debug|Any CPU`, `Release|x64`, `Debug`) as the global properties of
/// an evaluation: the build type, and the platform unless it is `Any CPU` (a project's default,
/// `AnyCPU`, written differently in the solution).
pub fn split_configuration(configuration: Option<&str>) -> (Option<&str>, Option<&str>) {
    let Some(configuration) = configuration.map(str::trim).filter(|c| !c.is_empty()) else {
        return (None, None);
    };
    let (build, platform) = configuration
        .split_once('|')
        .map_or((configuration, ""), |(b, p)| (b.trim(), p.trim()));
    let platform = Some(platform).filter(|p| {
        !p.is_empty() && !p.eq_ignore_ascii_case("Any CPU") && !p.eq_ignore_ascii_case("AnyCPU")
    });
    (Some(build).filter(|b| !b.is_empty()), platform)
}

#[cfg(test)]
mod tests {
    use super::split_configuration;

    #[test]
    fn splits_a_solution_configuration_into_global_properties() {
        assert_eq!(
            split_configuration(Some("Debug|Any CPU")),
            (Some("Debug"), None)
        );
        assert_eq!(
            split_configuration(Some("Release|x64")),
            (Some("Release"), Some("x64"))
        );
        assert_eq!(
            split_configuration(Some("Resources")),
            (Some("Resources"), None)
        );
        assert_eq!(
            split_configuration(Some("Debug|AnyCPU")),
            (Some("Debug"), None)
        );
        assert_eq!(split_configuration(Some(" ")), (None, None));
        assert_eq!(split_configuration(None), (None, None));
    }
}
