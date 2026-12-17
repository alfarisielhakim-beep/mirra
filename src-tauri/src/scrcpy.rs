use crate::adb::{hidden_command, hidden_command_priority};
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
    pub pill_window_label: Option<String>,
    pub grip_window_label: Option<String>,
    pub scrcpy_hwnd: Option<isize>,
    pub scrcpy_pid: Option<u32>,
    pub vd_name: Option<String>,
    pub aspect_ratio: f64,
    pub pill_w: i32,
    pub pill_h: i32,
    pub grip_h: i32,
}

#[derive(Debug, Clone)]
pub struct SessionTarget {
    pub device_serial: String,
    pub vd_name: Option<String>,
    pub scrcpy_pid: Option<u32>,
    pub scrcpy_hwnd: Option<isize>,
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

    /// Return the most recent active non-mock session for a device (preferring DeX app windows if one is open).
    pub fn latest_target_for_device(&self, device_serial: &str) -> Option<SessionTarget> {
        let guard = self.inner.lock().unwrap();
        guard
            .values()
            .filter(|p| !p.info.is_mock && p.info.device_serial == device_serial)
            .max_by_key(|p| (p.vd_name.is_some(), p.info.started_at))
            .map(|p| SessionTarget {
                device_serial: p.info.device_serial.clone(),
                vd_name: p.vd_name.clone(),
                scrcpy_pid: p.scrcpy_pid,
                scrcpy_hwnd: p.scrcpy_hwnd,
            })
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
                    pill_window_label: None,
                    grip_window_label: None,
                    scrcpy_hwnd: None,
                    scrcpy_pid: None,
                    vd_name: None,
                    aspect_ratio: 0.5,
                    pill_w: 180,
                    pill_h: 28,
                    grip_h: 20,
                },
            );
            let _ = app.emit("sessions-updated", self.list_sessions());
            return Ok(info);
        }

        let allow_audio = config.audio_enabled && !self.has_active_session_for_device(device_serial);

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
        push_stream_quality_and_input_args(&mut args, config, allow_audio);

        if config.turn_screen_off {
            args.push("--turn-screen-off".to_string());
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

        self.spawn_and_track(
            app,
            scrcpy_path,
            &args,
            info,
            None,
            config.borderless,
            config.always_on_top,
        )
    }

    pub fn start_app_window(
        &self,
        app: &AppHandle,
        scrcpy_path: &str,
        device_serial: &str,
        device_name: &str,
        app_info: &AndroidAppInfo,
        display_preset: &VirtualDisplayPreset,
        config: &MirrorConfig,
        single_dex_window: bool,
        clean_dex_display: bool,
        app_compat_mode: bool,
        is_mock: bool,
    ) -> Result<AppSession, String> {
        if single_dex_window {
            self.stop_dex_sessions_for_device(app, device_serial);
        }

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
                    pill_window_label: None,
                    grip_window_label: None,
                    scrcpy_hwnd: None,
                    scrcpy_pid: None,
                    vd_name: None,
                    aspect_ratio: 0.5,
                    pill_w: 180,
                    pill_h: 28,
                    grip_h: 20,
                },
            );
            let _ = app.emit("sessions-updated", self.list_sessions());
            return Ok(info);
        }

        let allow_audio = config.audio_enabled && !self.has_active_session_for_device(device_serial);

        let display_spec = match display_preset {
            VirtualDisplayPreset::Phone => "720x1560/300",
            VirtualDisplayPreset::Tablet => "1024x640/180",
            VirtualDisplayPreset::Desktop => "1280x720/160",
        };

        let vd_name = if app_compat_mode {
            None
        } else {
            Some(format!("mirra-{}", &id[..8]))
        };

        let mut args = vec!["-s".to_string(), device_serial.to_string()];

        if let Some(ref vd) = vd_name {
            // scrcpy uses getopt_long optional-arg syntax, so '=' is required.
            args.push(format!("--new-display={display_spec}"));
            args.push(format!("--vd-name={vd}"));
            if clean_dex_display {
                args.push("--no-vd-system-decorations".to_string());
            }
        }

        args.push(format!("--start-app=+{}", app_info.package_name));
        args.push("--window-title".to_string());
        args.push(format!("{} - {device_name}", app_info.name));

        if config.max_size > 0 && config.max_size < 1080 {
            args.push("--max-size".to_string());
            args.push(config.max_size.to_string());
        }

        push_stream_quality_and_input_args(&mut args, config, allow_audio);

        if config.always_on_top {
            args.push("--always-on-top".to_string());
        }

        self.spawn_and_track(
            app,
            scrcpy_path,
            &args,
            info,
            vd_name,
            false,
            config.always_on_top,
        )
    }

    fn has_active_session_for_device(&self, device_serial: &str) -> bool {
        let guard = self.inner.lock().unwrap();
        guard
            .values()
            .any(|p| !p.info.is_mock && p.info.device_serial == device_serial)
    }

    fn stop_dex_sessions_for_device(&self, app: &AppHandle, device_serial: &str) {
        let ids: Vec<String> = {
            let guard = self.inner.lock().unwrap();
            guard
                .iter()
                .filter(|(_, p)| p.info.session_type == "app" && p.info.device_serial == device_serial)
                .map(|(id, _)| id.clone())
                .collect()
        };
        for id in ids {
            let _ = self.stop_session(app, &id);
        }
    }

    fn spawn_and_track(
        &self,
        app: &AppHandle,
        scrcpy_path: &str,
        args: &[String],
        info: AppSession,
        vd_name: Option<String>,
        borderless: bool,
        always_on_top: bool,
    ) -> Result<AppSession, String> {
        let child = hidden_command_priority(scrcpy_path)
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to start scrcpy ({scrcpy_path}): {e}"))?;

        let pid = child.id();
        let session_id = info.id.clone();
        let label = info.label.clone();
        let device_name = info.device_name.clone();

        #[cfg(target_os = "windows")]
        {
            let manager_c = self.clone();
            let app_c = app.clone();
            let sid_c = session_id.clone();
            std::thread::spawn(move || {
                if borderless {
                    setup_borderless_window_and_pill(
                        pid,
                        manager_c,
                        app_c,
                        sid_c,
                        device_name,
                        always_on_top,
                    );
                } else {
                    apply_icon_to_scrcpy_pid(&app_c, &manager_c, &sid_c, pid);
                }
            });
        }
        #[cfg(not(target_os = "windows"))]
        let _ = (borderless, always_on_top, device_name);

        self.inner.lock().unwrap().insert(
            session_id.clone(),
            ManagedProcess {
                info: info.clone(),
                child: Some(child),
                demo_window_label: None,
                pill_window_label: None,
                grip_window_label: None,
                scrcpy_hwnd: None,
                scrcpy_pid: Some(pid),
                vd_name,
                aspect_ratio: 0.5,
                pill_w: 180,
                pill_h: 28,
                grip_h: 20,
            },
        );
        let _ = app.emit("sessions-updated", self.list_sessions());

        let manager = self.clone();
        let app_handle = app.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            let (exit_status, overlay_sync) = {
                let mut guard = manager.inner.lock().unwrap();
                match guard.get_mut(&session_id) {
                    Some(proc) => match proc.child.as_mut() {
                        Some(c) => match c.try_wait() {
                            Ok(Some(status)) => (Some(Ok(status)), None),
                            Err(e) => (Some(Err(e.to_string())), None),
                            Ok(None) => {
                                let sync = proc.scrcpy_hwnd.map(|h| {
                                    (
                                        h,
                                        proc.pill_window_label.clone(),
                                        proc.grip_window_label.clone(),
                                    )
                                });
                                (None, sync)
                            }
                        },
                        None => (None, None),
                    },
                    None => break,
                }
            };

            #[cfg(target_os = "windows")]
            if let Some((hwnd, pill_opt, grip_opt)) = overlay_sync {
                if is_window_visible_not_iconic(hwnd) {
                    if let Some(ref lbl) = pill_opt {
                        if let Some(w) = app_handle.get_webview_window(lbl) {
                            if let Ok(raw) = w.hwnd() {
                                ensure_window_visible(raw.0 as isize);
                            }
                        }
                    }
                    if let Some(ref lbl) = grip_opt {
                        if let Some(w) = app_handle.get_webview_window(lbl) {
                            if let Ok(raw) = w.hwnd() {
                                ensure_window_visible(raw.0 as isize);
                            }
                        }
                    }
                }
            }
            #[cfg(not(target_os = "windows"))]
            let _ = overlay_sync;

            if let Some(status_res) = exit_status {
                let mut guard = manager.inner.lock().unwrap();
                if let Some(mut removed) = guard.remove(&session_id) {
                    let list: Vec<AppSession> = guard.values().map(|p| p.info.clone()).collect();
                    drop(guard);

                    if let Some(ref pill_label) = removed.pill_window_label {
                        if let Some(win) = app_handle.get_webview_window(pill_label) {
                            let _ = win.close();
                        }
                    }
                    if let Some(ref grip_label) = removed.grip_window_label {
                        if let Some(win) = app_handle.get_webview_window(grip_label) {
                            let _ = win.close();
                        }
                    }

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

    pub fn resize_mirror_session(
        &self,
        app: &AppHandle,
        session_id: &str,
        pointer_x: i32,
        _pointer_y: i32,
    ) {
        #[cfg(target_os = "windows")]
        {
            let (scrcpy_hwnd, aspect, pill_label, grip_label, pill_w, pill_h, grip_h) = {
                let guard = self.inner.lock().unwrap();
                let Some(proc) = guard.get(session_id) else {
                    return;
                };
                let Some(hwnd) = proc.scrcpy_hwnd else {
                    return;
                };
                (
                    hwnd,
                    proc.aspect_ratio,
                    proc.pill_window_label.clone(),
                    proc.grip_window_label.clone(),
                    proc.pill_w,
                    proc.pill_h,
                    proc.grip_h,
                )
            };

            let Some(cur) = get_hwnd_rect(scrcpy_hwnd) else {
                return;
            };
            let new_w = (pointer_x - 6 - cur.left).max(220);
            let new_h = ((new_w as f64 / aspect).round() as i32).max(320);
            resize_hwnd(scrcpy_hwnd, new_w, new_h);

            if let Some(ref lbl) = pill_label {
                if let Some(w) = app.get_webview_window(lbl) {
                    let _ = w.set_position(tauri::PhysicalPosition::new(
                        cur.left + (new_w - pill_w) / 2,
                        (cur.top - pill_h - 4).max(4),
                    ));
                }
            }
            if let Some(ref lbl) = grip_label {
                if let Some(w) = app.get_webview_window(lbl) {
                    let _ = w.set_position(tauri::PhysicalPosition::new(
                        cur.left + new_w - 3,
                        cur.top + new_h - grip_h + 3,
                    ));
                }
            }
        }
        #[cfg(not(target_os = "windows"))]
        let _ = (app, session_id, pointer_x, _pointer_y);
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
            if let Some(ref label) = proc.pill_window_label {
                if let Some(win) = app.get_webview_window(label) {
                    let _ = win.close();
                }
            }
            if let Some(ref label) = proc.grip_window_label {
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
            if let (Some(app_handle), Some(ref label)) = (app, &proc.pill_window_label) {
                if let Some(win) = app_handle.get_webview_window(label) {
                    let _ = win.close();
                }
            }
            if let (Some(app_handle), Some(ref label)) = (app, &proc.grip_window_label) {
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
#[repr(C)]
#[derive(Clone, Copy)]
struct WinRect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[cfg(target_os = "windows")]
fn get_hwnd_rect(hwnd: isize) -> Option<WinRect> {
    #[link(name = "user32")]
    extern "system" {
        fn GetWindowRect(h_wnd: isize, lp_rect: *mut WinRect) -> i32;
    }

    let mut rect = WinRect {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    unsafe {
        if GetWindowRect(hwnd, &mut rect) != 0 {
            Some(rect)
        } else {
            None
        }
    }
}

#[cfg(target_os = "windows")]
fn set_owner_hwnd(child_hwnd: isize, owner_hwnd: isize) {
    const GWLP_HWNDPARENT: i32 = -8;
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowLongPtrW(h_wnd: isize, n_index: i32, dw_new_long: isize) -> isize;
    }
    unsafe {
        let _ = SetWindowLongPtrW(child_hwnd, GWLP_HWNDPARENT, owner_hwnd);
    }
}

#[cfg(target_os = "windows")]
fn is_window_visible_not_iconic(hwnd: isize) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn IsWindowVisible(h_wnd: isize) -> i32;
        fn IsIconic(h_wnd: isize) -> i32;
    }
    unsafe { IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 }
}

#[cfg(target_os = "windows")]
fn ensure_window_visible(hwnd: isize) {
    const SW_SHOWNOACTIVATE: i32 = 4;
    #[link(name = "user32")]
    extern "system" {
        fn IsWindowVisible(h_wnd: isize) -> i32;
        fn ShowWindow(h_wnd: isize, n_cmd_show: i32) -> i32;
    }
    unsafe {
        if IsWindowVisible(hwnd) == 0 {
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        }
    }
}

#[cfg(target_os = "windows")]
fn resize_hwnd(hwnd: isize, w: i32, h: i32) {
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            h_wnd: isize,
            h_wnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    unsafe {
        let _ = SetWindowPos(hwnd, 0, 0, 0, w, h, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
    }
}

#[cfg(target_os = "windows")]
fn move_hwnd(hwnd: isize, x: i32, y: i32) {
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            h_wnd: isize,
            h_wnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    unsafe {
        let _ = SetWindowPos(hwnd, 0, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }
}

#[cfg(target_os = "windows")]
fn apply_mirra_window_icon(app: &AppHandle, target_hwnd: isize) {
    const WM_GETICON: u32 = 0x007F;
    const WM_SETICON: u32 = 0x0080;
    const ICON_SMALL: usize = 0;
    const ICON_BIG: usize = 1;
    const GCLP_HICON: i32 = -14;
    const GCLP_HICONSM: i32 = -34;

    #[link(name = "user32")]
    extern "system" {
        fn SendMessageW(h_wnd: isize, msg: u32, w_param: usize, l_param: isize) -> isize;
        fn GetClassLongPtrW(h_wnd: isize, n_index: i32) -> isize;
    }

    let Some(main_win) = app.get_webview_window("main") else {
        return;
    };
    let Ok(raw_main) = main_win.hwnd() else {
        return;
    };
    let main_hwnd = raw_main.0 as isize;

    unsafe {
        let mut big_icon = SendMessageW(main_hwnd, WM_GETICON, ICON_BIG, 0);
        if big_icon == 0 {
            big_icon = GetClassLongPtrW(main_hwnd, GCLP_HICON);
        }
        let mut small_icon = SendMessageW(main_hwnd, WM_GETICON, ICON_SMALL, 0);
        if small_icon == 0 {
            small_icon = GetClassLongPtrW(main_hwnd, GCLP_HICONSM);
        }
        if big_icon != 0 {
            SendMessageW(target_hwnd, WM_SETICON, ICON_BIG, big_icon);
        }
        if small_icon != 0 {
            SendMessageW(target_hwnd, WM_SETICON, ICON_SMALL, small_icon);
        } else if big_icon != 0 {
            SendMessageW(target_hwnd, WM_SETICON, ICON_SMALL, big_icon);
        }
    }
}

#[cfg(target_os = "windows")]
pub fn find_live_scrcpy_hwnd_by_pid(target_pid: u32) -> isize {
    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(lp_enum_func: extern "system" fn(isize, isize) -> i32, l_param: isize) -> i32;
        fn GetWindowThreadProcessId(h_wnd: isize, lpdw_process_id: *mut u32) -> u32;
        fn IsWindowVisible(h_wnd: isize) -> i32;
    }

    struct SearchState {
        target_pid: u32,
        found_hwnd: isize,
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
                if let Some(r) = get_hwnd_rect(hwnd) {
                    if (r.right - r.left) >= 200 && (r.bottom - r.top) >= 200 {
                        state.found_hwnd = hwnd;
                        return 0;
                    }
                }
            }
            1
        }
    }

    let mut state = SearchState {
        target_pid,
        found_hwnd: 0,
    };
    unsafe {
        EnumWindows(enum_cb, &mut state as *mut SearchState as isize);
    }
    state.found_hwnd
}

#[cfg(target_os = "windows")]
fn find_scrcpy_hwnd_by_pid(target_pid: u32) -> isize {
    for _ in 0..40 {
        std::thread::sleep(std::time::Duration::from_millis(150));
        let hwnd = find_live_scrcpy_hwnd_by_pid(target_pid);
        if hwnd != 0 {
            return hwnd;
        }
    }
    0
}

#[cfg(target_os = "windows")]
pub fn get_hwnd_client_screen_rect(hwnd: isize) -> Option<(i32, i32, i32, i32)> {
    const SW_RESTORE: i32 = 9;
    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn IsIconic(h_wnd: isize) -> i32;
        fn ShowWindow(h_wnd: isize, n_cmd_show: i32) -> i32;
        fn GetClientRect(h_wnd: isize, lp_rect: *mut WinRect) -> i32;
        fn ClientToScreen(h_wnd: isize, lp_point: *mut Point) -> i32;
    }
    let mut rect = WinRect {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let mut pt = Point { x: 0, y: 0 };
    unsafe {
        if IsIconic(hwnd) != 0 {
            let _ = ShowWindow(hwnd, SW_RESTORE);
            std::thread::sleep(std::time::Duration::from_millis(120));
        }
        if GetClientRect(hwnd, &mut rect) != 0 && ClientToScreen(hwnd, &mut pt) != 0 {
            let w = rect.right - rect.left;
            let h = rect.bottom - rect.top;
            if w > 0 && h > 0 {
                return Some((pt.x, pt.y, w, h));
            }
        }
    }
    get_hwnd_rect(hwnd).and_then(|r| {
        let w = r.right - r.left;
        let h = r.bottom - r.top;
        if w > 0 && h > 0 {
            Some((r.left, r.top, w, h))
        } else {
            None
        }
    })
}

#[cfg(target_os = "windows")]
fn apply_icon_to_scrcpy_pid(
    app: &AppHandle,
    manager: &ScrcpySessionManager,
    session_id: &str,
    target_pid: u32,
) {
    let hwnd = find_scrcpy_hwnd_by_pid(target_pid);
    if hwnd != 0 {
        {
            let mut guard = manager.inner.lock().unwrap();
            if let Some(proc) = guard.get_mut(session_id) {
                proc.scrcpy_hwnd = Some(hwnd);
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
        apply_mirra_window_icon(app, hwnd);
    }
}

#[cfg(target_os = "windows")]
fn setup_borderless_window_and_pill(
    target_pid: u32,
    manager: ScrcpySessionManager,
    app: AppHandle,
    session_id: String,
    device_name: String,
    always_on_top: bool,
) {
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: u32 = 2;

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const u32,
            cb_attribute: u32,
        ) -> i32;
    }

    let scrcpy_hwnd = find_scrcpy_hwnd_by_pid(target_pid);
    if scrcpy_hwnd == 0 {
        return;
    }

    // Let scrcpy finish its initial SDL_SetWindowSize / SDL_SetWindowPosition,
    // then apply Windows 11 rounded corners and Mirra's taskbar icon.
    std::thread::sleep(std::time::Duration::from_millis(300));
    apply_mirra_window_icon(&app, scrcpy_hwnd);
    unsafe {
        let pref = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            scrcpy_hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &pref,
            std::mem::size_of::<u32>() as u32,
        );
    }

    let Some(rect) = get_hwnd_rect(scrcpy_hwnd) else {
        return;
    };

    let app_h = app.clone();
    let _ = app.run_on_main_thread(move || {
        {
            let guard = manager.inner.lock().unwrap();
            if !guard.contains_key(&session_id) {
                return;
            }
        }

        let pill_label = format!("mirror-pill-{}", &session_id[..8]);
        let url = format!(
            "index.html?mirrorPill=1&sessionId={}&device={}",
            url_encode(&session_id),
            url_encode(&device_name)
        );

        let Ok(win) = WebviewWindowBuilder::new(&app_h, &pill_label, WebviewUrl::App(url.into()))
            .title(format!("Mirra Pill - {device_name}"))
            .inner_size(180.0, 28.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .skip_taskbar(true)
            .resizable(false)
            .always_on_top(always_on_top)
            .build()
        else {
            return;
        };

        let pill_size = win
            .outer_size()
            .unwrap_or(tauri::PhysicalSize::new(180, 28));
        let scrcpy_w = (rect.right - rect.left).max(180);
        let scrcpy_h = (rect.bottom - rect.top).max(240);
        let aspect = scrcpy_w as f64 / scrcpy_h as f64;
        let pill_w = pill_size.width as i32;
        let pill_h = pill_size.height as i32;
        let pill_x = rect.left + (scrcpy_w - pill_w) / 2;
        let pill_y = (rect.top - pill_h - 4).max(4);
        let _ = win.set_position(tauri::PhysicalPosition::new(pill_x, pill_y));

        // If the pill was clamped to the top of the screen, align scrcpy right below it.
        let initial_top = if rect.top < pill_h + 8 {
            let aligned_y = pill_y + pill_h + 4;
            move_hwnd(scrcpy_hwnd, rect.left, aligned_y);
            aligned_y
        } else {
            rect.top
        };

        if let Ok(raw) = win.hwnd() {
            set_owner_hwnd(raw.0 as isize, scrcpy_hwnd);
        }

        let grip_label = format!("mirror-resize-{}", &session_id[..8]);
        let grip_url = format!(
            "index.html?mirrorResize=1&sessionId={}",
            url_encode(&session_id)
        );
        let grip_win = WebviewWindowBuilder::new(
            &app_h,
            &grip_label,
            WebviewUrl::App(grip_url.into()),
        )
        .title(format!("Mirra Resize - {device_name}"))
        .inner_size(20.0, 20.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(false)
        .always_on_top(always_on_top)
        .build()
        .ok();

        let grip_size = grip_win
            .as_ref()
            .and_then(|g| g.outer_size().ok())
            .unwrap_or(tauri::PhysicalSize::new(20, 20));
        let grip_h = grip_size.height as i32;
        if let Some(ref g) = grip_win {
            if let Ok(raw) = g.hwnd() {
                set_owner_hwnd(raw.0 as isize, scrcpy_hwnd);
            }
            let _ = g.set_position(tauri::PhysicalPosition::new(
                rect.left + scrcpy_w - 3,
                initial_top + scrcpy_h - grip_h + 3,
            ));
        }

        let grip_for_pill = grip_win.clone();
        win.on_window_event(move |ev| {
            if let WindowEvent::Moved(pos) = ev {
                let live_rect = get_hwnd_rect(scrcpy_hwnd);
                let live_w = live_rect
                    .map(|r| (r.right - r.left).max(180))
                    .unwrap_or(scrcpy_w);
                let live_h = live_rect
                    .map(|r| (r.bottom - r.top).max(240))
                    .unwrap_or(scrcpy_h);
                let target_x = pos.x - (live_w - pill_w) / 2;
                let target_y = pos.y + pill_h + 4;
                move_hwnd(scrcpy_hwnd, target_x, target_y);
                if let Some(ref g) = grip_for_pill {
                    let _ = g.set_position(tauri::PhysicalPosition::new(
                        target_x + live_w - 3,
                        target_y + live_h - grip_h + 3,
                    ));
                }
            }
        });

        let mut guard = manager.inner.lock().unwrap();
        if let Some(proc) = guard.get_mut(&session_id) {
            proc.pill_window_label = Some(pill_label);
            proc.scrcpy_hwnd = Some(scrcpy_hwnd);
            proc.aspect_ratio = aspect;
            proc.pill_w = pill_w;
            proc.pill_h = pill_h;
            proc.grip_h = grip_h;
            if grip_win.is_some() {
                proc.grip_window_label = Some(grip_label);
            }
        } else {
            let _ = win.close();
            if let Some(g) = grip_win {
                let _ = g.close();
            }
        }
    });
}

fn push_stream_quality_and_input_args(
    args: &mut Vec<String>,
    config: &MirrorConfig,
    allow_audio: bool,
) {
    if config.max_fps > 0 {
        args.push("--max-fps".to_string());
        args.push(config.max_fps.to_string());
    }
    if config.bitrate_mbps > 0 {
        args.push("--video-bit-rate".to_string());
        args.push(format!("{}M", config.bitrate_mbps));
    }

    let vcodec = match config.video_codec.as_str() {
        "h265" => "h265",
        _ => "h264",
    };
    args.push(format!("--video-codec={vcodec}"));

    if !allow_audio {
        args.push("--no-audio".to_string());
    } else {
        let acodec = match config.audio_codec.as_str() {
            "aac" => "aac",
            _ => "opus",
        };
        let audio_kbps = config.audio_bit_rate.clamp(64, 320);
        args.push(format!("--audio-codec={acodec}"));
        args.push(format!("--audio-bit-rate={audio_kbps}K"));
        args.push("--audio-buffer=80".to_string());
    }

    if config.gaming_input {
        args.push("--keyboard=uhid".to_string());
        args.push("--gamepad=uhid".to_string());
    }
}
