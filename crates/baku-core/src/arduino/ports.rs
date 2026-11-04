//! Serial ports of the machine (`serialport`, MPL-2.0, used unmodified; built without
//! `libudev` on Linux, where it reads sysfs), merged with the ports arduino-cli detects: a
//! board of an installed core gets its name, a device no core knows still shows as a port.

use std::collections::BTreeMap;

use serde::Serialize;

use super::cli::{BoardMatch, DetectedPort};

/// A port shown in the port selector.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardPort {
    /// `/dev/ttyACM0`, `COM3`, an IP address for a network port.
    pub address: String,
    /// What the selector shows (`/dev/ttyACM0`, or the label of a network port).
    pub label: String,
    /// `serial`, `network`…
    pub protocol: String,
    /// Boards arduino-cli identified on it (by USB VID / PID); the first one is the likely one.
    pub boards: Vec<BoardMatch>,
    /// USB identity, when known (`0x2341`, `0x0043`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serial_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manufacturer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub product: Option<String>,
}

/// A serial port of the machine, as the OS lists it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SerialPort {
    pub address: String,
    pub vid: Option<String>,
    pub pid: Option<String>,
    pub serial_number: Option<String>,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
}

/// `0x2341`: the way arduino-cli writes USB ids in the port properties.
fn hex(value: u16) -> String {
    format!("0x{value:04x}")
}

/// Serial ports of the machine; USB ones first, with their identity.
pub fn serial_ports() -> Vec<SerialPort> {
    let mut ports: Vec<SerialPort> = serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|port| {
            let usb = match port.port_type {
                serialport::SerialPortType::UsbPort(info) => Some(info),
                // Bluetooth and PCI ports are listed as plain ports; "unknown" ones too, since
                // an unknown device may still be a board.
                _ => None,
            };
            // macOS lists each device as `/dev/tty.*` and `/dev/cu.*`: the `cu` one is the
            // right one to open (no carrier wait), arduino-cli lists it too.
            if cfg!(target_os = "macos") && port.port_name.starts_with("/dev/tty.") {
                return None;
            }
            Some(SerialPort {
                address: port.port_name,
                vid: usb.as_ref().map(|u| hex(u.vid)),
                pid: usb.as_ref().map(|u| hex(u.pid)),
                serial_number: usb.as_ref().and_then(|u| u.serial_number.clone()),
                manufacturer: usb.as_ref().and_then(|u| u.manufacturer.clone()),
                product: usb.and_then(|u| u.product),
            })
        })
        .collect();
    ports.sort_by(|a, b| {
        b.vid
            .is_some()
            .cmp(&a.vid.is_some())
            .then_with(|| a.address.cmp(&b.address))
    });
    ports
}

/// Ports of the selector: arduino-cli's detected ports (with their boards), completed by the
/// serial ports it did not list; USB ports with a known board first, then USB ports, then the
/// rest, by address.
pub fn merge(detected: &[DetectedPort], serial: &[SerialPort]) -> Vec<BoardPort> {
    let mut by_address: BTreeMap<String, BoardPort> = BTreeMap::new();
    for port in detected {
        let p = &port.port;
        if p.address.is_empty() {
            continue;
        }
        let property = |name: &str| p.properties.get(name).filter(|v| !v.is_empty()).cloned();
        by_address.insert(
            p.address.clone(),
            BoardPort {
                address: p.address.clone(),
                label: if p.label.is_empty() {
                    p.address.clone()
                } else {
                    p.label.clone()
                },
                protocol: if p.protocol.is_empty() {
                    "serial".to_owned()
                } else {
                    p.protocol.clone()
                },
                boards: port.matching_boards.clone(),
                vid: property("vid"),
                pid: property("pid"),
                serial_number: property("serialNumber")
                    .or_else(|| (!p.hardware_id.is_empty()).then(|| p.hardware_id.clone())),
                manufacturer: None,
                product: None,
            },
        );
    }
    for port in serial {
        let entry = by_address
            .entry(port.address.clone())
            .or_insert_with(|| BoardPort {
                address: port.address.clone(),
                label: port.address.clone(),
                protocol: "serial".to_owned(),
                ..Default::default()
            });
        entry.vid = entry.vid.take().or_else(|| port.vid.clone());
        entry.pid = entry.pid.take().or_else(|| port.pid.clone());
        entry.serial_number = entry
            .serial_number
            .take()
            .or_else(|| port.serial_number.clone());
        entry.manufacturer = port.manufacturer.clone();
        entry.product = port.product.clone();
    }
    let mut ports: Vec<BoardPort> = by_address.into_values().collect();
    let rank = |p: &BoardPort| match (p.boards.is_empty(), p.vid.is_some()) {
        (false, _) => 0,
        (true, true) => 1,
        (true, false) => 2,
    };
    ports.sort_by(|a, b| {
        rank(a)
            .cmp(&rank(b))
            .then_with(|| a.address.cmp(&b.address))
    });
    ports
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::arduino::cli::Port;

    #[test]
    fn merges_detected_and_serial_ports() {
        let detected = vec![DetectedPort {
            matching_boards: vec![BoardMatch {
                name: "Arduino Uno".into(),
                fqbn: "arduino:avr:uno".into(),
            }],
            port: Port {
                address: "/dev/ttyACM0".into(),
                label: "/dev/ttyACM0".into(),
                protocol: "serial".into(),
                properties: BTreeMap::from([
                    ("vid".to_owned(), "0x2341".to_owned()),
                    ("pid".to_owned(), "0x0043".to_owned()),
                ]),
                hardware_id: "5573".into(),
                ..Default::default()
            },
        }];
        let serial = vec![
            SerialPort {
                address: "/dev/ttyS0".into(),
                ..Default::default()
            },
            SerialPort {
                address: "/dev/ttyUSB0".into(),
                vid: Some("0x1a86".into()),
                pid: Some("0x7523".into()),
                manufacturer: Some("QinHeng".into()),
                ..Default::default()
            },
            SerialPort {
                address: "/dev/ttyACM0".into(),
                vid: Some("0x2341".into()),
                pid: Some("0x0043".into()),
                product: Some("Arduino Uno".into()),
                ..Default::default()
            },
        ];
        let merged = merge(&detected, &serial);
        let addresses: Vec<&str> = merged.iter().map(|p| p.address.as_str()).collect();
        assert_eq!(addresses, ["/dev/ttyACM0", "/dev/ttyUSB0", "/dev/ttyS0"]);
        assert_eq!(merged[0].boards[0].name, "Arduino Uno");
        assert_eq!(merged[0].serial_number.as_deref(), Some("5573"));
        assert_eq!(merged[0].product.as_deref(), Some("Arduino Uno"));
        assert_eq!(merged[1].manufacturer.as_deref(), Some("QinHeng"));
        assert!(merged[1].boards.is_empty());
        assert_eq!(merged[2].protocol, "serial");
    }

    #[test]
    fn lists_the_serial_ports_without_failing() {
        // Whatever the machine has (CI has none): no panic, sorted USB first.
        let ports = serial_ports();
        let usb: Vec<bool> = ports.iter().map(|p| p.vid.is_some()).collect();
        let mut sorted = usb.clone();
        sorted.sort_by(|a, b| b.cmp(a));
        assert_eq!(usb, sorted);
    }
}
