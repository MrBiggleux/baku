//! NuGet package manager (issue #35): the `nuget/*` methods of the workspace host
//! (`dotnet/Baku.WorkspaceHost.NuGet`, shapes in its `Model.cs` and `src/lib/nuget/types.ts`),
//! passed through as JSON, and the restore that follows an edit, run as a task so that its
//! output reaches the Output panel: `dotnet restore` for `PackageReference` projects, the host's
//! `restore-packages-config` command line for `packages.config` projects.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use serde::Deserialize;

use crate::process::ProcessSpec;

/// Methods of the host the UI may call (anything else is refused).
pub const METHODS: &[&str] = &[
    "nuget/sources",
    "nuget/search",
    "nuget/metadata",
    "nuget/details",
    "nuget/projects",
    "nuget/edit",
    "nuget/clearCache",
    // Packages against the new frameworks of a retargeting (issue #36).
    "nuget/frameworkCheck",
];

/// A method of the NuGet manager.
pub fn is_method(method: &str) -> bool {
    METHODS.contains(&method)
}

/// How long the UI waits: a search is short (the user types on), an edit of `packages.config`
/// projects may download several packages.
pub fn timeout(method: &str) -> Duration {
    Duration::from_secs(match method {
        "nuget/search" | "nuget/sources" | "nuget/clearCache" => 60,
        "nuget/edit" => 600,
        _ => 180,
    })
}

/// Kind of restore after an edit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RestoreKind {
    /// `dotnet restore` of a solution or a project (`PackageReference`, central versions).
    Dotnet,
    /// Missing packages of `packages.config` projects, into the solution's `packages/` folder.
    PackagesConfig,
}

fn environment() -> BTreeMap<String, String> {
    [
        ("DOTNET_CLI_UI_LANGUAGE", "en"),
        ("DOTNET_NOLOGO", "1"),
        ("DOTNET_CLI_TELEMETRY_OPTOUT", "1"),
        ("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1"),
        ("MSBUILDTERMINALLOGGER", "off"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect()
}

/// Command line of a restore, run in `cwd` (the workspace root) and read with the kit's
/// `dotnet-build` profile (`NU1101`, `NU1902`… become diagnostics). `targets`: one solution
/// or project for `dotnet`, the projects (or their `packages.config`) for `packages-config`.
pub fn restore_spec(
    dotnet: &Path,
    host_dll: &Path,
    dotnet_root: &Path,
    kind: RestoreKind,
    targets: &[&Path],
    solution: Option<&Path>,
    cwd: &Path,
) -> ProcessSpec {
    let mut env = environment();
    let args: Vec<String> = match kind {
        RestoreKind::Dotnet => {
            let mut args = vec!["restore".to_owned()];
            args.extend(
                targets
                    .iter()
                    .take(1)
                    .map(|t| t.to_string_lossy().into_owned()),
            );
            args.push("-nologo".to_owned());
            args
        }
        RestoreKind::PackagesConfig => {
            env.insert(
                "DOTNET_ROOT".to_owned(),
                dotnet_root.to_string_lossy().into_owned(),
            );
            let mut args = vec![
                host_dll.to_string_lossy().into_owned(),
                "restore-packages-config".to_owned(),
            ];
            if let Some(solution) = solution {
                args.push("--solution".to_owned());
                args.push(solution.to_string_lossy().into_owned());
            }
            args.extend(targets.iter().map(|t| t.to_string_lossy().into_owned()));
            args
        }
    };
    ProcessSpec {
        program: dotnet.to_string_lossy().into_owned(),
        args,
        cwd: cwd.to_string_lossy().into_owned(),
        env,
        profile: Some("dotnet-build".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn allows_only_the_nuget_methods() {
        assert!(is_method("nuget/search"));
        assert!(is_method("nuget/edit"));
        assert!(!is_method("solution/edit"));
        assert!(!is_method("nuget/../solution/edit"));
        assert!(timeout("nuget/edit") > timeout("nuget/search"));
    }

    #[test]
    fn builds_the_restore_command_lines() {
        let dotnet = PathBuf::from("/usr/bin/dotnet");
        let host = PathBuf::from("/app/dotnet/Baku.WorkspaceHost.dll");
        let root = PathBuf::from("/usr/lib/dotnet");
        let solution = PathBuf::from("/w/Shop.sln");
        let cwd = PathBuf::from("/w");

        let spec = restore_spec(
            &dotnet,
            &host,
            &root,
            RestoreKind::Dotnet,
            &[solution.as_path()],
            Some(&solution),
            &cwd,
        );
        assert_eq!(spec.program, "/usr/bin/dotnet");
        assert_eq!(spec.args, ["restore", "/w/Shop.sln", "-nologo"]);
        assert_eq!(spec.profile.as_deref(), Some("dotnet-build"));
        assert_eq!(spec.env["DOTNET_CLI_UI_LANGUAGE"], "en");

        let legacy = PathBuf::from("/w/Legacy/Legacy.csproj");
        let spec = restore_spec(
            &dotnet,
            &host,
            &root,
            RestoreKind::PackagesConfig,
            &[legacy.as_path()],
            Some(&solution),
            &cwd,
        );
        assert_eq!(
            spec.args,
            [
                "/app/dotnet/Baku.WorkspaceHost.dll",
                "restore-packages-config",
                "--solution",
                "/w/Shop.sln",
                "/w/Legacy/Legacy.csproj"
            ]
        );
        assert_eq!(spec.env["DOTNET_ROOT"], "/usr/lib/dotnet");
        assert_eq!(spec.cwd, "/w");
    }
}
