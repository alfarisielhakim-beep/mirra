use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum DeviceTransport {
    Usb,
    Wifi,
    Mock,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub serial: String,
    pub state: String,
    pub transport: DeviceTransport,
    pub model: String,
    pub manufacturer: String,
    pub android_version: String,
    pub battery_level: Option<u8>,
    pub is_charging: bool,
    pub ip_address: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum QualityPreset {
    Performance,
    Balanced,
    Ultra,
    Custom,
}

fn default_true() -> bool {
    true
}

fn default_video_codec() -> String {
    "h264".to_string()
}

fn default_audio_codec() -> String {
    "aac".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorConfig {
    pub preset: QualityPreset,
    pub max_size: u32,
    pub max_fps: u32,
    pub bitrate_mbps: u32,
    pub turn_screen_off: bool,
    pub audio_enabled: bool,
    pub stay_awake: bool,
    pub always_on_top: bool,
    #[serde(default = "default_true")]
    pub borderless: bool,
    #[serde(default)]
    pub gaming_input: bool,
    #[serde(default = "default_video_codec")]
    pub video_codec: String,
    #[serde(default = "default_audio_codec")]
    pub audio_codec: String,
}

impl Default for MirrorConfig {
    fn default() -> Self {
        Self {
            preset: QualityPreset::Balanced,
            max_size: 1080,
            max_fps: 60,
            bitrate_mbps: 8,
            turn_screen_off: false,
            audio_enabled: true,
            stay_awake: true,
            always_on_top: false,
            borderless: true,
            gaming_input: false,
            video_codec: default_video_codec(),
            audio_codec: default_audio_codec(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum VirtualDisplayPreset {
    Phone,
    Tablet,
    Desktop,
}

impl Default for VirtualDisplayPreset {
    fn default() -> Self {
        Self::Desktop
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSession {
    pub id: String,
    pub device_serial: String,
    pub device_name: String,
    pub session_type: String,
    pub label: String,
    pub package_name: Option<String>,
    pub started_at: u64,
    pub is_mock: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub mock_mode: bool,
    pub auto_handoff_wifi: bool,
    pub custom_scrcpy_dir: Option<String>,
    pub mirror_defaults: MirrorConfig,
    pub virtual_display_preset: VirtualDisplayPreset,
    pub pinned_apps: Vec<String>,
    pub minimize_to_tray: bool,
    #[serde(default = "default_true")]
    pub single_dex_window: bool,
    #[serde(default = "default_true")]
    pub clean_dex_display: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            mock_mode: false,
            auto_handoff_wifi: false,
            custom_scrcpy_dir: None,
            mirror_defaults: MirrorConfig::default(),
            virtual_display_preset: VirtualDisplayPreset::Desktop,
            pinned_apps: Vec::new(),
            minimize_to_tray: true,
            single_dex_window: true,
            clean_dex_display: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferResult {
    pub success: bool,
    pub kind: String,
    pub filename: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidAppInfo {
    pub name: String,
    pub package_name: String,
    pub icon_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryStatus {
    pub adb_path: String,
    pub scrcpy_path: String,
    pub bundled_found: bool,
    pub scrcpy_version: Option<String>,
}
