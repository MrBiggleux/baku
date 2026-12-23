//! The HTTPS development certificate of ASP.NET Core (`dotnet dev-certs https`): Kestrel does not
//! start on an `https://` address without it. Baku only reads its state here; creating and
//! trusting it is a command the user accepts, run in the Output panel (store/devCertificate.ts).

use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

/// State of the certificate for the current user.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DevCertificate {
    /// There, and trusted by the system.
    Trusted,
    /// There: applications start, the browser warns.
    Untrusted,
    /// Absent, expired or unusable: an application on HTTPS does not start.
    Missing,
    /// No .NET SDK, or an answer Baku does not know: nothing to say to the user.
    Unknown,
}

/// The tool answers in less than a second; macOS asks its keychain.
const TIMEOUT: Duration = Duration::from_secs(10);

/// Exit codes of `dotnet dev-certs https --check --trust`.
fn state_of(code: Option<i32>) -> DevCertificate {
    match code {
        Some(0) => DevCertificate::Trusted,
        // No valid certificate, or one whose key cannot be read (macOS).
        Some(6 | 9) => DevCertificate::Missing,
        Some(7) => DevCertificate::Untrusted,
        _ => DevCertificate::Unknown,
    }
}

/// Reads the state of the certificate; changes nothing on the machine.
pub fn check() -> DevCertificate {
    let Some(dotnet) = super::locate().filter(|d| !d.sdks.is_empty()) else {
        return DevCertificate::Unknown;
    };
    let mut command = Command::new(&dotnet.executable);
    super::locate::quiet(&mut command)
        .args(["dev-certs", "https", "--check", "--trust"])
        // The first command of a new SDK would create the certificate by itself, without a word.
        .env("DOTNET_GENERATE_ASPNET_CERTIFICATE", "false")
        // Not the folder of a workspace, whose `global.json` may name an SDK that is not there.
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let Ok(mut child) = command.spawn() else {
        return DevCertificate::Unknown;
    };
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return state_of(status.code()),
            Ok(None) if started.elapsed() < TIMEOUT => {
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return DevCertificate::Unknown;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_exit_codes() {
        assert_eq!(state_of(Some(0)), DevCertificate::Trusted);
        assert_eq!(state_of(Some(6)), DevCertificate::Missing);
        assert_eq!(state_of(Some(7)), DevCertificate::Untrusted);
        assert_eq!(state_of(Some(9)), DevCertificate::Missing);
        assert_eq!(state_of(Some(1)), DevCertificate::Unknown);
        assert_eq!(state_of(None), DevCertificate::Unknown);
        assert_eq!(
            serde_json::to_string(&DevCertificate::Untrusted).unwrap(),
            "\"untrusted\""
        );
    }
}
