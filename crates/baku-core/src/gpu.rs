//! GPU load for the profiler (ADR 0012), best effort: no portable API exists, so each system
//! has its source, and nothing is shown without one.
//!
//! - Windows: the process's own load, from the "GPU Engine" performance counters
//!   (`typeperf`, the busiest engine of the process) and its dedicated memory;
//! - Linux: NVIDIA's `nvidia-smi` (the GPU's load; the process's memory when it computes on
//!   it), else AMD's `gpu_busy_percent` in sysfs (the GPU's load);
//! - macOS: the GPU's "Device Utilization %" from `ioreg` (IOAccelerator).
//!
//! The parsers are pure and tested; the commands run with the prerequisites' timeout.

use std::path::Path;

use serde::Serialize;

use crate::prerequisites::{output, which};

/// A measure of the GPU's load.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuSample {
    /// Utilisation, 0 to 100.
    pub percent: f64,
    /// The process's own load (Windows), or the whole GPU's.
    pub per_process: bool,
    /// GPU memory of the process, in MB, when the source gives it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_mb: Option<f64>,
    /// `windows`, `nvidia`, `amd` or `macos`.
    pub source: &'static str,
}

/// The GPU's load now, for the process `pid` where the system tells it apart.
pub fn sample(pid: u32) -> Option<GpuSample> {
    if cfg!(windows) {
        return windows(pid);
    }
    if cfg!(target_os = "macos") {
        let text = output(
            &which("ioreg", &[])?,
            &["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"],
        )?;
        return parse_ioreg(&text).map(|percent| GpuSample {
            percent,
            per_process: false,
            memory_mb: None,
            source: "macos",
        });
    }
    if let Some(smi) = which("nvidia-smi", &[]) {
        let gpu = output(
            &smi,
            &[
                "--query-gpu=utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
        )
        .and_then(|text| parse_nvidia_load(&text));
        if let Some(percent) = gpu {
            let memory = output(
                &smi,
                &[
                    "--query-compute-apps=pid,used_memory",
                    "--format=csv,noheader,nounits",
                ],
            )
            .and_then(|text| parse_nvidia_memory(&text, pid));
            return Some(GpuSample {
                percent,
                per_process: false,
                memory_mb: memory,
                source: "nvidia",
            });
        }
    }
    amd(Path::new("/sys/class/drm"))
}

fn windows(pid: u32) -> Option<GpuSample> {
    let typeperf = which("typeperf", &[])?;
    let utilization = format!("\\GPU Engine(pid_{pid}_*)\\Utilization Percentage");
    let memory = format!("\\GPU Process Memory(pid_{pid}_*)\\Dedicated Usage");
    let text = output(&typeperf, &[&utilization, &memory, "-sc", "1"])?;
    parse_typeperf(&text)
}

/// `typeperf` CSV: a header of counter paths, then one row of values. The process's load is
/// its busiest engine (3D, copy, video…), its memory the sum of its adapters, in MB.
pub fn parse_typeperf(text: &str) -> Option<GpuSample> {
    let mut lines = text.lines().map(str::trim).filter(|l| l.starts_with('"'));
    let header = split_csv(lines.next()?);
    let values = split_csv(lines.next()?);
    let mut percent: Option<f64> = None;
    let mut memory: Option<f64> = None;
    for (path, value) in header.iter().zip(values.iter()).skip(1) {
        let Ok(value) = value.trim().parse::<f64>() else {
            continue;
        };
        if path.contains("\\Utilization Percentage") {
            percent = Some(percent.map_or(value, |p| p.max(value)));
        } else if path.contains("\\Dedicated Usage") {
            memory = Some(memory.unwrap_or(0.0) + value / 1_048_576.0);
        }
    }
    Some(GpuSample {
        percent: percent?.clamp(0.0, 100.0),
        per_process: true,
        memory_mb: memory,
        source: "windows",
    })
}

fn split_csv(line: &str) -> Vec<String> {
    line.split("\",\"")
        .map(|cell| cell.trim_matches('"').to_owned())
        .collect()
}

/// `nvidia-smi --query-gpu=utilization.gpu`: one line per GPU; the busiest.
pub fn parse_nvidia_load(text: &str) -> Option<f64> {
    text.lines()
        .filter_map(|l| l.trim().parse::<f64>().ok())
        .reduce(f64::max)
}

/// `nvidia-smi --query-compute-apps=pid,used_memory`: the process's memory, in MB.
pub fn parse_nvidia_memory(text: &str, pid: u32) -> Option<f64> {
    let total: f64 = text
        .lines()
        .filter_map(|l| {
            let (p, mb) = l.split_once(',')?;
            (p.trim().parse::<u32>().ok()? == pid).then(|| mb.trim().parse::<f64>().ok())?
        })
        .sum();
    (total > 0.0).then_some(total)
}

/// `ioreg -c IOAccelerator`: the first `"Device Utilization %"=N` of its statistics.
pub fn parse_ioreg(text: &str) -> Option<f64> {
    let at = text.find("\"Device Utilization %\"=")? + "\"Device Utilization %\"=".len();
    let digits: String = text[at..]
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

/// AMD (amdgpu): `card*/device/gpu_busy_percent`; the busiest card.
fn amd(drm: &Path) -> Option<GpuSample> {
    let percent = std::fs::read_dir(drm)
        .ok()?
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().starts_with("card"))
        .filter_map(|e| std::fs::read_to_string(e.path().join("device/gpu_busy_percent")).ok())
        .filter_map(|text| text.trim().parse::<f64>().ok())
        .reduce(f64::max)?;
    Some(GpuSample {
        percent,
        per_process: false,
        memory_mb: None,
        source: "amd",
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_windows_counters_of_a_process() {
        let text = r#"
"(PDH-CSV 4.0)","\\PC\GPU Engine(pid_4242_luid_0x00000000_0x0000D1A3_phys_0_eng_0_engtype_3D)\Utilization Percentage","\\PC\GPU Engine(pid_4242_luid_0x00000000_0x0000D1A3_phys_0_eng_3_engtype_Copy)\Utilization Percentage","\\PC\GPU Process Memory(pid_4242_luid_0x00000000_0x0000D1A3_phys_0)\Dedicated Usage"
"11/07/2026 18:00:00.000","37.5","2.000000","157286400.000000"
The command completed successfully."#;
        let sample = parse_typeperf(text).unwrap();
        assert_eq!(sample.percent, 37.5);
        assert!(sample.per_process);
        assert_eq!(sample.memory_mb, Some(150.0));
        // A process that uses no GPU: no engine instance, nothing to show.
        assert_eq!(parse_typeperf("\"(PDH-CSV 4.0)\"\n\"11/07/2026\"\n"), None);
    }

    #[test]
    fn reads_nvidia_smi_and_ioreg() {
        assert_eq!(parse_nvidia_load("12\n63\n"), Some(63.0));
        assert_eq!(parse_nvidia_load("[N/A]\n"), None);
        assert_eq!(
            parse_nvidia_memory("4242, 512\n77, 1024\n4242, 256\n", 4242),
            Some(768.0)
        );
        assert_eq!(parse_nvidia_memory("77, 1024\n", 4242), None);
        let ioreg = r#"| "PerformanceStatistics" = {"In use system memory"=123,"Device Utilization %"=27,"Renderer Utilization %"=25}"#;
        assert_eq!(parse_ioreg(ioreg), Some(27.0));
        assert_eq!(parse_ioreg("nothing"), None);
    }

    #[test]
    fn reads_amd_gpu_busy_percent() {
        let temp = tempfile::tempdir().unwrap();
        for (card, busy) in [("card0", "4\n"), ("card1", "58\n")] {
            let device = temp.path().join(card).join("device");
            std::fs::create_dir_all(&device).unwrap();
            std::fs::write(device.join("gpu_busy_percent"), busy).unwrap();
        }
        std::fs::create_dir_all(temp.path().join("renderD128")).unwrap();
        let sample = amd(temp.path()).unwrap();
        assert_eq!(sample.percent, 58.0);
        assert!(!sample.per_process);
        assert_eq!(amd(&temp.path().join("none")), None);
    }
}
