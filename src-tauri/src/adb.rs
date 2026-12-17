use crate::models::{DeviceInfo, DeviceTransport, TransferResult};
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(windows)]
const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x00008000;

pub fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn hidden_command_priority(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW | ABOVE_NORMAL_PRIORITY_CLASS);
    }
    cmd
}

pub fn run_adb_stdout(adb_path: &str, args: &[&str]) -> Result<String, String> {
    let output = hidden_command(adb_path)
        .args(args)
        .output()
        .map_err(|e| format!("Failed to execute adb ({adb_path}): {e}"))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let out = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Err(if err.is_empty() { out } else { err })
    }
}

struct BatchedDeviceProps {
    manufacturer: String,
    model: String,
    android_version: String,
    battery_level: Option<u8>,
    is_charging: bool,
    ip_address: Option<String>,
}

fn parse_ip_route(section: &str) -> Option<String> {
    for line in section.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if let Some(pos) = parts.iter().position(|&p| p == "src") {
            if let Some(ip) = parts.get(pos + 1) {
                if !ip.starts_with("127.") {
                    return Some((*ip).to_string());
                }
            }
        }
    }
    None
}

fn parse_battery_section(section: &str) -> (Option<u8>, bool) {
    let mut level: Option<u8> = None;
    let mut charging = false;

    for line in section.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("level:") {
            if let Ok(parsed) = val.trim().parse::<u8>() {
                level = Some(parsed.min(100));
            }
        } else if trimmed == "AC powered: true"
            || trimmed == "USB powered: true"
            || trimmed == "Wireless powered: true"
        {
            charging = true;
        }
    }

    (level, charging)
}

fn fetch_batched_device_props(
    adb_path: &str,
    serial: &str,
    need_ip: bool,
) -> BatchedDeviceProps {
    let script = if need_ip {
        "getprop ro.product.manufacturer; echo __SEP__; getprop ro.product.model; echo __SEP__; getprop ro.build.version.release; echo __SEP__; dumpsys battery; echo __SEP__; ip route"
    } else {
        "getprop ro.product.manufacturer; echo __SEP__; getprop ro.product.model; echo __SEP__; getprop ro.build.version.release; echo __SEP__; dumpsys battery"
    };

    let Ok(raw) = run_adb_stdout(adb_path, &["-s", serial, "shell", script]) else {
        return BatchedDeviceProps {
            manufacturer: String::new(),
            model: String::new(),
            android_version: String::new(),
            battery_level: None,
            is_charging: false,
            ip_address: None,
        };
    };

    let sections: Vec<&str> = raw.split("__SEP__").collect();
    let manufacturer = sections.first().map(|s| s.trim()).unwrap_or("").to_string();
    let model = sections.get(1).map(|s| s.trim()).unwrap_or("").to_string();
    let android_version = sections.get(2).map(|s| s.trim()).unwrap_or("").to_string();
    let (battery_level, is_charging) = sections
        .get(3)
        .map(|s| parse_battery_section(s))
        .unwrap_or((None, false));
    let ip_address = if need_ip {
        sections.get(4).and_then(|s| parse_ip_route(s))
    } else {
        None
    };

    BatchedDeviceProps {
        manufacturer,
        model,
        android_version,
        battery_level,
        is_charging,
        ip_address,
    }
}

pub fn get_device_wifi_ip(adb_path: &str, serial: &str) -> Option<String> {
    let out = run_adb_stdout(adb_path, &["-s", serial, "shell", "ip", "route"]).ok()?;
    parse_ip_route(&out)
}

/// Look up an Android virtual display ID created by `scrcpy --vd-name=<vd_name>`.
pub fn find_virtual_display_id(adb_path: &str, serial: &str, vd_name: &str) -> Option<u32> {
    let out = run_adb_stdout(adb_path, &["-s", serial, "shell", "dumpsys", "display"]).ok()?;
    parse_virtual_display_id(&out, vd_name)
}

pub fn parse_virtual_display_id(dumpsys: &str, vd_name: &str) -> Option<u32> {
    let mut current_id: Option<u32> = None;
    for line in dumpsys.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("mDisplayId=") {
            current_id = rest
                .split(|c: char| !c.is_ascii_digit())
                .next()
                .and_then(|n| n.parse::<u32>().ok());
        } else if let Some(idx) = trimmed.find("displayId=") {
            let rest = &trimmed[idx + "displayId=".len()..];
            if let Some(id) = rest
                .split(|c: char| !c.is_ascii_digit())
                .next()
                .and_then(|n| n.parse::<u32>().ok())
            {
                current_id = Some(id);
            }
        }

        if trimmed.contains(vd_name) {
            if let Some(id) = current_id {
                if id > 0 {
                    return Some(id);
                }
            }
            if let Some(idx) = trimmed.find("displayId=") {
                let rest = &trimmed[idx + "displayId=".len()..];
                if let Some(id) = rest
                    .split(|c: char| !c.is_ascii_digit())
                    .next()
                    .and_then(|n| n.parse::<u32>().ok())
                {
                    if id > 0 {
                        return Some(id);
                    }
                }
            }
        }
    }
    None
}

/// Query physical or virtual display dimensions (`width x height`).
pub fn get_display_dimensions(adb_path: &str, serial: &str, display_id: u32) -> (u32, u32) {
    if display_id == 0 {
        if let Ok(out) = run_adb_stdout(adb_path, &["-s", serial, "shell", "wm", "size"]) {
            if let Some(dims) = parse_wm_size(&out) {
                return dims;
            }
        }
    }
    if let Ok(out) = run_adb_stdout(adb_path, &["-s", serial, "shell", "dumpsys", "display"]) {
        if let Some(dims) = parse_display_dims_from_dumpsys(&out, display_id) {
            return dims;
        }
    }
    (1280, 720)
}

fn parse_wm_size(output: &str) -> Option<(u32, u32)> {
    let mut chosen: Option<(u32, u32)> = None;
    for line in output.lines() {
        let trimmed = line.trim();
        if let Some(colon) = trimmed.rfind(':') {
            let size_part = trimmed[colon + 1..].trim();
            let mut parts = size_part.split('x');
            if let (Some(w), Some(h)) = (parts.next(), parts.next()) {
                if let (Ok(w), Ok(h)) = (w.trim().parse::<u32>(), h.trim().parse::<u32>()) {
                    if w > 0 && h > 0 {
                        chosen = Some((w, h));
                    }
                }
            }
        }
    }
    chosen
}

fn parse_display_dims_from_dumpsys(dumpsys: &str, target_id: u32) -> Option<(u32, u32)> {
    let mut in_target = false;
    for line in dumpsys.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("mDisplayId=") {
            let parsed = rest
                .split(|c: char| !c.is_ascii_digit())
                .next()
                .and_then(|n| n.parse::<u32>().ok());
            in_target = parsed == Some(target_id);
        }
        if in_target {
            if let Some(idx) = trimmed.find("real ") {
                let rest = &trimmed[idx + 5..];
                let tokens: Vec<&str> = rest.split_whitespace().collect();
                if tokens.len() >= 3 && tokens[1] == "x" {
                    let w = tokens[0].trim_end_matches(',').parse::<u32>().ok();
                    let h = tokens[2].trim_end_matches(',').parse::<u32>().ok();
                    if let (Some(w), Some(h)) = (w, h) {
                        if w > 0 && h > 0 {
                            return Some((w, h));
                        }
                    }
                }
            }
        }
    }
    None
}

pub fn mock_devices() -> Vec<DeviceInfo> {
    vec![
        DeviceInfo {
            serial: "MOCK-USB-PIXEL9".to_string(),
            state: "device".to_string(),
            transport: DeviceTransport::Mock,
            model: "Pixel 9 Pro (Demo)".to_string(),
            manufacturer: "Google".to_string(),
            android_version: "15".to_string(),
            battery_level: Some(86),
            is_charging: true,
            ip_address: Some("192.168.1.42".to_string()),
        },
        DeviceInfo {
            serial: "192.168.1.58:5555".to_string(),
            state: "device".to_string(),
            transport: DeviceTransport::Mock,
            model: "Galaxy Tab S9 (Demo)".to_string(),
            manufacturer: "Samsung".to_string(),
            android_version: "14".to_string(),
            battery_level: Some(64),
            is_charging: false,
            ip_address: Some("192.168.1.58".to_string()),
        },
    ]
}

pub fn poll_devices(adb_path: &str, mock_mode: bool) -> Result<Vec<DeviceInfo>, String> {
    let mut devices = Vec::new();
    if mock_mode {
        devices.extend(mock_devices());
    }

    let raw = match run_adb_stdout(adb_path, &["devices", "-l"]) {
        Ok(out) => out,
        Err(e) => {
            if mock_mode {
                return Ok(devices);
            }
            return Err(e);
        }
    };

    for line in raw.lines().skip(1) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() < 2 {
            continue;
        }

        let serial = parts[0].to_string();
        let state = parts[1].to_string();
        let is_wifi = serial.contains(':') || serial.contains("_adb-tls-connect");
        let transport = if is_wifi {
            DeviceTransport::Wifi
        } else {
            DeviceTransport::Usb
        };

        let mut model_hint = String::new();
        for part in &parts[2..] {
            if let Some(m) = part.strip_prefix("model:") {
                model_hint = m.replace('_', " ");
            }
        }

        if state == "device" {
            let batched = fetch_batched_device_props(adb_path, &serial, !is_wifi);
            let ip_address = if is_wifi {
                serial.split(':').next().map(|s| s.to_string())
            } else {
                batched.ip_address
            };

            let model = if !batched.model.is_empty() {
                batched.model
            } else if !model_hint.is_empty() {
                model_hint
            } else {
                serial.clone()
            };

            devices.push(DeviceInfo {
                serial,
                state,
                transport,
                model,
                manufacturer: batched.manufacturer,
                android_version: batched.android_version,
                battery_level: batched.battery_level,
                is_charging: batched.is_charging,
                ip_address,
            });
        } else {
            devices.push(DeviceInfo {
                serial: serial.clone(),
                state,
                transport,
                model: if model_hint.is_empty() {
                    serial
                } else {
                    model_hint
                },
                manufacturer: String::new(),
                android_version: String::new(),
                battery_level: None,
                is_charging: false,
                ip_address: None,
            });
        }
    }

    Ok(devices)
}

pub fn push_file_or_install_apk(
    adb_path: &str,
    serial: &str,
    local_path: &str,
    is_mock: bool,
) -> TransferResult {
    let path = Path::new(local_path);
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();

    let is_apk = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("apk"))
        .unwrap_or(false);

    let kind = if is_apk { "apk" } else { "file" }.to_string();

    if is_mock {
        return TransferResult {
            success: true,
            kind,
            filename: filename.clone(),
            message: if is_apk {
                format!("Demo: Installed {filename} on mock device")
            } else {
                format!("Demo: Pushed {filename} to /sdcard/Download/{filename}")
            },
        };
    }

    let result = if is_apk {
        run_adb_stdout(adb_path, &["-s", serial, "install", "-r", local_path])
    } else {
        let dest = format!("/sdcard/Download/{filename}");
        run_adb_stdout(adb_path, &["-s", serial, "push", local_path, &dest])
    };

    match result {
        Ok(_) => TransferResult {
            success: true,
            kind,
            filename: filename.clone(),
            message: if is_apk {
                format!("Installed {filename}")
            } else {
                format!("Saved to /sdcard/Download/{filename}")
            },
        },
        Err(err) => TransferResult {
            success: false,
            kind,
            filename,
            message: err,
        },
    }
}

pub fn switch_to_wifi(adb_path: &str, serial: &str) -> Result<String, String> {
    let ip = get_device_wifi_ip(adb_path, serial)
        .ok_or_else(|| "Device is not connected to a Wi-Fi network.".to_string())?;

    run_adb_stdout(adb_path, &["-s", serial, "tcpip", "5555"])?;
    std::thread::sleep(std::time::Duration::from_millis(900));

    let target = format!("{ip}:5555");
    let out = run_adb_stdout(adb_path, &["connect", &target])?;
    if out.to_lowercase().contains("connected") || out.to_lowercase().contains("already") {
        Ok(target)
    } else {
        Err(format!("ADB connect returned: {out}"))
    }
}

pub fn pair_device(adb_path: &str, addr: &str, code: &str) -> Result<String, String> {
    run_adb_stdout(adb_path, &["pair", addr, code])
}

pub fn connect_device(adb_path: &str, addr: &str) -> Result<String, String> {
    run_adb_stdout(adb_path, &["connect", addr])
}

pub fn disconnect_device(adb_path: &str, addr: &str) -> Result<String, String> {
    run_adb_stdout(adb_path, &["disconnect", addr])
}
