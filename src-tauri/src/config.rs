use crate::models::AppSettings;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub fn settings_file_path(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    let _ = fs::create_dir_all(&dir);
    dir.join("settings.json")
}

pub fn load_settings(app: &AppHandle) -> AppSettings {
    let path = settings_file_path(app);
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&raw) {
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let path = settings_file_path(app);
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

pub fn resolve_binary_dir(app: &AppHandle, custom_dir: Option<&str>) -> Option<PathBuf> {
    if let Some(dir) = custom_dir {
        let p = Path::new(dir);
        if p.join(exe_name("scrcpy")).exists() && p.join(exe_name("adb")).exists() {
            return Some(p.to_path_buf());
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("scrcpy");
        if candidate.join(exe_name("scrcpy")).exists() {
            return Some(candidate);
        }
    }

    // Dev fallback relative to project root
    let dev_candidates = [
        PathBuf::from("resources/scrcpy"),
        PathBuf::from("src-tauri/resources/scrcpy"),
    ];
    for c in dev_candidates {
        if c.join(exe_name("scrcpy")).exists() {
            return Some(c);
        }
    }

    None
}

pub fn resolve_binaries(app: &AppHandle, custom_dir: Option<&str>) -> (String, String, bool) {
    if let Some(dir) = resolve_binary_dir(app, custom_dir) {
        let adb = dir.join(exe_name("adb")).to_string_lossy().to_string();
        let scrcpy = dir.join(exe_name("scrcpy")).to_string_lossy().to_string();
        (adb, scrcpy, true)
    } else {
        (exe_name("adb"), exe_name("scrcpy"), false)
    }
}
