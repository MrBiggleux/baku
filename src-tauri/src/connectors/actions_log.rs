//! Log of a GitHub Actions job rendered by the log engine (ADR 0005: Baku shows the Actions
//! logs). The kit's `job_log` gives the text (end kept beyond 32 MB); each line loses GitHub's
//! timestamp, its workflow command (`##[error]`, `##[warning]`, `##[group]`…) becomes a level,
//! and the line is decoded as a build's output (`dotnet-build` profile of `bestiaire-logparse`:
//! ANSI colours, MSBuild `file(line,col)` locations), the same entries as the Output panel.

use baku_core::process::{OutputDecoder, OutputEntry};
use bestiaire_connectors::{Connector, Error, ErrorCode};
use serde::Serialize;
use serde_json::Value;

/// Lines kept, as an output channel (the end of a longer log).
pub const MAX_ENTRIES: usize = 50_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobEntries {
    pub job_id: u64,
    pub entries: Vec<OutputEntry>,
    /// The start of the log was dropped (by GitHub's 32 MB limit or `MAX_ENTRIES`).
    pub truncated: bool,
}

/// `job_log` of the kit, decoded. Input: `{ accountId?, repo, jobId }`.
pub async fn job_entries(github: &dyn Connector, input: Value) -> Result<Value, Error> {
    let log = github.invoke("job_log", input).await?;
    let text = log["text"].as_str().unwrap_or_default();
    let (entries, dropped) = decode(text)?;
    let result = JobEntries {
        job_id: log["jobId"].as_u64().unwrap_or_default(),
        entries,
        truncated: dropped || log["truncated"].as_bool().unwrap_or(false),
    };
    serde_json::to_value(result).map_err(|e| Error::new(ErrorCode::UnexpectedResponse).detail(e))
}

/// `2026-11-03T10:15:02.1234567Z ` at the start of every line of a job log.
fn strip_timestamp(line: &str) -> &str {
    let bytes = line.as_bytes();
    let looks_like = bytes.len() > 20
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes[10] == b'T'
        && bytes[..4].iter().all(u8::is_ascii_digit);
    if !looks_like {
        return line;
    }
    match line.find("Z ") {
        Some(end) if end < 40 => &line[end + 2..],
        _ => line,
    }
}

/// Workflow command at the start of a line: its level and the text left.
fn workflow_command(line: &str) -> (Option<&'static str>, &str) {
    const COMMANDS: [(&str, Option<&str>); 7] = [
        ("##[error]", Some("ERROR")),
        ("##[warning]", Some("WARN")),
        ("##[notice]", Some("INFO")),
        ("##[debug]", Some("DEBUG")),
        ("##[group]", None),
        ("##[endgroup]", None),
        ("##[command]", None),
    ];
    for (prefix, level) in COMMANDS {
        if let Some(rest) = line.strip_prefix(prefix) {
            return (level, rest);
        }
    }
    (None, line)
}

/// Entries of a job log, and whether its start was dropped beyond [`MAX_ENTRIES`].
pub fn decode(text: &str) -> Result<(Vec<OutputEntry>, bool), Error> {
    let mut decoder = OutputDecoder::new(Some("dotnet-build"))
        .map_err(|e| Error::new(ErrorCode::Failed).detail(e))?;
    let mut entries: Vec<OutputEntry> = Vec::new();
    let mut dropped = false;
    for raw in text.lines() {
        let (level, line) = workflow_command(strip_timestamp(raw));
        // `##[endgroup]` alone: nothing to show.
        if line.is_empty() && raw.contains("##[endgroup]") {
            continue;
        }
        let mut decoded = decoder.push(&format!("{line}\n"), false);
        decoded.extend(decoder.flush());
        for mut entry in decoded {
            if let Some(level) = level {
                entry.level = Some(level.to_owned());
            }
            entries.push(entry);
        }
        if entries.len() > MAX_ENTRIES * 2 {
            entries.drain(..entries.len() - MAX_ENTRIES);
            dropped = true;
        }
    }
    if entries.len() > MAX_ENTRIES {
        entries.drain(..entries.len() - MAX_ENTRIES);
        dropped = true;
    }
    Ok((entries, dropped))
}
