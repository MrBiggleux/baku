//! Structured errors `{ code, subject?, detail? }`, translated by the UI (`describeError`),
//! never displayed as raw engine text. Same contract as Gitsune and Inkoi.

use serde::Serialize;
use std::fmt;

/// Stable error codes, serialised in kebab-case and translated by the UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    /// File or folder missing.
    NotFound,
    /// Access denied by the operating system.
    PermissionDenied,
    /// File content that cannot be read (encoding, format).
    InvalidData,
    /// Operation cancelled by the user.
    Cancelled,
    /// Invalid search pattern: regular expression or glob (`detail`: why).
    InvalidPattern,
    /// A path that leaves the workspace root (`..`, absolute path, link pointing outside).
    OutsideWorkspace,
    /// The folder is not trusted: its code does not run (restricted mode, ADR 0023); `subject` is
    /// the folder.
    WorkspaceUntrusted,
    /// File too large to be opened in the editor.
    TooLarge,
    /// A file or folder of that name already exists; `subject` is its path.
    AlreadyExists,
    /// Name refused by at least one system (`/ \ : * ? " < > |`, reserved Windows names, final
    /// dot or space); `subject` is the name.
    InvalidName,
    /// A folder moved or copied into itself or one of its sub-folders; `subject` is the folder.
    IntoItself,
    /// The system trash is unavailable (network drive, no trash on this volume…); `detail` says
    /// why. The UI then offers to delete permanently.
    TrashFailed,
    /// The file changed since an operation on it was prepared (the preview of a replace in
    /// files, issue #71); `subject` is its path.
    ChangedOnDisk,
    /// A checkout would overwrite local changes (nothing done); `subject` is the branch,
    /// `detail` the files in the way, one per line.
    GitLocalChanges,
    /// Any other input / output failure.
    Io,
    /// Unexpected failure; `detail` says more.
    Internal,
    /// Network failure (connection, HTTP status); `subject` is the host.
    Network,
    /// The server did not answer in time; `subject` is the host.
    Timeout,
    /// Update impossible (manifest, download, installer launch); `detail` says more.
    UpdateFailed,
    /// Downloaded installer whose size or SHA-256 differs from the manifest; `subject` is its name.
    UpdateChecksum,
    /// Update signature missing or invalid while a public key is compiled in.
    UpdateSignature,
    /// No `dotnet` executable, or no .NET SDK usable by MSBuild; `detail` says more.
    DotnetSdkMissing,
    /// The .NET workspace host is not installed with Baku (`npm run dotnet:build` in
    /// development); `subject` is the expected path.
    DotnetHostMissing,
    /// The .NET workspace host failed (exited, protocol error); `detail` has its last messages.
    DotnetHostFailed,
    /// A tool needs a newer .NET runtime than the installed ones; `subject` is the version
    /// needed (`10.0`), `detail` the installed runtimes.
    DotnetRuntimeMissing,
    /// Downloaded tool whose size or SHA-256 differs from the manifest; `subject` is its name.
    ToolChecksum,
    /// No package of a tool for this platform, or not in the offline bundle; `subject` is its name.
    ToolUnavailable,
    /// A language server failed to start or stopped (crashed too often); `subject` is its
    /// name, `detail` its last messages.
    LspFailed,
    /// No Node.js, or none recent enough, for a Node language server; `subject` is the minimum
    /// version, `detail` the versions found.
    NodeMissing,
    /// The debug adapter failed to start, refused a request or exited; `subject` is the adapter
    /// or the request, `detail` its message.
    DebugFailed,
    /// A `dotnet` command (`dotnet new`, `dotnet sln migrate`) failed; `subject` is the command,
    /// `detail` what it printed.
    DotnetCommandFailed,
    /// The browser of a debug session (Chrome, Edge) is not installed; `subject` is its name,
    /// `detail` where Baku looked.
    BrowserMissing,
    /// A .NET Framework process cannot be debugged: netcoredbg only supports the CoreCLR
    /// (issue #73); `subject` is the process.
    NetfxNotDebuggable,
    /// arduino-cli is not installed yet (ADR 0019): the UI offers to download it.
    ArduinoCliMissing,
    /// arduino-cli failed (ADR 0019); `subject` is the command, `detail` its error.
    ArduinoCliFailed,
    /// No board is chosen for a sketch, so its language server cannot start (E-M3); `subject`
    /// is the sketch.
    ArduinoBoardMissing,
    /// The core of a sketch's board is not installed (E-M3); `subject` is the platform
    /// (`arduino:avr`).
    ArduinoCoreMissing,
    /// The core of a board has no debug recipe (AVR boards, E-M4); `subject` is the board
    /// (`arduino:avr:uno`).
    BoardNotDebuggable,
    /// probe-rs knows none of the chip names found for a board (E-M4); `subject` is the board,
    /// `detail` the names tried. A `chip` in the launch configuration settles it.
    ChipUnknown,
    /// A serial port is held by another program (Arduino IDE, a terminal) or already open in
    /// Baku (E-M2); `subject` is the port.
    SerialBusy,
    /// A serial port failed (open, settings, I/O); `subject` is the port, `detail` the error.
    SerialFailed,
    // Rust and C/C++ (ADR 0021).
    /// A tool of the machine is missing: `cargo`, `rust-analyzer` (the rustup component),
    /// `clangd`, `cmake`; `subject` is its id. Settings › Prerequisites installs it.
    NativeToolMissing,
    // Profiling (ADR 0012).
    /// The diagnostics library failed; `subject` is its code (`processNotFound`,
    /// `attachFailed`, `unsupportedRuntime`, `gcdumpFailed`…), `detail` its message.
    DiagnosticsFailed,
    // Log sources (issue #60).
    /// Loginu's .NET companion (`loginu-dotnet`) was not found; `subject` is the program.
    CompanionMissing,
    /// The .NET companion failed; `detail` has its last messages.
    CompanionFailed,
    /// The HTTP log reception is off (the .NET companion sends through it).
    IngestOff,
    // Plugins (ADR 0010, `crate::plugins`).
    /// Manifest or package of a plugin refused; `subject` is the field or file, `detail` why.
    PluginInvalid,
    /// The plugin needs another version of Baku or of the plugin API; `subject` is the plugin,
    /// `detail` the range it asks for.
    PluginIncompatible,
    /// A plugin asked for something it was not granted; `subject` is the program, host, secret
    /// or path, `detail` the permission.
    PluginDenied,
    /// The plugin is not enabled (for this workspace), or its permissions are not approved.
    PluginDisabled,
    /// The plugin, its worker or its native side failed or stopped answering; `subject` is the
    /// plugin, `detail` what happened.
    PluginFailed,
    /// Prettier or `dotnet format` failed (issue #72); `subject` is the formatter, `detail`
    /// what it printed (a syntax error…).
    FormatFailed,
    /// The assembly of a decompiled document has no PDB, no SourceLink in it, or no file of the
    /// type that SourceLink maps (issue #78); `subject` is the assembly, `detail` which.
    SourceLinkMissing,
    /// A SourceLink address is not on a well-known source host over `https` (issue #78):
    /// nothing is downloaded; `subject` is the host.
    SourceHostDenied,
    // Code coverage (issue #77, ADR 0014).
    /// A run with coverage that this project cannot do: no collector Baku can drive (Karma,
    /// Playwright, Angular's builders), a Vitest project without `@vitest/coverage-v8` or
    /// `-istanbul`, or a debug run; `subject` is the project, `detail` the package to install
    /// (or `debug`).
    CoverageUnavailable,
    /// coverlet.console needs the built test assembly, and it was not found; `subject` is the
    /// project, `detail` where Baku looked.
    CoverageTargetMissing,
    // Entity Framework manager (ADR 0018).
    /// The EF probe is not installed with Baku (`npm run dotnet:build` in development);
    /// `subject` is the expected path.
    EfProbeMissing,
    /// The startup project (or the project of the contexts) is not built; `subject` is the
    /// assembly Baku looked for.
    EfNotBuilt,
    /// The model cannot be read on this system: an application on the .NET Framework
    /// (`detail`: `netfx`), a startup project that is not an application (`no-runtimeconfig`),
    /// or an operation EF6 does not have (`ef6-operation`); `subject` is the project.
    EfUnsupported,
    /// Tests of a legacy .NET Framework project that cannot run here: `detail` is `not-built`
    /// (no built assembly found), `debug` (netcoredbg debugs the CoreCLR only) or `windows`
    /// (the .NET Framework test host needs Windows); `subject` is the project.
    TestsNetfx,
    /// The probe failed before writing its result; `detail` has its last messages.
    EfProbeFailed,
    /// `dotnet-ef` is not installed (local tool manifest or global tool).
    EfToolMissing,
    /// A `dotnet ef` / `ef6` command failed; `subject` is the command, `detail` its errors.
    EfCommandFailed,
    // Windows Workflow Foundation 3 migration assistant (ADR 0020).
    /// The WF3 reader is not installed with Baku (`npm run dotnet:build` in development);
    /// `subject` is the expected path.
    Wf3ReaderMissing,
    /// The WF3 reader failed before writing its result; `subject` is the project, `detail` its
    /// last messages.
    Wf3ReadFailed,
    /// A coded error of the Bestiaire kit, kept as the kit names it (camelCase:
    /// `tokenRejected`, `projectNotFound`…) and translated by the UI with the kit's codes
    /// (`connectorErrors`, `analysisErrors`). Serialised as the bare code.
    #[serde(untagged)]
    Kit(&'static str),
}

/// Error returned by the engine and sent as is to the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Error {
    pub code: ErrorCode,
    /// What the error is about (a path, a project name…).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    /// Technical detail, shown under the translated message.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl Error {
    pub fn new(code: ErrorCode) -> Self {
        Self {
            code,
            subject: None,
            detail: None,
        }
    }

    pub fn subject(mut self, subject: impl Into<String>) -> Self {
        self.subject = Some(subject.into());
        self
    }

    pub fn detail(mut self, detail: impl fmt::Display) -> Self {
        self.detail = Some(detail.to_string());
        self
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}", self.code)?;
        if let Some(subject) = &self.subject {
            write!(f, " ({subject})")?;
        }
        if let Some(detail) = &self.detail {
            write!(f, ": {detail}")?;
        }
        Ok(())
    }
}

impl std::error::Error for Error {}

/// Errors of the kit's analyses (issue #52): same code, subject and detail.
impl From<bestiaire_analysis::Error> for Error {
    fn from(e: bestiaire_analysis::Error) -> Self {
        Self {
            code: ErrorCode::Kit(e.code.as_str()),
            subject: e.subject,
            detail: e.detail,
        }
    }
}

/// Errors of the kit's coverage readers (issue #77): same code, subject and detail.
impl From<bestiaire_coverage::Error> for Error {
    fn from(e: bestiaire_coverage::Error) -> Self {
        Self {
            code: ErrorCode::Kit(e.code.as_str()),
            subject: e.subject,
            detail: e.detail,
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        let code = match error.kind() {
            std::io::ErrorKind::NotFound => ErrorCode::NotFound,
            std::io::ErrorKind::PermissionDenied => ErrorCode::PermissionDenied,
            std::io::ErrorKind::InvalidData => ErrorCode::InvalidData,
            _ => ErrorCode::Io,
        };
        Error::new(code).detail(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialises_codes_in_kebab_case_without_empty_fields() {
        let error = Error::new(ErrorCode::PermissionDenied).subject("a.sln");
        let json = serde_json::to_value(&error).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "permission-denied", "subject": "a.sln" })
        );
    }

    #[test]
    fn passes_the_codes_of_the_kit_as_they_are() {
        let error = Error::new(ErrorCode::Kit("issueNotFound")).subject("SHOP-1");
        let json = serde_json::to_value(&error).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "issueNotFound", "subject": "SHOP-1" })
        );
    }

    #[test]
    fn maps_io_errors() {
        let io = std::io::Error::new(std::io::ErrorKind::NotFound, "missing");
        let error = Error::from(io);
        assert_eq!(error.code, ErrorCode::NotFound);
        assert_eq!(error.detail.as_deref(), Some("missing"));
    }

    #[test]
    fn keeps_the_codes_of_the_kit() {
        let kit = bestiaire_analysis::Error::new(bestiaire_analysis::ErrorCode::ProjectNotFound)
            .subject("acme:shop");
        let json = serde_json::to_value(Error::from(kit)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "projectNotFound", "subject": "acme:shop" })
        );
    }
}
