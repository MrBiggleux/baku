//! Network reception of logs (issue #60): Loginu's listeners from the Bestiaire kit
//! (`bestiaire_logingest::listen`). Each sender becomes a stream (`stream://name`) that a log
//! view opens like a file and follows live:
//!
//! - HTTP: `POST /ingest[/{source}]` (JSON, JSON lines, CLEF) and `POST /api/events/raw`, the
//!   ingestion API of Seq (`Serilog.Sinks.Seq` pointed at `http://localhost:5341`);
//! - UDP: log4j XML (log4net `UdpAppender`, NLog), one event per datagram;
//! - syslog over UDP and TCP on one port (RFC 5424 and 3164);
//! - OpenTelemetry: OTLP/HTTP `POST /v1/logs` and `/v1/traces` (protobuf or JSON), one stream
//!   per service (`otel-<service.name>`), spans with `traceId`, `spanId`, `parentSpanId` and
//!   `duration` for the Trace view.
//!
//! **Off by default**: nothing listens until the settings turn a protocol on; the ports are on
//! the loopback (`127.0.0.1`) unless "accept other machines" is set. Sizes are bounded by the
//! kit (16 MB per HTTP request, 64 MB inflated, one datagram, 256 KB per syslog message) and
//! each stream keeps at most `max_mb` (its oldest half is dropped beyond).
//!
//! The listeners run on a small runtime of their own (two threads), built when reception is
//! first turned on: never on the start-up path.

use std::sync::{Mutex, OnceLock};

use bestiaire_logingest::listen::{IngestPorts, IngestStatus, Listener};
use bestiaire_logingest::stream::{self, StreamInfo};
use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

/// Default size of a stream in memory (MB).
pub const DEFAULT_STREAM_MB: u32 = 32;

/// Reception settings (Settings › Logs).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct IngestSettings {
    #[serde(flatten)]
    pub ports: IngestPorts,
    /// Size of each stream in memory, in MB (`0`: the default).
    pub max_mb: u32,
}

fn runtime() -> Result<&'static tokio::runtime::Runtime, Error> {
    static RUNTIME: OnceLock<Result<tokio::runtime::Runtime, String>> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .thread_name("baku-log-ingest")
                .enable_all()
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))
}

/// The listeners of the process (Tauri state).
#[derive(Default)]
pub struct Ingest {
    listener: Mutex<Listener>,
    /// OTLP on a free loopback port for the runs Baku traces (the profiler's requests of a
    /// .NET Framework application, ADR 0012), whatever the user's reception settings.
    traces: Mutex<Option<Listener>>,
}

impl Ingest {
    fn lock(&self) -> std::sync::MutexGuard<'_, Listener> {
        self.listener.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Applies the settings: only the protocols that changed are closed (closing awaited) and
    /// opened again. A busy port is reported in `failures`, the others still listen.
    pub fn configure(&self, settings: &IngestSettings) -> Result<IngestStatus, Error> {
        let mb = if settings.max_mb == 0 {
            DEFAULT_STREAM_MB
        } else {
            settings.max_mb
        };
        stream::set_max_bytes(mb as usize * 1024 * 1024);
        let config = settings.ports.config();
        let nothing = config.http.is_none()
            && config.udp.is_none()
            && config.syslog.is_none()
            && config.otlp.is_none();
        let mut listener = self.lock();
        if nothing && listener.status().failures.is_empty() && is_idle(listener.status()) {
            // Reception off and never turned on: no runtime.
            return Ok(IngestStatus::default());
        }
        let status = runtime()?.block_on(listener.reconfigure(&config)).clone();
        Ok(status)
    }

    /// Closes every port (Baku exits).
    pub fn stop(&self) {
        let listener = std::mem::take(&mut *self.lock());
        let traces = self.traces.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Ok(runtime) = runtime() {
            runtime.block_on(listener.shutdown());
            if let Some(traces) = traces {
                runtime.block_on(traces.shutdown());
            }
        }
    }

    /// The OTLP/HTTP port a traced run exports to: the user's OTLP reception when it listens,
    /// else Baku's own, opened on a free loopback port on first use and kept.
    pub fn trace_port(&self) -> Result<u16, Error> {
        if let Some(address) = self.lock().status().otlp {
            return Ok(address.port());
        }
        let mut traces = self.traces.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(address) = traces.as_ref().and_then(|l| l.status().otlp) {
            return Ok(address.port());
        }
        let mut listener = Listener::default();
        let config = bestiaire_logingest::listen::IngestConfig {
            otlp: Some(std::net::SocketAddr::from((
                std::net::Ipv4Addr::LOCALHOST,
                0,
            ))),
            ..Default::default()
        };
        let status = runtime()?.block_on(listener.reconfigure(&config)).clone();
        let port = status.otlp.map(|a| a.port()).ok_or_else(|| {
            Error::new(ErrorCode::Internal).detail(status.error.unwrap_or_default())
        })?;
        *traces = Some(listener);
        Ok(port)
    }

    pub fn status(&self) -> IngestStatus {
        self.lock().status().clone()
    }

    /// The HTTP reception as a local URL (for the .NET companion), when it listens.
    pub fn local_url(&self) -> Option<String> {
        self.lock()
            .status()
            .http
            .map(|address| format!("http://127.0.0.1:{}/", address.port()))
    }
}

fn is_idle(status: &IngestStatus) -> bool {
    status.http.is_none()
        && status.udp.is_none()
        && status.syslog.is_none()
        && status.otlp.is_none()
}

/// Streams received so far (every sender since reception was turned on).
pub fn streams() -> Vec<StreamInfo> {
    stream::list()
}

/// Forgets a stream (the views that show it keep what they read).
pub fn remove_stream(name: &str) -> bool {
    stream::remove(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    fn free_port() -> u16 {
        std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    }

    #[test]
    fn listens_only_when_asked_and_on_the_loopback() {
        let ingest = Ingest::default();
        let status = ingest.configure(&IngestSettings::default()).unwrap();
        assert!(status.http.is_none() && ingest.local_url().is_none());

        let port = free_port();
        let settings = IngestSettings {
            ports: IngestPorts {
                http: Some(port),
                ..Default::default()
            },
            max_mb: 1,
        };
        let status = ingest.configure(&settings).unwrap();
        assert_eq!(
            status.http.map(|a| a.ip().to_string()),
            Some("127.0.0.1".into())
        );
        assert_eq!(
            ingest.local_url(),
            Some(format!("http://127.0.0.1:{port}/"))
        );

        // A Serilog Seq sink posting CLEF: one stream named by the query.
        let body = "{\"@t\":\"2026-11-03T09:00:00Z\",\"@mt\":\"Hello\"}\n";
        let mut tcp = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            tcp,
            "POST /api/events/raw?source=test-baku-seq HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut reply = String::new();
        tcp.read_to_string(&mut reply).unwrap();
        assert!(reply.starts_with("HTTP/1.1 201"), "{reply}");
        assert!(streams().iter().any(|s| s.name == "test-baku-seq"));
        assert!(remove_stream("test-baku-seq"));

        let status = ingest.configure(&IngestSettings::default()).unwrap();
        assert!(status.http.is_none());
        ingest.stop();
    }
}
