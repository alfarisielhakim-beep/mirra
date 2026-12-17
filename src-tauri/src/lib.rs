mod adb;
mod config;
mod game_input;
mod models;
mod network;
mod scrcpy;
mod tray;

use crate::game_input::GameInputManager;
use crate::models::{
    AndroidAppInfo, AppSession, AppSettings, BinaryStatus, DeviceInfo, DeviceTransport,
    GameInputStatus, KeyBinding, MirrorConfig, TransferResult, VirtualDisplayPreset,
};
use crate::network::{QrPairingManager, QrPairingSession};
use crate::scrcpy::ScrcpySessionManager;
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

pub struct AppState {
    pub settings: Arc<Mutex<AppSettings>>,
    pub sessions: ScrcpySessionManager,
    pub latest_devices: Arc<Mutex<Vec<DeviceInfo>>>,
    pub qr_pairing: QrPairingManager,
    pub game_input: GameInputManager,
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    new_settings: AppSettings,
) -> Result<AppSettings, String> {
    config::save_settings(&app, &new_settings)?;
    *state.settings.lock().unwrap() = new_settings.clone();
    let _ = app.emit("settings-updated", &new_settings);
    Ok(new_settings)
}

#[tauri::command]
fn get_binary_status(app: AppHandle, state: State<'_, AppState>) -> BinaryStatus {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, scrcpy_path, bundled_found) =
        config::resolve_binaries(&app, custom_dir.as_deref());
    let scrcpy_version = scrcpy::get_scrcpy_version(&scrcpy_path);
    BinaryStatus {
        adb_path,
        scrcpy_path,
        bundled_found,
        scrcpy_version,
    }
}

#[tauri::command]
async fn refresh_devices(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<DeviceInfo>, String> {
    let (custom_dir, mock_mode) = {
        let s = state.settings.lock().unwrap();
        (s.custom_scrcpy_dir.clone(), s.mock_mode)
    };
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());

    let devices = tokio::task::spawn_blocking(move || adb::poll_devices(&adb_path, mock_mode))
        .await
        .map_err(|e| e.to_string())??;

    *state.latest_devices.lock().unwrap() = devices.clone();
    let _ = app.emit("devices-updated", &devices);
    Ok(devices)
}

#[tauri::command]
fn get_sessions(state: State<'_, AppState>) -> Vec<AppSession> {
    state.sessions.list_sessions()
}

#[tauri::command]
async fn start_mirroring(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    device_name: String,
    mirror_config: MirrorConfig,
    is_mock: bool,
) -> Result<AppSession, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (_, scrcpy_path, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    state.sessions.start_mirror(
        &app,
        &scrcpy_path,
        &device_serial,
        &device_name,
        &mirror_config,
        is_mock,
    )
}

#[tauri::command]
async fn start_app_window(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    device_name: String,
    app_info: AndroidAppInfo,
    display_preset: VirtualDisplayPreset,
    mirror_config: MirrorConfig,
    single_dex_window: bool,
    clean_dex_display: bool,
    app_compat_mode: bool,
    is_mock: bool,
) -> Result<AppSession, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (_, scrcpy_path, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    state.sessions.start_app_window(
        &app,
        &scrcpy_path,
        &device_serial,
        &device_name,
        &app_info,
        &display_preset,
        &mirror_config,
        single_dex_window,
        clean_dex_display,
        app_compat_mode,
        is_mock,
    )
}

#[tauri::command]
fn stop_session(app: AppHandle, state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    state.sessions.stop_session(&app, &session_id)
}

#[tauri::command]
fn resize_mirror_session(
    app: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    pointer_x: i32,
    pointer_y: i32,
) {
    state
        .sessions
        .resize_mirror_session(&app, &session_id, pointer_x, pointer_y);
}

#[tauri::command]
fn stop_all_sessions(app: AppHandle, state: State<'_, AppState>) {
    state.game_input.stop();
    state.sessions.stop_all(Some(&app));
}

#[tauri::command]
async fn start_game_input(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    bindings: Vec<KeyBinding>,
    is_mock: bool,
) -> Result<GameInputStatus, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, scrcpy_path, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    let target = state.sessions.latest_target_for_device(&device_serial);
    let vd_name = target.as_ref().and_then(|t| t.vd_name.clone());
    let scrcpy_pid = target.as_ref().and_then(|t| t.scrcpy_pid);
    let game_input = state.game_input.clone();

    let status = tokio::task::spawn_blocking(move || {
        game_input.start(
            &adb_path,
            &scrcpy_path,
            &device_serial,
            vd_name.as_deref(),
            scrcpy_pid,
            bindings,
            is_mock,
        )
    })
    .await
    .map_err(|e| e.to_string())??;

    let _ = app.emit("game-input-status", &status);
    Ok(status)
}

#[tauri::command]
fn stop_game_input(app: AppHandle, state: State<'_, AppState>) -> GameInputStatus {
    state.game_input.stop();
    let status = state.game_input.status();
    let _ = app.emit("game-input-status", &status);
    status
}

#[tauri::command]
fn get_game_input_status(state: State<'_, AppState>) -> GameInputStatus {
    state.game_input.status()
}

#[tauri::command]
fn open_keymap_overlay(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
) -> Result<(), String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, state, device_serial);
        return Err("Live keymap overlay is currently supported on Windows.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let target = state
            .sessions
            .latest_target_for_device(&device_serial)
            .ok_or_else(|| {
                "Open a Mirror or DeX window first to use Live Overlay.".to_string()
            })?;
        let live_hwnd = target
            .scrcpy_pid
            .map(scrcpy::find_live_scrcpy_hwnd_by_pid)
            .filter(|&h| h != 0)
            .or(target.scrcpy_hwnd)
            .ok_or_else(|| {
                "Mirror window is still starting. Wait a moment and try again.".to_string()
            })?;
        let (x, y, w, h) = scrcpy::get_hwnd_client_screen_rect(live_hwnd)
            .ok_or_else(|| "Could not locate Mirror window bounds.".to_string())?;

        if let Some(existing) = app.get_webview_window("keymap-overlay") {
            let _ = existing.close();
        }

        let win = tauri::WebviewWindowBuilder::new(
            &app,
            "keymap-overlay",
            tauri::WebviewUrl::App("index.html?keymapOverlay=1".into()),
        )
        .title("Mirra Keymap Overlay")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(false)
        .always_on_top(true)
        .build()
        .map_err(|e| format!("Failed to open keymap overlay: {e}"))?;

        let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        let _ = win.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
        let _ = win.set_focus();
        Ok(())
    }
}

#[tauri::command]
async fn transfer_file_or_apk(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    local_path: String,
    is_mock: bool,
) -> Result<TransferResult, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    tokio::task::spawn_blocking(move || {
        adb::push_file_or_install_apk(&adb_path, &device_serial, &local_path, is_mock)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_device_apps(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    is_mock: bool,
) -> Result<Vec<AndroidAppInfo>, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (_, scrcpy_path, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    tokio::task::spawn_blocking(move || scrcpy::list_device_apps(&scrcpy_path, &device_serial, is_mock))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_app_icon(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    package_name: String,
    is_mock: bool,
) -> Result<Option<String>, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    let app_handle = app.clone();
    tokio::task::spawn_blocking(move || {
        scrcpy::extract_app_icon_data_url(&app_handle, &adb_path, &device_serial, &package_name, is_mock)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_files() -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(|| {
        let files = rfd::FileDialog::new()
            .set_title("Select files or APKs to send to Android")
            .pick_files();
        files
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn switch_device_to_wifi(
    app: AppHandle,
    state: State<'_, AppState>,
    device_serial: String,
    is_mock: bool,
) -> Result<String, String> {
    if is_mock {
        return Ok("192.168.1.42:5555".to_string());
    }
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    tokio::task::spawn_blocking(move || adb::switch_to_wifi(&adb_path, &device_serial))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pair_wireless_device(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
    code: String,
) -> Result<String, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    tokio::task::spawn_blocking(move || adb::pair_device(&adb_path, &address, &code))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn connect_wireless_device(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
) -> Result<String, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    tokio::task::spawn_blocking(move || adb::connect_device(&adb_path, &address))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn disconnect_wireless_device(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
) -> Result<String, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    tokio::task::spawn_blocking(move || adb::disconnect_device(&adb_path, &address))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn start_qr_pairing(app: AppHandle, state: State<'_, AppState>) -> Result<QrPairingSession, String> {
    let custom_dir = state.settings.lock().unwrap().custom_scrcpy_dir.clone();
    let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
    state.qr_pairing.start_session(app, adb_path)
}

#[tauri::command]
fn cancel_qr_pairing(state: State<'_, AppState>) {
    state.qr_pairing.cancel();
}

fn spawn_device_poller(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut handoff_attempted: HashSet<String> = HashSet::new();
        loop {
            let (custom_dir, mock_mode, auto_handoff) = {
                let state = app.state::<AppState>();
                let s = state.settings.lock().unwrap();
                (
                    s.custom_scrcpy_dir.clone(),
                    s.mock_mode,
                    s.auto_handoff_wifi,
                )
            };

            let (adb_path, _, _) = config::resolve_binaries(&app, custom_dir.as_deref());
            let adb_clone = adb_path.clone();

            if let Ok(Ok(devices)) =
                tokio::task::spawn_blocking(move || adb::poll_devices(&adb_clone, mock_mode)).await
            {
                if auto_handoff {
                    for dev in &devices {
                        if dev.transport == DeviceTransport::Usb
                            && dev.state == "device"
                            && dev.ip_address.is_some()
                            && !handoff_attempted.contains(&dev.serial)
                        {
                            handoff_attempted.insert(dev.serial.clone());
                            let adb_h = adb_path.clone();
                            let serial_h = dev.serial.clone();
                            let app_h = app.clone();
                            tokio::task::spawn_blocking(move || {
                                if let Ok(target) = adb::switch_to_wifi(&adb_h, &serial_h) {
                                    let _ = app_h.emit("auto-handoff-complete", target);
                                }
                            });
                        }
                    }
                }

                let state = app.state::<AppState>();
                *state.latest_devices.lock().unwrap() = devices.clone();
                let _ = app.emit("devices-updated", &devices);
            }

            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let initial_settings = config::load_settings(app.handle());
            app.manage(AppState {
                settings: Arc::new(Mutex::new(initial_settings)),
                sessions: ScrcpySessionManager::default(),
                latest_devices: Arc::new(Mutex::new(Vec::new())),
                qr_pairing: QrPairingManager::default(),
                game_input: GameInputManager::default(),
            });
            tray::setup_tray(app.handle())?;
            spawn_device_poller(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let minimize = {
                    let state = window.app_handle().state::<AppState>();
                    let s = state.settings.lock().unwrap();
                    s.minimize_to_tray
                };
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            get_binary_status,
            refresh_devices,
            get_sessions,
            start_mirroring,
            start_app_window,
            stop_session,
            resize_mirror_session,
            stop_all_sessions,
            transfer_file_or_apk,
            pick_files,
            list_device_apps,
            get_app_icon,
            switch_device_to_wifi,
            pair_wireless_device,
            connect_wireless_device,
            disconnect_wireless_device,
            start_qr_pairing,
            cancel_qr_pairing,
            start_game_input,
            stop_game_input,
            get_game_input_status,
            open_keymap_overlay,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Mirra");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<AppState>();
            state.game_input.stop();
            state.sessions.stop_all(None);
        }
    });
}
