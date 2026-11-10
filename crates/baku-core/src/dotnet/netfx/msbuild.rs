//! Visual Studio's MSBuild for .NET Framework projects (issue #69). The .NET SDK's MSBuild sets
//! `VSToolsPath` to its own folder, where the targets of Visual Studio (T4, web applications…)
//! do not exist: an unconditional import of them fails with `MSB4019`. On Windows, Baku builds
//! the targets with .NET Framework projects with the `MSBuild.exe` of Visual Studio or of its
//! Build Tools, found by `vswhere`, as Visual Studio and Rider do; without it (and on macOS and
//! Linux), the compile check of the parent module builds them.
//!
//! The console output of `MSBuild.exe` has the format of `dotnet build` (same MSBuild, same
//! console logger): it is read by the kit's `dotnet-build` profile.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::process::ProcessSpec;
use crate::tasks::BuildAction;

/// Setting "MSBuild for .NET Framework" (`netfxBuild` of the UI).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NetfxSetting {
    /// Visual Studio's MSBuild when it is installed (Windows), the compile check otherwise.
    #[default]
    Auto,
    /// Always Visual Studio's MSBuild: its absence is an error.
    VisualStudio,
    /// Always the compile check, even on Windows with Visual Studio.
    CompileCheck,
    /// Nothing special: the usual `dotnet build` (fails on Visual Studio-only targets).
    Dotnet,
}

/// What builds a target with .NET Framework projects.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Builder {
    /// The compile check: the .NET SDK alone, outputs in Baku's cache.
    #[default]
    CompileCheck,
    /// `MSBuild.exe` of Visual Studio or of its Build Tools (Windows).
    VisualStudio,
}

/// The builder of a target with .NET Framework projects for a setting, on Windows or not, with
/// Visual Studio's MSBuild found or not; `None`: the usual `dotnet build`. Pure: tested on
/// every system.
pub fn choose(setting: NetfxSetting, windows: bool, msbuild_found: bool) -> Option<Builder> {
    match setting {
        NetfxSetting::Dotnet => None,
        NetfxSetting::CompileCheck => Some(Builder::CompileCheck),
        // Chosen explicitly: a missing MSBuild is said, not replaced.
        NetfxSetting::VisualStudio => Some(Builder::VisualStudio),
        NetfxSetting::Auto if windows && msbuild_found => Some(Builder::VisualStudio),
        NetfxSetting::Auto => Some(Builder::CompileCheck),
    }
}

/// The `MSBuild.exe` printed by `vswhere -find MSBuild\**\Bin\MSBuild.exe`: the first path
/// that names it (one per line; a byte order mark, blank lines and messages are ignored).
pub fn parse_vswhere(output: &str) -> Option<PathBuf> {
    output
        .lines()
        .map(|line| line.trim_start_matches('\u{feff}').trim())
        .find(|line| {
            let lower = line.to_ascii_lowercase().replace('/', "\\");
            lower.ends_with("\\msbuild.exe") && (lower.contains(":\\") || lower.starts_with("\\\\"))
        })
        .map(PathBuf::from)
}

/// `vswhere.exe` of the Visual Studio Installer (`%ProgramFiles(x86)%`, installed with every
/// Visual Studio and Build Tools since 2017).
fn vswhere() -> Option<PathBuf> {
    ["ProgramFiles(x86)", "ProgramFiles"]
        .into_iter()
        .filter_map(|name| std::env::var_os(name).filter(|v| !v.is_empty()))
        .map(|dir| {
            PathBuf::from(dir)
                .join("Microsoft Visual Studio")
                .join("Installer")
                .join("vswhere.exe")
        })
        .find(|path| path.is_file())
}

/// Every `MSBuild.exe` printed by `vswhere -find` (one per line, newest instance first with
/// `-sort`).
pub fn parse_vswhere_all(output: &str) -> Vec<PathBuf> {
    output
        .lines()
        .map(|line| line.trim_start_matches('\u{feff}').trim())
        .filter(|line| {
            let lower = line.to_ascii_lowercase().replace('/', "\\");
            lower.ends_with("\\msbuild.exe") && (lower.contains(":\\") || lower.starts_with("\\\\"))
        })
        .map(PathBuf::from)
        .collect()
}

/// The .NET SDK resolver next to an `MSBuild.exe` (`SdkResolvers/Microsoft.DotNet.MSBuildSdkResolver`):
/// without it (Build Tools without the .NET workload), an SDK-style project fails with MSB4236
/// "The SDK 'Microsoft.NET.Sdk' specified could not be found".
pub fn has_sdk_resolver(msbuild: &Path) -> bool {
    msbuild.parent().is_some_and(|bin| {
        bin.join("SdkResolvers")
            .join("Microsoft.DotNet.MSBuildSdkResolver")
            .is_dir()
    })
}

/// The `MSBuild.exe` to use among those found (newest first): the newest with the .NET SDK
/// resolver, else the newest.
pub fn choose_msbuild(found: &[PathBuf]) -> Option<PathBuf> {
    let present: Vec<&PathBuf> = found.iter().filter(|p| p.is_file()).collect();
    present
        .iter()
        .find(|p| has_sdk_resolver(p))
        .or(present.first())
        .map(|p| (*p).clone())
}

/// Last `MSBuild.exe` found (asked again when it disappears, and while none is found: Visual
/// Studio may be installed while Baku runs).
static FOUND: Mutex<Option<PathBuf>> = Mutex::new(None);

/// `MSBuild.exe` of Visual Studio or its Build Tools (prereleases included, the newest instance
/// with the .NET SDK resolver first: [`choose_msbuild`]); `None` outside Windows or without one. Runs
/// `vswhere` (a fraction of a second) unless the last answer still exists.
pub fn locate() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let mut found = FOUND.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(path) = found.as_ref().filter(|p| p.is_file()) {
        return Some(path.clone());
    }
    let mut command = std::process::Command::new(vswhere()?);
    command.args([
        "-sort",
        "-prerelease",
        "-products",
        "*",
        "-requires",
        "Microsoft.Component.MSBuild",
        "-find",
        "MSBuild\\**\\Bin\\MSBuild.exe",
        "-utf8",
        "-nologo",
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashing.
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    let path = choose_msbuild(&parse_vswhere_all(&String::from_utf8_lossy(&output.stdout)));
    found.clone_from(&path);
    path
}

/// Tells Visual Studio's MSBuild which .NET SDK resolves `Sdk="Microsoft.NET.Sdk"` (the
/// installation Baku uses, which has SDKs): its resolver otherwise takes the first `dotnet` of the
/// `PATH`, which may be the x86 one without SDK (MSB4236), while Visual Studio finds the x64 one.
pub fn use_dotnet(spec: &mut ProcessSpec, dotnet_root: &Path) {
    spec.env.insert(
        "DOTNET_MSBUILD_SDK_RESOLVER_CLI_DIR".to_owned(),
        dotnet_root.to_string_lossy().into_owned(),
    );
}

/// Visual Studio's T4 command line (`TextTransform.exe`, the "Text Template Transformation"
/// component) and the folders its templates include from (`<#@ include file="…" #>` resolved
/// as Visual Studio does, `EF.Utility.CS.ttinclude` of Entity Framework's tools among them).
/// It runs on the .NET Framework: templates of .NET Framework projects (Entity Framework 4 to 6
/// models with `System.Data.Entity.Design`) work there, not with dotnet-t4.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualStudioT4 {
    /// `None`: the component is not installed (the include folders still help dotnet-t4).
    pub text_transform: Option<PathBuf>,
    pub include_folders: Vec<PathBuf>,
}

/// Folders below `Common7/IDE/Extensions` that hold `.ttinclude` files (a few levels deep).
fn include_folders(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut has_include = false;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if depth < 6 {
                include_folders(&path, depth + 1, out);
            }
        } else if path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("ttinclude"))
        {
            has_include = true;
        }
    }
    if has_include {
        out.push(dir.to_owned());
    }
}

/// The T4 tools of a Visual Studio installation folder; `None` when it has neither.
pub fn t4_of_installation(installation: &Path) -> Option<VisualStudioT4> {
    let ide = installation.join("Common7").join("IDE");
    let text_transform = Some(ide.join("TextTransform.exe")).filter(|p| p.is_file());
    let mut folders = Vec::new();
    include_folders(&ide.join("Extensions"), 0, &mut folders);
    folders.sort();
    (text_transform.is_some() || !folders.is_empty()).then_some(VisualStudioT4 {
        text_transform,
        include_folders: folders,
    })
}

/// Last T4 tools found (searched once per installation: the include folders are a walk).
static T4: Mutex<Option<(PathBuf, Option<VisualStudioT4>)>> = Mutex::new(None);

/// The T4 tools of the latest Visual Studio (Windows); `None` elsewhere or without one.
pub fn t4_tools() -> Option<VisualStudioT4> {
    if !cfg!(windows) {
        return None;
    }
    let mut command = std::process::Command::new(vswhere()?);
    command.args([
        "-latest",
        "-prerelease",
        "-products",
        "*",
        "-property",
        "installationPath",
        "-utf8",
        "-nologo",
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    let installation = String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|l| l.trim_start_matches('\u{feff}').trim().to_owned())
        .find(|l| !l.is_empty())
        .map(PathBuf::from)?;
    let mut cached = T4.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((dir, tools)) = cached.as_ref() {
        if *dir == installation {
            return tools.clone();
        }
    }
    let tools = t4_of_installation(&installation);
    *cached = Some((installation, tools.clone()));
    tools
}

/// `MSBuild.exe <target> -restore -t:<action> …`, run in the folder of the target: restore
/// (PackageReference and `packages.config`), parallel build, the solution configuration and
/// platform, minimal verbosity with full paths and a summary, in English.
/// Folder of the solution a project belongs to: the nearest parent folder (the project's own
/// included, five levels at most) holding a `.sln` or `.slnx`; `None` for a solution itself
/// (MSBuild then sets `SolutionDir`) or a project outside any solution.
pub fn solution_dir(target: &Path) -> Option<std::path::PathBuf> {
    let is_solution = |p: &Path| {
        p.extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("sln") || e.eq_ignore_ascii_case("slnx"))
    };
    if is_solution(target) {
        return None;
    }
    target.ancestors().skip(1).take(6).find_map(|dir| {
        std::fs::read_dir(dir)
            .ok()?
            .flatten()
            .any(|entry| is_solution(&entry.path()))
            .then(|| dir.to_path_buf())
    })
}

pub fn command_line(
    msbuild: &Path,
    target: &Path,
    action: BuildAction,
    configuration: Option<&str>,
    cwd: &Path,
) -> ProcessSpec {
    let mut args = vec![target.to_string_lossy().into_owned()];
    // A clean needs no restore (as `dotnet clean`).
    if action != BuildAction::Clean {
        args.extend(["-restore".into(), "-p:RestorePackagesConfig=true".into()]);
        // A project built alone (before a debug session): NuGet's `packages.config` restore
        // needs the solution's folder, its `packages/` and its nuget.config; without it,
        // "No solution found. Restore against a solution or pass in /p:SolutionDir".
        if let Some(dir) = solution_dir(target) {
            let mut dir = dir.to_string_lossy().into_owned();
            if !dir.ends_with(['\\', '/']) {
                dir.push(std::path::MAIN_SEPARATOR);
            }
            args.push(format!("-p:SolutionDir={dir}"));
        }
    }
    args.push(
        match action {
            BuildAction::Build => "-t:Build",
            BuildAction::Rebuild => "-t:Rebuild",
            BuildAction::Clean => "-t:Clean",
        }
        .into(),
    );
    args.extend(
        [
            "-m",
            "-nologo",
            "-v:m",
            "-clp:Summary",
            "-p:GenerateFullPaths=true",
        ]
        .map(str::to_owned),
    );
    if let Some((name, platform)) = configuration
        .map(|c| c.split_once('|').unwrap_or((c, "")))
        .filter(|(name, _)| !name.trim().is_empty())
    {
        args.push(format!("-p:Configuration={}", name.trim()));
        // A solution's `Any CPU` is its default, and a project's platform is `AnyCPU`.
        let platform = platform.trim();
        if !platform.is_empty() && !platform.eq_ignore_ascii_case("Any CPU") {
            args.push(format!("-p:Platform={platform}"));
        }
    }
    let env = [
        // Messages in English whatever the language packs of Visual Studio (read by the profile).
        ("VSLANG", "1033"),
        ("DOTNET_CLI_UI_LANGUAGE", "en"),
        ("MSBUILDTERMINALLOGGER", "off"),
        ("DOTNET_CLI_TELEMETRY_OPTOUT", "1"),
        ("DOTNET_NOLOGO", "1"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect();
    ProcessSpec {
        program: msbuild.to_string_lossy().into_owned(),
        args,
        cwd: cwd.to_string_lossy().into_owned(),
        env,
        profile: Some("dotnet-build".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::OutputDecoder;

    #[test]
    fn reads_the_output_of_vswhere() {
        let vs = r"C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe";
        assert_eq!(parse_vswhere(&format!("{vs}\r\n")), Some(PathBuf::from(vs)));
        // UTF-8 with a byte order mark, several lines, the first one wins.
        let insiders =
            r"C:\Program Files\Microsoft Visual Studio\18\Insiders\MSBuild\Current\Bin\MSBuild.exe";
        assert_eq!(
            parse_vswhere(&format!("\u{feff}{insiders}\r\n{vs}\r\n")),
            Some(PathBuf::from(insiders))
        );
        // Build Tools 2017 (`15.0`), non-ASCII user folder, other case.
        let tools = r"D:\Outils de développement\Microsoft Visual Studio\2017\BuildTools\MSBuild\15.0\Bin\msbuild.EXE";
        assert_eq!(
            parse_vswhere(&format!("\n  {tools}  \n")),
            Some(PathBuf::from(tools))
        );
        // Nothing installed, a logo or an error message.
        for nothing in [
            "",
            "\r\n",
            "Visual Studio Locator version 3.1.7+f39851e70f [query version 3.13.2069.62962]\r\nCopyright (C) Microsoft Corporation. All rights reserved.\r\n",
            "Error 0x57: Unknown parameter: utf8",
            "MSBuild.exe",
        ] {
            assert_eq!(parse_vswhere(nothing), None, "{nothing:?}");
        }
    }

    #[test]
    fn chooses_the_builder_per_platform_and_setting() {
        use Builder::{CompileCheck, VisualStudio};
        // (setting, Windows, MSBuild found) → builder.
        let cases = [
            (NetfxSetting::Auto, true, true, Some(VisualStudio)),
            (NetfxSetting::Auto, true, false, Some(CompileCheck)),
            (NetfxSetting::Auto, false, false, Some(CompileCheck)),
            (NetfxSetting::Auto, false, true, Some(CompileCheck)),
            (NetfxSetting::VisualStudio, true, true, Some(VisualStudio)),
            (NetfxSetting::VisualStudio, true, false, Some(VisualStudio)),
            (NetfxSetting::VisualStudio, false, false, Some(VisualStudio)),
            (NetfxSetting::CompileCheck, true, true, Some(CompileCheck)),
            (NetfxSetting::CompileCheck, false, false, Some(CompileCheck)),
            (NetfxSetting::Dotnet, true, true, None),
            (NetfxSetting::Dotnet, false, false, None),
        ];
        for (setting, windows, found, expected) in cases {
            assert_eq!(
                choose(setting, windows, found),
                expected,
                "{setting:?} windows {windows} found {found}"
            );
        }
        assert_eq!(NetfxSetting::default(), NetfxSetting::Auto);
        assert_eq!(
            serde_json::to_value(NetfxSetting::VisualStudio).unwrap(),
            "visual-studio"
        );
        assert_eq!(
            serde_json::from_value::<NetfxSetting>("compile-check".into()).unwrap(),
            NetfxSetting::CompileCheck
        );
    }

    #[test]
    fn builds_the_command_line_of_visual_studio_msbuild() {
        let msbuild = Path::new(r"C:\VS\MSBuild\Current\Bin\MSBuild.exe");
        let sln = Path::new(r"C:\src\Shop\Shop.sln");
        let spec = command_line(
            msbuild,
            sln,
            BuildAction::Rebuild,
            Some("Release|x64"),
            Path::new(r"C:\src\Shop"),
        );
        assert_eq!(spec.program, msbuild.to_string_lossy());
        assert_eq!(
            spec.args,
            [
                r"C:\src\Shop\Shop.sln",
                "-restore",
                "-p:RestorePackagesConfig=true",
                "-t:Rebuild",
                "-m",
                "-nologo",
                "-v:m",
                "-clp:Summary",
                "-p:GenerateFullPaths=true",
                "-p:Configuration=Release",
                "-p:Platform=x64",
            ]
        );
        assert_eq!(spec.cwd, r"C:\src\Shop");
        assert_eq!(spec.profile.as_deref(), Some("dotnet-build"));
        assert_eq!(spec.env["VSLANG"], "1033");

        let clean = command_line(
            msbuild,
            sln,
            BuildAction::Clean,
            Some("Debug|Any CPU"),
            Path::new(r"C:\src\Shop"),
        );
        assert_eq!(
            clean.args,
            [
                r"C:\src\Shop\Shop.sln",
                "-t:Clean",
                "-m",
                "-nologo",
                "-v:m",
                "-clp:Summary",
                "-p:GenerateFullPaths=true",
                "-p:Configuration=Debug",
            ]
        );
    }

    /// A project built alone gets its solution's folder (packages.config restore).
    #[test]
    fn a_project_built_alone_gets_its_solution_dir() {
        let work = tempfile::tempdir().unwrap();
        let root = work.path().join("Shop");
        let web = root.join("src").join("Shop.Web");
        std::fs::create_dir_all(&web).unwrap();
        std::fs::write(root.join("Shop.sln"), "").unwrap();
        let project = web.join("Shop.Web.csproj");
        std::fs::write(&project, "<Project />").unwrap();
        assert_eq!(solution_dir(&project).as_deref(), Some(root.as_path()));
        assert_eq!(solution_dir(&root.join("Shop.sln")), None);

        let msbuild = Path::new("MSBuild.exe");
        let spec = command_line(msbuild, &project, BuildAction::Build, None, &web);
        let expected = format!(
            "-p:SolutionDir={}{}",
            root.display(),
            std::path::MAIN_SEPARATOR
        );
        assert!(spec.args.contains(&expected), "{:?}", spec.args);
        // A clean restores nothing.
        let clean = command_line(msbuild, &project, BuildAction::Clean, None, &web);
        assert!(!clean.args.iter().any(|a| a.starts_with("-p:SolutionDir")));

        let alone = work.path().join("Lonely").join("Lonely.csproj");
        std::fs::create_dir_all(alone.parent().unwrap()).unwrap();
        std::fs::write(&alone, "<Project />").unwrap();
        assert_eq!(solution_dir(&alone), None);
    }

    /// The console output of Visual Studio's MSBuild (`-v:m -clp:Summary`, Windows paths) is
    /// read by the `dotnet-build` profile as that of `dotnet build`.
    #[test]
    fn the_dotnet_build_profile_reads_visual_studio_msbuild() {
        let output = concat!(
            "  Restored C:\\src\\Shop\\Shop.Web\\Shop.Web.csproj (in 1,2 sec).\r\n",
            "  Shop.Core -> C:\\src\\Shop\\Shop.Core\\bin\\Debug\\Shop.Core.dll\r\n",
            "C:\\src\\Shop\\Shop.Web\\Controllers\\HomeController.cs(14,13): error CS0246: The type or namespace name 'Foo' could not be found (are you missing a using directive or an assembly reference?) [C:\\src\\Shop\\Shop.Web\\Shop.Web.csproj]\r\n",
            "C:\\src\\Shop\\Shop.Web\\Shop.Web.csproj(312,5): warning MSB3245: Could not resolve this reference. [C:\\src\\Shop\\Shop.Web\\Shop.Web.csproj]\r\n",
            "MSBUILD : error MSB1009: Project file does not exist.\r\n",
            "\r\n",
            "Build FAILED.\r\n",
            "    1 Warning(s)\r\n",
            "    2 Error(s)\r\n",
        );
        let mut decoder = OutputDecoder::new(Some("dotnet-build")).unwrap();
        let mut entries = decoder.push(output, false);
        entries.extend(decoder.flush());
        let error = entries
            .iter()
            .find(|e| e.code.as_deref() == Some("CS0246"))
            .unwrap();
        assert_eq!(
            error.file.as_deref(),
            Some(r"C:\src\Shop\Shop.Web\Controllers\HomeController.cs")
        );
        assert_eq!((error.line, error.column), (Some(14), Some(13)));
        assert_eq!(error.level.as_deref(), Some("ERROR"));
        assert_eq!(
            error.project.as_deref(),
            Some(r"C:\src\Shop\Shop.Web\Shop.Web.csproj")
        );
        let warning = entries
            .iter()
            .find(|e| e.code.as_deref() == Some("MSB3245"))
            .unwrap();
        assert_eq!(warning.level.as_deref(), Some("WARN"));
        assert_eq!(warning.line, Some(312));
        let tool = entries
            .iter()
            .find(|e| e.code.as_deref() == Some("MSB1009"))
            .unwrap();
        assert_eq!(tool.level.as_deref(), Some("ERROR"));
        let failed = entries.iter().find(|e| e.text == "Build FAILED.").unwrap();
        assert_eq!(failed.level.as_deref(), Some("ERROR"));
    }

    #[test]
    fn finds_the_t4_tools_of_an_installation() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert_eq!(t4_of_installation(root), None);
        let ef =
            root.join("Common7/IDE/Extensions/Microsoft/Entity Framework Tools/Templates/Includes");
        std::fs::create_dir_all(&ef).unwrap();
        std::fs::write(ef.join("EF.Utility.CS.ttinclude"), "").unwrap();
        std::fs::create_dir_all(root.join("Common7/IDE/Extensions/Other")).unwrap();
        std::fs::write(root.join("Common7/IDE/Extensions/Other/readme.txt"), "").unwrap();
        assert_eq!(
            t4_of_installation(root),
            Some(VisualStudioT4 {
                text_transform: None,
                include_folders: vec![ef.clone()],
            })
        );
        std::fs::write(root.join("Common7/IDE/TextTransform.exe"), "").unwrap();
        assert_eq!(
            t4_of_installation(root).unwrap().text_transform,
            Some(root.join("Common7/IDE/TextTransform.exe"))
        );
    }

    #[test]
    fn prefers_an_msbuild_with_the_dotnet_sdk_resolver() {
        let dir = tempfile::tempdir().unwrap();
        let tools = dir
            .path()
            .join("BuildTools/MSBuild/Current/Bin/MSBuild.exe");
        let community = dir.path().join("Community/MSBuild/Current/Bin/MSBuild.exe");
        for exe in [&tools, &community] {
            std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
            std::fs::write(exe, "").unwrap();
        }
        // Build Tools without the .NET workload, newest: Community has the resolver.
        std::fs::create_dir_all(
            community
                .parent()
                .unwrap()
                .join("SdkResolvers/Microsoft.DotNet.MSBuildSdkResolver"),
        )
        .unwrap();
        let found = vec![tools.clone(), community.clone()];
        assert!(!has_sdk_resolver(&tools));
        assert_eq!(choose_msbuild(&found), Some(community));
        assert_eq!(choose_msbuild(&found[..1]), Some(tools));
        assert_eq!(choose_msbuild(&[dir.path().join("gone/MSBuild.exe")]), None);
        let output = "C:\\VS\\18\\Insiders\\MSBuild\\Current\\Bin\\MSBuild.exe\r\nC:\\VS\\2022\\Community\\MSBuild\\Current\\Bin\\MSBuild.exe\r\nnoise\r\n";
        assert_eq!(parse_vswhere_all(output).len(), 2);

        let mut spec = command_line(
            Path::new("MSBuild.exe"),
            Path::new("C:/w/A.sln"),
            BuildAction::Build,
            None,
            Path::new("C:/w"),
        );
        use_dotnet(&mut spec, Path::new("C:/Program Files/dotnet"));
        assert_eq!(
            spec.env["DOTNET_MSBUILD_SDK_RESOLVER_CLI_DIR"],
            "C:/Program Files/dotnet"
        );
    }
}
