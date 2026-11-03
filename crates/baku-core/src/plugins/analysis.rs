//! Findings dismissed locally, with a reason, in the workspace: `.baku/analysis.json`
//! (`{ "version": 1, "dismissed": [...] }`), so that they can be shared with the team through the
//! repository. A dismissal follows a finding by its fingerprint, so it survives edits that move
//! the code (Findings panel, `src/plugins/findings/`).

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

pub const ANALYSIS_FILE: &str = ".baku/analysis.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DismissReason {
    FalsePositive,
    WontFix,
    UsedInTests,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dismissal {
    /// `fingerprintOf` of the finding (src/plugins/findings/model.ts).
    pub fingerprint: String,
    /// `<plugin id>/<collection>`.
    pub collection: String,
    pub rule_id: String,
    pub path: String,
    pub reason: DismissReason,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    /// ISO date of the dismissal.
    pub date: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct AnalysisFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    dismissed: Vec<Dismissal>,
}

/// Dismissals of a workspace; none when the file does not exist.
pub fn read_dismissals(root: &Path) -> Result<Vec<Dismissal>, Error> {
    let path = root.join(ANALYSIS_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(Error::from(e).subject(ANALYSIS_FILE)),
    };
    let file: AnalysisFile = serde_json::from_str(&text).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject(ANALYSIS_FILE)
            .detail(e)
    })?;
    Ok(file.dismissed)
}

/// Saves the dismissals (indented JSON, sorted for stable diffs, written atomically).
pub fn write_dismissals(root: &Path, dismissed: &[Dismissal]) -> Result<(), Error> {
    let path = root.join(ANALYSIS_FILE);
    let dir = path.parent().unwrap_or(root);
    std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(ANALYSIS_FILE))?;
    let mut dismissed = dismissed.to_vec();
    dismissed.sort_by(|a, b| {
        (&a.collection, &a.path, &a.rule_id, &a.fingerprint).cmp(&(
            &b.collection,
            &b.path,
            &b.rule_id,
            &b.fingerprint,
        ))
    });
    dismissed.dedup_by(|a, b| a.collection == b.collection && a.fingerprint == b.fingerprint);
    let file = AnalysisFile {
        version: 1,
        dismissed,
    };
    let mut text = serde_json::to_string_pretty(&file)
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    text.push('\n');
    let temp = dir.join(".analysis.json.tmp");
    std::fs::write(&temp, text).map_err(|e| Error::from(e).subject(ANALYSIS_FILE))?;
    std::fs::rename(&temp, &path).map_err(|e| Error::from(e).subject(ANALYSIS_FILE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_sorted_and_deduplicated() {
        let temp = tempfile::tempdir().unwrap();
        assert!(read_dismissals(temp.path()).unwrap().is_empty());
        let one = |fingerprint: &str, path: &str| Dismissal {
            fingerprint: fingerprint.into(),
            collection: "baku.codeql/codeql".into(),
            rule_id: "cs/sql-injection".into(),
            path: path.into(),
            reason: DismissReason::FalsePositive,
            comment: Some("Parameterised upstream".into()),
            date: "2026-11-03".into(),
        };
        write_dismissals(
            temp.path(),
            &[
                one("b", "src/B.cs"),
                one("a", "src/A.cs"),
                one("a", "src/A.cs"),
            ],
        )
        .unwrap();
        let read = read_dismissals(temp.path()).unwrap();
        assert_eq!(read.len(), 2);
        assert_eq!(read[0].fingerprint, "a");
        let text = std::fs::read_to_string(temp.path().join(ANALYSIS_FILE)).unwrap();
        assert!(text.contains("\"reason\": \"false-positive\""));
        assert!(text.contains("\"ruleId\""));
        std::fs::write(temp.path().join(ANALYSIS_FILE), "{").unwrap();
        assert_eq!(
            read_dismissals(temp.path()).unwrap_err().code,
            ErrorCode::InvalidData
        );
    }
}
