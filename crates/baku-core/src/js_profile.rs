//! CPU profiles of JavaScript (ADR 0012): the `.cpuprofile` js-debug records for a Node process
//! or a browser page (`startProfile` / `stopProfile`), read by the Bestiaire kit
//! (`bestiaire_logparse::cpu_profile`) and folded into the shape of a .NET profile, so that the
//! Profiler shows it the same way (flame graph, call tree, hot spots, AI analysis).

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use crate::{Error, ErrorCode};

/// A profile as the Profiler reads it (`CpuProfile` of `src/lib/types.ts`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CpuProfile {
    pub process: String,
    pub pid: u32,
    pub samples: u64,
    pub windows: u32,
    pub seconds: f64,
    pub stacks: Vec<Stack>,
}

/// A folded stack (`root;…;leaf`), its samples and its time (ms).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Stack {
    pub frames: String,
    pub samples: u64,
    pub weight: f64,
}

/// The heaviest stacks kept (as the diagnostics host does for .NET).
const MAX_STACKS: usize = 20_000;

/// Reads a V8 `.cpuprofile` (or any profile the kit reads) as a profile named `process`.
pub fn read(path: &Path, process: &str) -> Result<CpuProfile, Error> {
    let data = std::fs::read(path)?;
    parse(&data, process)
}

pub fn parse(data: &[u8], process: &str) -> Result<CpuProfile, Error> {
    let lines = bestiaire_logparse::cpu_profile::convert(data).map_err(|e| {
        Error::new(ErrorCode::Internal)
            .subject("cpuprofile")
            .detail(e)
    })?;
    let mut stacks: HashMap<String, (u64, f64)> = HashMap::new();
    let mut end_ms = 0.0_f64;
    for line in lines {
        let Ok(event) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let frames = event["frames"].as_str().unwrap_or_default();
        if frames.is_empty() {
            continue;
        }
        let samples = event["samples"].as_u64().unwrap_or(0);
        let weight = event["weight"].as_f64().unwrap_or(0.0);
        let entry = stacks.entry(frames.to_owned()).or_default();
        entry.0 += samples;
        entry.1 += weight;
        end_ms = end_ms.max(event["offset"].as_f64().unwrap_or(0.0) + weight);
    }
    // V8 states its duration (µs); the kit's offsets are a fallback.
    let seconds = serde_json::from_slice::<Value>(data)
        .ok()
        .and_then(|v| Some((v["endTime"].as_f64()? - v["startTime"].as_f64()?) / 1e6))
        .filter(|s| *s > 0.0)
        .unwrap_or(end_ms / 1000.0);
    let mut stacks: Vec<Stack> = stacks
        .into_iter()
        .map(|(frames, (samples, weight))| Stack {
            frames,
            samples,
            weight: (weight * 1000.0).round() / 1000.0,
        })
        .collect();
    stacks.sort_by(|a, b| {
        b.samples
            .cmp(&a.samples)
            .then_with(|| a.frames.cmp(&b.frames))
    });
    stacks.truncate(MAX_STACKS);
    Ok(CpuProfile {
        process: process.to_owned(),
        pid: 0,
        samples: stacks.iter().map(|s| s.samples).sum(),
        windows: 1,
        seconds,
        stacks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `main` calls `hot` (3 samples) and `cold` (1 sample), 1 ms apart.
    const PROFILE: &str = r#"{
      "nodes": [
        {"id": 1, "callFrame": {"functionName": "(root)", "url": "", "lineNumber": -1, "columnNumber": -1}, "children": [2]},
        {"id": 2, "callFrame": {"functionName": "main", "url": "file:///app/index.js", "lineNumber": 0, "columnNumber": 0}, "children": [3, 4]},
        {"id": 3, "callFrame": {"functionName": "hot", "url": "file:///app/index.js", "lineNumber": 4, "columnNumber": 0}},
        {"id": 4, "callFrame": {"functionName": "cold", "url": "file:///app/index.js", "lineNumber": 9, "columnNumber": 0}}
      ],
      "startTime": 1000000, "endTime": 1004000,
      "samples": [3, 3, 4, 3], "timeDeltas": [0, 1000, 1000, 1000]
    }"#;

    #[test]
    fn folds_a_v8_profile_like_a_dotnet_one() {
        let profile = parse(PROFILE.as_bytes(), "node app.js").unwrap();
        assert_eq!(profile.process, "node app.js");
        assert_eq!(profile.samples, 4);
        assert!((profile.seconds - 0.004).abs() < 1e-9);
        let hot = profile
            .stacks
            .iter()
            .find(|s| s.frames.ends_with("hot"))
            .unwrap();
        assert_eq!(hot.samples, 3);
        assert!(hot.frames.contains("main;hot"), "{}", hot.frames);
        assert!(profile.stacks[0].frames.ends_with("hot"));
        assert!(parse(b"{}", "x").is_err());
    }
}
