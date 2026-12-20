//! USB devices of the Devices view (ADR 0019, milestone E-M2): the list with the descriptors read
//! without opening a device, the serial ports each one exposes, and hotplug events. `nusb`
//! (MIT / Apache-2.0) enumerates and watches only: raw transfers need WinUSB on Windows and udev
//! rules on Linux, not in v1.
//!
//! The ports come from `serialport` (as the port selector): a device and a port match on their
//! vendor and product ids, and on the serial number when both have one.

use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Wake, Waker};
use std::thread::Thread;

use futures_core::Stream;
use nusb::hotplug::HotplugEvent;
use nusb::MaybeFuture;
use serde::Serialize;
use serialport::SerialPortType;

use crate::{Error, ErrorCode};

/// A USB device, as the Devices view shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbDevice {
    /// Stable while the device stays plugged (the key of the hotplug events).
    pub id: String,
    /// `2341` (four hex digits, lower case).
    pub vid: String,
    pub pid: String,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
    pub serial_number: Option<String>,
    /// Device class (`bDeviceClass`); 0: given per interface.
    pub class: u8,
    pub subclass: u8,
    pub protocol: u8,
    pub speed: Option<UsbSpeed>,
    /// `2.00` (`bcdUSB`).
    pub usb_version: String,
    /// `1.10` (`bcdDevice`).
    pub device_version: String,
    pub bus: String,
    pub address: u8,
    pub interfaces: Vec<UsbInterface>,
    /// Serial ports of the device (`/dev/ttyACM0`, `COM3`).
    pub ports: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbInterface {
    pub number: u8,
    pub class: u8,
    pub subclass: u8,
    pub protocol: u8,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum UsbSpeed {
    Low,
    Full,
    High,
    Super,
    SuperPlus,
}

/// A device plugged in or removed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UsbEvent {
    Added(Box<UsbDevice>),
    Removed { id: String },
}

/// A serial port of the OS with its USB ids (`serialport`'s enumeration).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UsbPort {
    pub name: String,
    pub vid: u16,
    pub pid: u16,
    pub serial_number: Option<String>,
}

fn bcd(value: u16) -> String {
    format!("{:x}.{:02x}", value >> 8, value & 0xff)
}

fn id_of(id: nusb::DeviceId) -> String {
    // Opaque and platform-specific: its debug form is unique while the device is plugged.
    format!("{id:?}")
}

fn speed_of(speed: nusb::Speed) -> Option<UsbSpeed> {
    match speed {
        nusb::Speed::Low => Some(UsbSpeed::Low),
        nusb::Speed::Full => Some(UsbSpeed::Full),
        nusb::Speed::High => Some(UsbSpeed::High),
        nusb::Speed::Super => Some(UsbSpeed::Super),
        nusb::Speed::SuperPlus => Some(UsbSpeed::SuperPlus),
        _ => None,
    }
}

fn device_of(info: &nusb::DeviceInfo, ports: &[UsbPort]) -> UsbDevice {
    let serial_number = info.serial_number().map(str::to_owned);
    UsbDevice {
        id: id_of(info.id()),
        vid: format!("{:04x}", info.vendor_id()),
        pid: format!("{:04x}", info.product_id()),
        manufacturer: info.manufacturer_string().map(str::to_owned),
        product: info.product_string().map(str::to_owned),
        class: info.class(),
        subclass: info.subclass(),
        protocol: info.protocol(),
        speed: info.speed().and_then(speed_of),
        usb_version: bcd(info.usb_version()),
        device_version: bcd(info.device_version()),
        bus: info.bus_id().to_owned(),
        address: info.device_address(),
        interfaces: info
            .interfaces()
            .map(|i| UsbInterface {
                number: i.interface_number(),
                class: i.class(),
                subclass: i.subclass(),
                protocol: i.protocol(),
                name: i.interface_string().map(str::to_owned),
            })
            .collect(),
        ports: ports_of(
            info.vendor_id(),
            info.product_id(),
            serial_number.as_deref(),
            ports,
        ),
        serial_number,
    }
}

/// Ports of a device: same ids, and same serial number when both sides have one.
pub fn ports_of(vid: u16, pid: u16, serial: Option<&str>, ports: &[UsbPort]) -> Vec<String> {
    let mut names: Vec<String> = ports
        .iter()
        .filter(|p| p.vid == vid && p.pid == pid)
        .filter(|p| match (serial, p.serial_number.as_deref()) {
            (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
            _ => true,
        })
        .map(|p| p.name.clone())
        .collect();
    names.sort();
    names.dedup();
    names
}

/// Serial ports of the OS that are on USB.
pub fn usb_ports() -> Vec<UsbPort> {
    serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|p| match p.port_type {
            SerialPortType::UsbPort(usb) => Some(UsbPort {
                name: p.port_name,
                vid: usb.vid,
                pid: usb.pid,
                serial_number: usb.serial_number,
            }),
            _ => None,
        })
        .collect()
}

/// The USB devices plugged in, with their serial ports.
pub fn list() -> Result<Vec<UsbDevice>, Error> {
    let ports = usb_ports();
    let devices = nusb::list_devices()
        .wait()
        .map_err(|e| Error::new(ErrorCode::Internal).subject("usb").detail(e))?;
    let mut list: Vec<UsbDevice> = devices.map(|info| device_of(&info, &ports)).collect();
    list.sort_by(|a, b| a.bus.cmp(&b.bus).then(a.address.cmp(&b.address)));
    Ok(list)
}

/// Wakes the thread that waits for the next hotplug event.
struct ThreadWaker(Thread);

impl Wake for ThreadWaker {
    fn wake(self: Arc<Self>) {
        self.0.unpark();
    }
}

/// The next item of a stream, waited for on this thread (nusb's watch is a `Stream`; a whole
/// async runtime is not needed for it).
fn next_blocking<S: Stream + Unpin>(stream: &mut S) -> Option<S::Item> {
    let waker = Waker::from(Arc::new(ThreadWaker(std::thread::current())));
    let mut cx = Context::from_waker(&waker);
    loop {
        match Pin::new(&mut *stream).poll_next(&mut cx) {
            Poll::Ready(item) => return item,
            Poll::Pending => std::thread::park(),
        }
    }
}

/// Where the hotplug events go.
type Sink = Arc<dyn Fn(UsbEvent) + Send + Sync>;

/// The hotplug watch: started once, it runs for the life of Baku (the OS keeps no cost for an
/// idle watch); events are only sent while someone listens.
#[derive(Clone, Default)]
pub struct UsbWatch {
    started: Arc<AtomicBool>,
    sink: Arc<Mutex<Option<Sink>>>,
}

impl UsbWatch {
    /// Sends the hotplug events to `sink` (replacing the previous one).
    pub fn start(&self, sink: impl Fn(UsbEvent) + Send + Sync + 'static) -> Result<(), Error> {
        *self.sink.lock().unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(sink));
        if self.started.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let mut watch = match nusb::watch_devices() {
            Ok(watch) => watch,
            Err(e) => {
                self.started.store(false, Ordering::SeqCst);
                return Err(Error::new(ErrorCode::Internal).subject("usb").detail(e));
            }
        };
        let shared = self.sink.clone();
        let started = self.started.clone();
        std::thread::Builder::new()
            .name("baku-usb-watch".into())
            .spawn(move || {
                while let Some(event) = next_blocking(&mut watch) {
                    let event = match event {
                        // The serial port of a new device appears a moment after it (the
                        // driver binds it): the UI lists the devices again shortly after.
                        HotplugEvent::Connected(info) => {
                            UsbEvent::Added(Box::new(device_of(&info, &usb_ports())))
                        }
                        HotplugEvent::Disconnected(id) => UsbEvent::Removed { id: id_of(id) },
                    };
                    let sink = shared.lock().unwrap_or_else(|e| e.into_inner()).clone();
                    if let Some(sink) = sink {
                        sink(event);
                    }
                }
                started.store(false, Ordering::SeqCst);
            })
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        Ok(())
    }

    /// Stops sending events (the watch itself stays, idle).
    pub fn stop(&self) {
        *self.sink.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn port(name: &str, vid: u16, pid: u16, serial: Option<&str>) -> UsbPort {
        UsbPort {
            name: name.into(),
            vid,
            pid,
            serial_number: serial.map(str::to_owned),
        }
    }

    #[test]
    fn ports_match_on_ids_and_serial_number() {
        let ports = [
            port("/dev/ttyACM0", 0x2341, 0x0043, Some("ABC")),
            port("/dev/ttyACM1", 0x2341, 0x0043, Some("DEF")),
            port("/dev/ttyUSB0", 0x10c4, 0xea60, None),
        ];
        assert_eq!(
            ports_of(0x2341, 0x0043, Some("abc"), &ports),
            ["/dev/ttyACM0"]
        );
        // Without a serial number on one side, the ids alone decide.
        assert_eq!(
            ports_of(0x2341, 0x0043, None, &ports),
            ["/dev/ttyACM0", "/dev/ttyACM1"]
        );
        assert_eq!(
            ports_of(0x10c4, 0xea60, Some("0001"), &ports),
            ["/dev/ttyUSB0"]
        );
        assert!(ports_of(0x0403, 0x6001, None, &ports).is_empty());
    }

    #[test]
    fn versions_read_as_bcd() {
        assert_eq!(bcd(0x0200), "2.00");
        assert_eq!(bcd(0x0110), "1.10");
        assert_eq!(bcd(0x0321), "3.21");
    }

    #[test]
    fn a_device_serialises_in_camel_case() {
        let device = UsbDevice {
            id: "1".into(),
            vid: "2341".into(),
            pid: "0043".into(),
            manufacturer: Some("Arduino".into()),
            product: None,
            serial_number: None,
            class: 2,
            subclass: 0,
            protocol: 0,
            speed: Some(UsbSpeed::SuperPlus),
            usb_version: "2.00".into(),
            device_version: "1.00".into(),
            bus: "1".into(),
            address: 4,
            interfaces: vec![],
            ports: vec!["/dev/ttyACM0".into()],
        };
        let json = serde_json::to_value(&device).unwrap();
        assert_eq!(json["serialNumber"], serde_json::Value::Null);
        assert_eq!(json["usbVersion"], "2.00");
        assert_eq!(json["speed"], "super-plus");
    }

    #[test]
    fn listing_does_not_fail_without_devices() {
        // A container may have no USB bus at all: an empty list, or an error, never a panic.
        let _ = list();
    }
}
