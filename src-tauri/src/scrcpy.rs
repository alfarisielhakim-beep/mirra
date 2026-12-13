use crate::adb::hidden_command;
use crate::models::{AndroidAppInfo, AppSession, MirrorConfig, VirtualDisplayPreset};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::process::{Child, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use uuid::Uuid;
use zip::ZipArchive;

pub struct ManagedProcess {
    pub info: AppSession,
    pub child: Option<Child>,
    pub demo_window_label: Option<String>,
}

#[derive(Clone, Default)]
pub struct ScrcpySessionManager {
    inner: Arc<Mutex<HashMap<String, ManagedProcess>>>,
}

impl ScrcpySessionManager {
    pub fn list_sessions(&self) -> Vec<AppSession> {
        let guard = self.inner.lock().unwrap();
        let mut list: Vec<AppSession> = guard.values().map(|p| p.info.clone()).collect();
        list.sort_by_key(|s| s.started_at);
        list
    }

    pub fn start_mirror(
        &self,
        app: &AppHandle,
        scrcpy_path: &str,
        device_serial: &str,
        device_name: &str,
        config: &MirrorConfig,
        is_mock: bool,
    ) -> Result<AppSession, String> {
        let id = Uuid::new_v4().to_string();
        let started_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let info = AppSession {
            id: id.clone(),
            device_serial: device_serial.to_string(),
            device_name: device_name.to_string(),
            session_type: "mirror".to_string(),
            label: "Full Mirror".to_string(),
            package_name: None,
            started_at,
            is_mock,
        };

        if is_mock {
            let win_label = format!("demo-{}", &id[..8]);
            let screen_off = if config.turn_screen_off { "1" } else { "0" };
            let url = format!(
                "index.html?demoWindow=mirror&device={}&screenOff={}",
                url_encode(device_name),
                screen_off
            );
            if let Ok(win) = WebviewWindowBuilder::new(app, &win_label, WebviewUrl::App(url.into()))
                .title(format!("Mirra - {device_name}"))
                .inner_size(380.0, 760.0)
                .resizable(true)
                .decorations(!config.borderless)
                .always_on_top(config.always_on_top)
                .build()
            {
                let manager = self.clone();
                let app_h = app.clone();
                let sid = id.clone();
                win.on_window_event(move |ev| {
                    if let WindowEvent::Destroyed = ev {
                        let mut guard = manager.inner.lock().unwrap();
                        if guard.remove(&sid).is_some() {
                            let list: Vec<AppSession> =
                                guard.values().map(|p| p.info.clone()).collect();
                            drop(guard);
                            let _ = app_h.emit("sessions-updated", list);
                        }
                    }
                });
            }

            self.inner.lock().unwrap().insert(
                id,
                ManagedProcess {
                    info: info.clone(),
                    child: None,
                    demo_window_label: Some(win_label),
                },
            );
            let _ = app.emit("sessions-updated", self.list_sessions());
            return Ok(info);
        }

        let mut args: Vec<String> = vec![
            "-s".to_string(),
            device_serial.to_string(),
            "--window-title".to_string(),
            format!("Mirra - {device_name}"),
        ];

        if config.max_size > 0 {
            args.push("--max-size".to_string());
            args.push(config.max_size.to_string());
        }
        if config.max_fps > 0 {
            args.push("--max-fps".to_string());
            args.push(config.max_fps.to_string());
        }
        if config.bitrate_mbps > 0 {
            args.push("--video-bit-rate".to_string());
            args.push(format!("{}M", config.bitrate_mbps));
        }
        if config.turn_screen_off {
            args.push("--turn-screen-off".to_string());
        }
        if !config.audio_enabled {
            args.push("--no-audio".to_string());
        }
        if config.stay_awake {
            args.push("--stay-awake".to_string());
        }
        if config.always_on_top {
            args.push("--always-on-top".to_string());
        }
        if config.borderless {
            args.push("--window-borderless".to_string());
        }

        self.spawn_and_track(app, scrcpy_path, &args, info, config.borderless)
    }

    pub fn start_app_window(
        &self,
        app: &AppHandle,
        scrcpy_path: &str,
        device_serial: &str,
        device_name: &str,
        app_info: &AndroidAppInfo,
        display_preset: &VirtualDisplayPreset,
        audio_enabled: bool,
        always_on_top: bool,
        is_mock: bool,
    ) -> Result<AppSession, String> {
        let id = Uuid::new_v4().to_string();
        let started_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let info = AppSession {
            id: id.clone(),
            device_serial: device_serial.to_string(),
            device_name: device_name.to_string(),
            session_type: "app".to_string(),
            label: app_info.name.clone(),
            package_name: Some(app_info.package_name.clone()),
            started_at,
            is_mock,
        };

        if is_mock {
            let win_label = format!("demo-{}", &id[..8]);
            let (w, h) = match display_preset {
                VirtualDisplayPreset::Phone => (380.0, 760.0),
                VirtualDisplayPreset::Tablet => (760.0, 500.0),
                VirtualDisplayPreset::Desktop => (860.0, 540.0),
            };
            let url = format!(
                "index.html?demoWindow=app&appName={}&pkg={}&device={}",
                url_encode(&app_info.name),
                url_encode(&app_info.package_name),
                url_encode(device_name)
            );
            if let Ok(win) = WebviewWindowBuilder::new(app, &win_label, WebviewUrl::App(url.into()))
                .title(format!("{} - {device_name}", app_info.name))
                .inner_size(w, h)
                .resizable(true)
                .always_on_top(always_on_top)
                .build()
            {
                let manager = self.clone();
                let app_h = app.clone();
                let sid = id.clone();
                win.on_window_event(move |ev| {
                    if let WindowEvent::Destroyed = ev {
                        let mut guard = manager.inner.lock().unwrap();
                        if guard.remove(&sid).is_some() {
                            let list: Vec<AppSession> =
                                guard.values().map(|p| p.info.clone()).collect();
                            drop(guard);
                            let _ = app_h.emit("sessions-updated", list);
                        }
                    }
                });
            }

            self.inner.lock().unwrap().insert(
                id,
                ManagedProcess {
                    info: info.clone(),
                    child: None,
                    demo_window_label: Some(win_label),
                },
            );
            let _ = app.emit("sessions-updated", self.list_sessions());
            return Ok(info);
        }

        let display_spec = match display_preset {
            VirtualDisplayPreset::Phone => "1080x2400/420",
            VirtualDisplayPreset::Tablet => "1600x1000/240",
            VirtualDisplayPreset::Desktop => "1920x1080/220",
        };

        let mut args = vec![
            "-s".to_string(),
            device_serial.to_string(),
            // scrcpy uses getopt_long optional-arg syntax, so '=' is required.
            format!("--new-display={display_spec}"),
            format!("--start-app=+{}", app_info.package_name),
            "--window-title".to_string(),
            format!("{} - {device_name}", app_info.name),
        ];

        if !audio_enabled {
            args.push("--no-audio".to_string());
        }
        if always_on_top {
            args.push("--always-on-top".to_string());
        }

        self.spawn_and_track(app, scrcpy_path, &args, info, false)
    }

    fn spawn_and_track(
        &self,
        app: &AppHandle,
        scrcpy_path: &str,
        args: &[String],
        info: AppSession,
        rounded_corners: bool,
    ) -> Result<AppSession, String> {
        let child = hidden_command(scrcpy_path)
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to start scrcpy ({scrcpy_path}): {e}"))?;

        #[cfg(target_os = "windows")]
        if rounded_corners {
            let pid = child.id();
            std::thread::spawn(move || {
                apply_rounded_corners_for_pid(pid);
            });
        }
        #[cfg(not(target_os = "windows"))]
        let _ = rounded_corners;

        let session_id = info.id.clone();
        let label = info.label.clone();
        self.inner.lock().unwrap().insert(
            session_id.clone(),
            ManagedProcess {
                info: info.clone(),
                child: Some(child),
                demo_window_label: None,
            },
        );
        let _ = app.emit("sessions-updated", self.list_sessions());

        let manager = self.clone();
        let app_handle = app.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            let exit_status = {
                let mut guard = manager.inner.lock().unwrap();
                match guard.get_mut(&session_id) {
                    Some(proc) => match proc.child.as_mut() {
                        Some(c) => match c.try_wait() {
                            Ok(Some(status)) => Some(Ok(status)),
                            Err(e) => Some(Err(e.to_string())),
                            Ok(None) => None,
                        },
                        None => None,
                    },
                    None => break,
                }
            };

            if let Some(status_res) = exit_status {
                let mut guard = manager.inner.lock().unwrap();
                if let Some(mut removed) = guard.remove(&session_id) {
                    let list: Vec<AppSession> = guard.values().map(|p| p.info.clone()).collect();
                    drop(guard);

                    if let Ok(status) = status_res {
                        if !status.success() {
                            if let Some(mut child) = removed.child.take() {
                                if let Some(mut stderr) = child.stderr.take() {
                                    let mut err_buf = String::new();
                                    let _ = stderr.read_to_string(&mut err_buf);
                                    let msg = err_buf
                                        .lines()
                                        .rfind(|l| !l.trim().is_empty())
                                        .unwrap_or("scrcpy exited unexpectedly")
                                        .trim()
                                        .to_string();
                                    let _ = app_handle
                                        .emit("session-error", format!("{label}: {msg}"));
                                }
                            }
                        }
                    }

                    let _ = app_handle.emit("sessions-updated", list);
                }
                break;
            }
        });

        Ok(info)
    }

    pub fn stop_session(&self, app: &AppHandle, session_id: &str) -> Result<(), String> {
        let mut guard = self.inner.lock().unwrap();
        if let Some(mut proc) = guard.remove(session_id) {
            if let Some(ref mut child) = proc.child {
                let _ = child.kill();
                let _ = child.wait();
            }
            if let Some(ref label) = proc.demo_window_label {
                if let Some(win) = app.get_webview_window(label) {
                    let _ = win.close();
                }
            }
        }
        let list: Vec<AppSession> = guard.values().map(|p| p.info.clone()).collect();
        drop(guard);
        let _ = app.emit("sessions-updated", list);
        Ok(())
    }

    pub fn stop_all(&self, app: Option<&AppHandle>) {
        let mut guard = self.inner.lock().unwrap();
        for (_, mut proc) in guard.drain() {
            if let Some(ref mut child) = proc.child {
                let _ = child.kill();
                let _ = child.wait();
            }
            if let (Some(app_handle), Some(ref label)) = (app, &proc.demo_window_label) {
                if let Some(win) = app_handle.get_webview_window(label) {
                    let _ = win.close();
                }
            }
        }
        drop(guard);
        if let Some(app_handle) = app {
            let _ = app_handle.emit("sessions-updated", Vec::<AppSession>::new());
        }
    }
}

fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.' {
            out.push(b as char);
        } else if b == b' ' {
            out.push('+');
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn get_scrcpy_version(scrcpy_path: &str) -> Option<String> {
    let output = hidden_command(scrcpy_path).arg("--version").output().ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.lines().next().map(|s| s.trim().to_string())
}

pub fn list_device_apps(
    scrcpy_path: &str,
    serial: &str,
    is_mock: bool,
) -> Result<Vec<AndroidAppInfo>, String> {
    if is_mock {
        return Ok(vec![
            AndroidAppInfo {
                name: "WhatsApp".to_string(),
                package_name: "com.whatsapp".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "Spotify".to_string(),
                package_name: "com.spotify.music".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "YouTube".to_string(),
                package_name: "com.google.android.youtube".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "Chrome".to_string(),
                package_name: "com.android.chrome".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "Telegram".to_string(),
                package_name: "org.telegram.messenger".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "Discord".to_string(),
                package_name: "com.discord".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "Instagram".to_string(),
                package_name: "com.instagram.android".to_string(),
                icon_url: None,
            },
            AndroidAppInfo {
                name: "Files".to_string(),
                package_name: "com.google.android.apps.nbu.files".to_string(),
                icon_url: None,
            },
        ]);
    }

    let output = hidden_command(scrcpy_path)
        .args(["-s", serial, "--list-apps"])
        .output()
        .map_err(|e| format!("Failed to run scrcpy --list-apps: {e}"))?;

    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );

    let mut apps = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        let clean = trimmed
            .strip_prefix('*')
            .or_else(|| trimmed.strip_prefix('-'))
            .map(|s| s.trim());

        if let Some(rest) = clean {
            if let Some(last_space) = rest.rfind(char::is_whitespace) {
                let name = rest[..last_space].trim();
                let pkg = rest[last_space..].trim();
                if !name.is_empty() && pkg.contains('.') && !pkg.contains(':') {
                    apps.push(AndroidAppInfo {
                        name: name.to_string(),
                        package_name: pkg.to_string(),
                        icon_url: None,
                    });
                }
            }
        }
    }

    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(apps)
}

pub fn extract_app_icon_data_url(
    app: &AppHandle,
    adb_path: &str,
    serial: &str,
    package_name: &str,
    is_mock: bool,
) -> Option<String> {
    if is_mock {
        return None;
    }

    let safe_pkg: String = package_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '_' { c } else { '_' })
        .collect();

    let cache_dir = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("mirra-cache"))
        .join("icons");
    let _ = fs::create_dir_all(&cache_dir);
    let cached_png = cache_dir.join(format!("{safe_pkg}.png"));

    if let Ok(bytes) = fs::read(&cached_png) {
        if bytes.starts_with(b"\x89PNG") {
            return Some(format!("data:image/png;base64,{}", BASE64.encode(bytes)));
        }
    }

    let path_out = hidden_command(adb_path)
        .args(["-s", serial, "shell", "pm", "path", package_name])
        .output()
        .ok()?;
    if !path_out.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&path_out.stdout);
    let remote_apk = stdout
        .lines()
        .filter_map(|l| l.trim().strip_prefix("package:"))
        .find(|p| p.ends_with("base.apk"))
        .or_else(|| {
            stdout
                .lines()
                .filter_map(|l| l.trim().strip_prefix("package:"))
                .next()
        })?
        .to_string();

    let tmp_apk = cache_dir.join(format!("{safe_pkg}.tmp.apk"));
    let pull = hidden_command(adb_path)
        .args(["-s", serial, "pull", &remote_apk])
        .arg(&tmp_apk)
        .output()
        .ok()?;

    if !pull.status.success() {
        let _ = fs::remove_file(&tmp_apk);
        return None;
    }

    let icon_bytes = read_launcher_png_from_apk(&tmp_apk);
    let _ = fs::remove_file(&tmp_apk);

    if let Some(bytes) = icon_bytes {
        let _ = fs::write(&cached_png, &bytes);
        return Some(format!("data:image/png;base64,{}", BASE64.encode(bytes)));
    }

    None
}

fn read_launcher_png_from_apk(apk_path: &std::path::Path) -> Option<Vec<u8>> {
    let file = fs::File::open(apk_path).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;

    let density_rank = |name: &str| -> u8 {
        if name.contains("xxxhdpi") {
            5
        } else if name.contains("xxhdpi") {
            4
        } else if name.contains("xhdpi") {
            3
        } else if name.contains("hdpi") {
            2
        } else {
            1
        }
    };

    let mut best_name: Option<String> = None;
    let mut best_score: u8 = 0;

    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        let name = entry.name().to_string();
        if !name.ends_with(".png") {
            continue;
        }
        let lower = name.to_lowercase();
        let is_launcher = lower.contains("ic_launcher.png")
            || lower.contains("ic_launcher_round.png")
            || lower.contains("app_icon.png");
        if is_launcher {
            let score = density_rank(&lower) + if lower.contains("round") { 0 } else { 1 };
            if score > best_score {
                best_score = score;
                best_name = Some(name);
            }
        }
    }

    let target = best_name?;
    let mut entry = archive.by_name(&target).ok()?;
    let mut buf = Vec::new();
    entry.read_to_end(&mut buf).ok()?;
    if buf.starts_with(b"\x89PNG") {
        Some(buf)
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
fn apply_rounded_corners_for_pid(target_pid: u32) {
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: u32 = 2;

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(lp_enum_func: extern "system" fn(isize, isize) -> i32, l_param: isize) -> i32;
        fn GetWindowThreadProcessId(h_wnd: isize, lpdw_process_id: *mut u32) -> u32;
        fn IsWindowVisible(h_wnd: isize) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const u32,
            cb_attribute: u32,
        ) -> i32;
    }

    struct SearchState {
        target_pid: u32,
        applied: bool,
    }

    extern "system" fn enum_cb(hwnd: isize, l_param: isize) -> i32 {
        unsafe {
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            let state = &mut *(l_param as *mut SearchState);
            if pid == state.target_pid {
                let pref = DWMWCP_ROUND;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    &pref,
                    std::mem::size_of::<u32>() as u32,
                );
                state.applied = true;
            }
            1
        }
    }

    // Poll briefly until scrcpy creates its visible SDL window.
    for _ in 0..20 {
        std::thread::sleep(std::time::Duration::from_millis(150));
        let mut state = SearchState {
            target_pid,
            applied: false,
        };
        unsafe {
            EnumWindows(enum_cb, &mut state as *mut SearchState as isize);
        }
        if state.applied {
            break;
        }
    }
}
