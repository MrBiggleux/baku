//! Serial sessions of the Serial Monitor (ADR 0019, decision E4, milestone E-M2): Baku opens the
//! port itself with `serialport` (MPL-2.0, used unmodified; no `libudev` on Linux), not through
//! arduino-cli's pluggable monitor, so that every setting and the DTR / RTS lines are reachable.
//!
//! A session belongs to a main tab (ADR 0009) and is closed with it, with Baku, and before an
//! upload to its port (the UI releases it, then opens it again). Like the terminal
//! (`src-tauri/src/terminal.rs`), nothing blocks the caller:
//! - a reader thread reads the port with a short timeout (so a closed session ends within
//!   [`READ_TIMEOUT`]) and never drops bytes;
//! - an emitter coalesces what was read (one event every [`FLUSH_EVERY`] at most, or as soon as
//!   [`FLUSH_BYTES`] wait) and hands raw bytes to the sink: the UI decodes them for the text
//!   view and keeps them for the hex view;
//! - a writer, fed by a channel, so a board that stops reading never blocks `write`.
//!
//! A board unplugged while open ends its session with [`CloseReason::Lost`].

use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serialport::{DataBits, FlowControl, Parity, SerialPort, StopBits};

use crate::{Error, ErrorCode};

/// Longest wait before what was read is sent (about one frame).
pub const FLUSH_EVERY: Duration = Duration::from_millis(16);
/// Bytes sent at once, without waiting for the frame.
pub const FLUSH_BYTES: usize = 32 * 1024;
/// Read timeout of the port: how soon a closed session's reader notices it.
const READ_TIMEOUT: Duration = Duration::from_millis(50);
/// How long `close` waits for the reader and writer to let the port go.
const RELEASE_WAIT: Duration = Duration::from_millis(500);

/// Settings of a port, as the monitor's toolbar shows them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SerialSettings {
    pub baud_rate: u32,
    /// 5 to 8 (nine data bits are not supported by the OS drivers).
    pub data_bits: u8,
    pub parity: ParityKind,
    /// 1 or 2.
    pub stop_bits: u8,
    pub flow_control: FlowKind,
    /// Level of DTR once open. Off avoids resetting an UNO when the monitor opens; a reset is
    /// DTR off then on.
    pub dtr: bool,
    pub rts: bool,
}

impl Default for SerialSettings {
    fn default() -> Self {
        Self {
            baud_rate: 9600,
            data_bits: 8,
            parity: ParityKind::None,
            stop_bits: 1,
            flow_control: FlowKind::None,
            dtr: true,
            rts: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ParityKind {
    #[default]
    None,
    Odd,
    Even,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FlowKind {
    #[default]
    None,
    Software,
    Hardware,
}

impl SerialSettings {
    fn data_bits(&self) -> Result<DataBits, Error> {
        Ok(match self.data_bits {
            5 => DataBits::Five,
            6 => DataBits::Six,
            7 => DataBits::Seven,
            8 => DataBits::Eight,
            other => {
                return Err(Error::new(ErrorCode::InvalidData)
                    .subject("dataBits")
                    .detail(other))
            }
        })
    }

    fn stop_bits(&self) -> Result<StopBits, Error> {
        match self.stop_bits {
            1 => Ok(StopBits::One),
            2 => Ok(StopBits::Two),
            other => Err(Error::new(ErrorCode::InvalidData)
                .subject("stopBits")
                .detail(other)),
        }
    }

    fn parity(&self) -> Parity {
        match self.parity {
            ParityKind::None => Parity::None,
            ParityKind::Odd => Parity::Odd,
            ParityKind::Even => Parity::Even,
        }
    }

    fn flow_control(&self) -> FlowControl {
        match self.flow_control {
            FlowKind::None => FlowControl::None,
            FlowKind::Software => FlowControl::Software,
            FlowKind::Hardware => FlowControl::Hardware,
        }
    }

    /// Checked before anything is opened or changed.
    fn validate(&self) -> Result<(), Error> {
        if self.baud_rate == 0 || self.baud_rate > 12_000_000 {
            return Err(Error::new(ErrorCode::InvalidData)
                .subject("baudRate")
                .detail(self.baud_rate));
        }
        self.data_bits()?;
        self.stop_bits()?;
        Ok(())
    }
}

/// Why a session ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CloseReason {
    /// Closed by the user or with its tab.
    Closed,
    /// The device went away (unplugged, reset into another port) or failed.
    Lost,
}

/// What a session hands to its sink, in order: data, then one `Closed`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SerialEvent {
    Data {
        id: String,
        bytes: Vec<u8>,
    },
    Closed {
        id: String,
        reason: CloseReason,
        error: Option<String>,
    },
}

/// An open session, as the UI lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: String,
    pub tab_id: String,
    pub port: String,
    pub settings: SerialSettings,
}

struct Session {
    info: SessionInfo,
    /// The handle used for settings and signals (the reader and writer have clones).
    control: Box<dyn SerialPort>,
    input: Option<Sender<Vec<u8>>>,
    closing: Arc<AtomicBool>,
    reader: Option<JoinHandle<()>>,
    writer: Option<JoinHandle<()>>,
}

/// Open sessions, by id.
#[derive(Default, Clone)]
pub struct Serial {
    sessions: Arc<Mutex<HashMap<String, Session>>>,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// A `serialport` error as one of Baku's codes; `port` is the subject.
fn port_error(port: &str, error: serialport::Error) -> Error {
    let code = match error.kind() {
        // `NoDevice` is also `EBUSY` (another program holds the port: Arduino IDE, a terminal).
        // Windows gives it for both: a port that is no longer listed was unplugged.
        serialport::ErrorKind::NoDevice if cfg!(windows) && !is_listed(port) => ErrorCode::NotFound,
        serialport::ErrorKind::NoDevice => ErrorCode::SerialBusy,
        serialport::ErrorKind::Io(std::io::ErrorKind::NotFound) => ErrorCode::NotFound,
        serialport::ErrorKind::Io(std::io::ErrorKind::PermissionDenied) => {
            ErrorCode::PermissionDenied
        }
        serialport::ErrorKind::InvalidInput => ErrorCode::InvalidData,
        _ => ErrorCode::SerialFailed,
    };
    Error::new(code).subject(port).detail(error.description)
}

/// Whether the system lists this port (`true` when it cannot tell).
fn is_listed(port: &str) -> bool {
    serialport::available_ports().map_or(true, |ports| {
        ports.iter().any(|p| p.port_name.eq_ignore_ascii_case(port))
    })
}

fn spawn(name: &str, f: impl FnOnce() + Send + 'static) -> Result<JoinHandle<()>, Error> {
    std::thread::Builder::new()
        .name(name.to_owned())
        .spawn(f)
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))
}

impl Serial {
    fn sessions(&self) -> std::sync::MutexGuard<'_, HashMap<String, Session>> {
        // A panic in another thread must not make every later command fail.
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Open sessions (all tabs).
    pub fn list(&self) -> Vec<SessionInfo> {
        let mut list: Vec<SessionInfo> = self.sessions().values().map(|s| s.info.clone()).collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }

    /// Opens `port` for a tab; `sink` receives its data, then its end. A port already open in
    /// Baku is refused (`serial-busy`): one reader per port.
    pub fn open(
        &self,
        tab_id: &str,
        port: &str,
        settings: SerialSettings,
        sink: impl Fn(SerialEvent) + Send + Sync + 'static,
    ) -> Result<SessionInfo, Error> {
        settings.validate()?;
        if self.sessions().values().any(|s| s.info.port == port) {
            return Err(Error::new(ErrorCode::SerialBusy).subject(port));
        }
        let control = serialport::new(port, settings.baud_rate)
            .data_bits(settings.data_bits()?)
            .parity(settings.parity())
            .stop_bits(settings.stop_bits()?)
            .flow_control(settings.flow_control())
            .timeout(READ_TIMEOUT)
            .dtr_on_open(settings.dtr)
            .open()
            .map_err(|e| port_error(port, e))?;
        self.start(tab_id, port, settings, control, sink)
    }

    /// The session of an open port: its threads, and its place in the list.
    fn start(
        &self,
        tab_id: &str,
        port: &str,
        settings: SerialSettings,
        mut control: Box<dyn SerialPort>,
        sink: impl Fn(SerialEvent) + Send + Sync + 'static,
    ) -> Result<SessionInfo, Error> {
        // Some drivers ignore `dtr_on_open`: set both lines explicitly (errors ignored on ports
        // without modem lines, such as some USB bridges and pseudo-terminals).
        let _ = control.write_data_terminal_ready(settings.dtr);
        let _ = control.write_request_to_send(settings.rts);
        let mut reader = control.try_clone().map_err(|e| port_error(port, e))?;
        let mut writer = control.try_clone().map_err(|e| port_error(port, e))?;

        let id = format!("s{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let closing = Arc::new(AtomicBool::new(false));
        let (input, inputs) = mpsc::channel::<Vec<u8>>();
        let (output, outputs) = mpsc::channel::<Chunk>();

        let writer_thread = spawn("serial-writer", move || {
            for data in inputs {
                if writer
                    .write_all(&data)
                    .and_then(|_| writer.flush())
                    .is_err()
                {
                    break;
                }
            }
        })?;
        let stop = closing.clone();
        let reader_thread = spawn("serial-reader", move || {
            let mut buffer = vec![0u8; 16 * 1024];
            let end = loop {
                if stop.load(Ordering::SeqCst) {
                    break None;
                }
                match reader.read(&mut buffer) {
                    Ok(0) => {}
                    Ok(n) => {
                        if output.send(Chunk::Data(buffer[..n].to_vec())).is_err() {
                            break None;
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                    Err(e) => break Some(e.to_string()),
                }
            };
            let lost = end.is_some() && !stop.load(Ordering::SeqCst);
            let _ = output.send(Chunk::End {
                reason: if lost {
                    CloseReason::Lost
                } else {
                    CloseReason::Closed
                },
                error: if lost { end } else { None },
            });
        })?;
        let sessions = self.sessions.clone();
        let emitted = id.clone();
        spawn("serial-emitter", move || {
            let reason = emit_loop(&emitted, outputs, &sink);
            // A lost device leaves the list by itself; a closed one was removed by `close`.
            if reason == CloseReason::Lost {
                let session = sessions
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&emitted);
                drop(session);
            }
        })?;

        let info = SessionInfo {
            id: id.clone(),
            tab_id: tab_id.to_owned(),
            port: port.to_owned(),
            settings,
        };
        self.sessions().insert(
            id,
            Session {
                info: info.clone(),
                control,
                input: Some(input),
                closing,
                reader: Some(reader_thread),
                writer: Some(writer_thread),
            },
        );
        Ok(info)
    }

    /// Sends bytes to the board (queued: never blocks).
    pub fn write(&self, id: &str, bytes: Vec<u8>) -> Result<(), Error> {
        let sessions = self.sessions();
        let session = sessions
            .get(id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))?;
        if let Some(input) = &session.input {
            // Ended meanwhile: its end event is on its way, the input is dropped.
            let _ = input.send(bytes);
        }
        Ok(())
    }

    /// Applies new settings to an open session, signals included.
    pub fn configure(&self, id: &str, settings: SerialSettings) -> Result<SessionInfo, Error> {
        settings.validate()?;
        let mut sessions = self.sessions();
        let session = sessions
            .get_mut(id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))?;
        let port = session.info.port.clone();
        let control = &mut session.control;
        let fail = |e| port_error(&port, e);
        control.set_baud_rate(settings.baud_rate).map_err(fail)?;
        control.set_data_bits(settings.data_bits()?).map_err(fail)?;
        control.set_parity(settings.parity()).map_err(fail)?;
        control.set_stop_bits(settings.stop_bits()?).map_err(fail)?;
        control
            .set_flow_control(settings.flow_control())
            .map_err(fail)?;
        let _ = control.write_data_terminal_ready(settings.dtr);
        let _ = control.write_request_to_send(settings.rts);
        session.info.settings = settings;
        Ok(session.info.clone())
    }

    /// Sets the DTR and RTS lines (a reset: DTR off, then on).
    pub fn set_signals(&self, id: &str, dtr: bool, rts: bool) -> Result<(), Error> {
        let mut sessions = self.sessions();
        let session = sessions
            .get_mut(id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))?;
        let port = session.info.port.clone();
        session
            .control
            .write_data_terminal_ready(dtr)
            .map_err(|e| port_error(&port, e))?;
        session
            .control
            .write_request_to_send(rts)
            .map_err(|e| port_error(&port, e))?;
        session.info.settings.dtr = dtr;
        session.info.settings.rts = rts;
        Ok(())
    }

    /// Closes a session and waits (briefly) for the port to be free: an upload can follow.
    pub fn close(&self, id: &str) {
        let session = self.sessions().remove(id);
        if let Some(session) = session {
            release(vec![session]);
        }
    }

    /// Closes the sessions of a main tab.
    pub fn close_tab(&self, tab_id: &str) {
        let closed: Vec<Session> = {
            let mut sessions = self.sessions();
            let ids: Vec<String> = sessions
                .iter()
                .filter(|(_, s)| s.info.tab_id == tab_id)
                .map(|(id, _)| id.clone())
                .collect();
            ids.iter().filter_map(|id| sessions.remove(id)).collect()
        };
        release(closed);
    }

    /// Closes every session (Baku exits).
    pub fn close_all(&self) {
        let closed: Vec<Session> = self.sessions().drain().map(|(_, s)| s).collect();
        release(closed);
    }
}

/// Stops the readers and writers of `sessions` and waits for them, so the ports are closed.
fn release(mut sessions: Vec<Session>) {
    for session in &mut sessions {
        session.closing.store(true, Ordering::SeqCst);
        // Ends the writer's loop once its queue is sent.
        session.input = None;
    }
    let deadline = Instant::now() + RELEASE_WAIT;
    for session in &mut sessions {
        for handle in [session.reader.take(), session.writer.take()]
            .into_iter()
            .flatten()
        {
            // A writer blocked by a board that holds the line (hardware flow control) is not
            // waited for beyond the deadline: its handle closes when it gives up.
            while !handle.is_finished() && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(5));
            }
            if handle.is_finished() {
                let _ = handle.join();
            }
        }
    }
}

enum Chunk {
    Data(Vec<u8>),
    End {
        reason: CloseReason,
        error: Option<String>,
    },
}

/// Coalesces what the reader sends and hands it to `sink`, then the end; returns its reason.
fn emit_loop(id: &str, chunks: mpsc::Receiver<Chunk>, sink: &dyn Fn(SerialEvent)) -> CloseReason {
    let mut pending: Vec<u8> = Vec::new();
    let flush = |pending: &mut Vec<u8>| {
        if !pending.is_empty() {
            sink(SerialEvent::Data {
                id: id.to_owned(),
                bytes: std::mem::take(pending),
            });
        }
    };
    let mut end = (CloseReason::Closed, None);
    'outer: loop {
        // Waits for data (or the end), without a timer while the board is quiet.
        match chunks.recv() {
            Ok(Chunk::Data(data)) => pending.extend_from_slice(&data),
            Ok(Chunk::End { reason, error }) => {
                end = (reason, error);
                break;
            }
            Err(_) => break,
        }
        // Then gathers what follows during one frame, or until the batch is big enough.
        let deadline = Instant::now() + FLUSH_EVERY;
        while pending.len() < FLUSH_BYTES {
            let left = deadline.saturating_duration_since(Instant::now());
            match chunks.recv_timeout(left) {
                Ok(Chunk::Data(data)) => pending.extend_from_slice(&data),
                Ok(Chunk::End { reason, error }) => {
                    end = (reason, error);
                    break 'outer;
                }
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => break 'outer,
            }
        }
        flush(&mut pending);
    }
    flush(&mut pending);
    sink(SerialEvent::Closed {
        id: id.to_owned(),
        reason: end.0,
        error: end.1,
    });
    end.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_are_checked() {
        let ok = SerialSettings::default();
        assert!(ok.validate().is_ok());
        let bad_bits = SerialSettings {
            data_bits: 9,
            ..Default::default()
        };
        assert_eq!(
            bad_bits.validate().unwrap_err().code,
            ErrorCode::InvalidData
        );
        let bad_baud = SerialSettings {
            baud_rate: 0,
            ..Default::default()
        };
        assert!(bad_baud.validate().is_err());
        let bad_stop = SerialSettings {
            stop_bits: 3,
            ..Default::default()
        };
        assert!(bad_stop.validate().is_err());
    }

    #[test]
    fn settings_read_partial_json() {
        let settings: SerialSettings =
            serde_json::from_str(r#"{"baudRate":115200,"parity":"even","flowControl":"hardware"}"#)
                .unwrap();
        assert_eq!(settings.baud_rate, 115_200);
        assert_eq!(settings.parity, ParityKind::Even);
        assert_eq!(settings.flow_control, FlowKind::Hardware);
        assert_eq!(settings.data_bits, 8);
        assert!(settings.dtr);
    }

    #[test]
    fn a_missing_port_is_not_found_or_failed() {
        let serial = Serial::default();
        let error = serial
            .open(
                "tab",
                "/dev/baku-no-such-port",
                SerialSettings::default(),
                |_| {},
            )
            .unwrap_err();
        assert!(matches!(
            error.code,
            ErrorCode::NotFound | ErrorCode::SerialFailed
        ));
        assert!(serial.list().is_empty());
    }

    #[test]
    fn coalesces_then_ends() {
        let (tx, rx) = mpsc::channel();
        tx.send(Chunk::Data(b"temp:21.5\r\n".to_vec())).unwrap();
        tx.send(Chunk::Data(b"temp:21.6\r\n".to_vec())).unwrap();
        tx.send(Chunk::End {
            reason: CloseReason::Lost,
            error: Some("gone".into()),
        })
        .unwrap();
        let events = Mutex::new(Vec::new());
        let reason = emit_loop("s9", rx, &|event| events.lock().unwrap().push(event));
        assert_eq!(reason, CloseReason::Lost);
        let events = events.into_inner().unwrap();
        assert_eq!(
            events,
            [
                SerialEvent::Data {
                    id: "s9".into(),
                    bytes: b"temp:21.5\r\ntemp:21.6\r\n".to_vec()
                },
                SerialEvent::Closed {
                    id: "s9".into(),
                    reason: CloseReason::Lost,
                    error: Some("gone".into())
                }
            ]
        );
    }

    /// A pseudo-terminal pair stands for a board: what it writes reaches the sink, what the
    /// monitor sends reaches it, and `close` frees the port.
    #[cfg(unix)]
    #[test]
    fn a_session_reads_writes_and_closes() {
        let (mut board, monitor_side) = serialport::TTYPort::pair().unwrap();
        let path = monitor_side.name().unwrap();
        // The pair's monitor end stays open in this test; the session opens the same device.
        let serial = Serial::default();
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let sink = move |event| {
            let _ = tx.lock().unwrap().send(event);
        };
        let settings = SerialSettings::default();
        // macOS refuses to set the speed of a pseudo-terminal (`ENOTTY`): opened without one there,
        // the session itself is the same.
        let info = if cfg!(target_os = "macos") {
            let control = serialport::new(&path, 0)
                .timeout(READ_TIMEOUT)
                .open()
                .unwrap_or_else(|e| panic!("open {path}: {e:?}"));
            serial.start("tab", &path, settings, control, sink)
        } else {
            serial.open("tab", &path, settings, sink)
        }
        .unwrap_or_else(|e| panic!("open {path}: {e:?}"));
        assert_eq!(serial.list().len(), 1);
        // A second session on the same port is refused.
        let busy = serial
            .open("tab", &path, SerialSettings::default(), |_| {})
            .unwrap_err();
        assert_eq!(busy.code, ErrorCode::SerialBusy);

        board.write_all(b"hello\n").unwrap();
        let mut got = Vec::new();
        let deadline = Instant::now() + Duration::from_secs(5);
        while !got.ends_with(b"hello\n") && Instant::now() < deadline {
            if let Ok(SerialEvent::Data { bytes, .. }) = rx.recv_timeout(Duration::from_millis(200))
            {
                got.extend(bytes);
            }
        }
        assert!(got.ends_with(b"hello\n"), "{got:?}");

        serial.write(&info.id, b"ping\n".to_vec()).unwrap();
        let mut echoed = vec![0u8; 5];
        board.set_timeout(Duration::from_secs(5)).unwrap();
        board.read_exact(&mut echoed).unwrap();
        assert_eq!(&echoed, b"ping\n");

        let changed = serial.configure(
            &info.id,
            SerialSettings {
                baud_rate: 115_200,
                ..Default::default()
            },
        );
        if cfg!(target_os = "macos") {
            assert_eq!(changed.unwrap_err().code, ErrorCode::SerialFailed);
        } else {
            assert_eq!(changed.unwrap().settings.baud_rate, 115_200);
        }

        serial.close(&info.id);
        assert!(serial.list().is_empty());
        let mut closed = false;
        let deadline = Instant::now() + Duration::from_secs(5);
        while !closed && Instant::now() < deadline {
            if let Ok(SerialEvent::Closed { reason, .. }) =
                rx.recv_timeout(Duration::from_millis(200))
            {
                assert_eq!(reason, CloseReason::Closed);
                closed = true;
            }
        }
        assert!(closed);
    }
}
