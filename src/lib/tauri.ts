import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AndroidAppInfo,
  AppSession,
  AppSettings,
  BinaryStatus,
  DeviceInfo,
  GameInputStatus,
  KeyBinding,
  MirrorConfig,
  QrPairingSession,
  QrPairingStatus,
  TransferResult,
  VirtualDisplayPreset,
} from "../types/mirra";

export const api = {
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (newSettings: AppSettings) =>
    invoke<AppSettings>("update_settings", { newSettings }),
  getBinaryStatus: () => invoke<BinaryStatus>("get_binary_status"),
  refreshDevices: () => invoke<DeviceInfo[]>("refresh_devices"),
  getSessions: () => invoke<AppSession[]>("get_sessions"),
  startMirroring: (params: {
    deviceSerial: string;
    deviceName: string;
    mirrorConfig: MirrorConfig;
    isMock: boolean;
  }) => invoke<AppSession>("start_mirroring", params),
  startAppWindow: (params: {
    deviceSerial: string;
    deviceName: string;
    appInfo: AndroidAppInfo;
    displayPreset: VirtualDisplayPreset;
    mirrorConfig: MirrorConfig;
    singleDexWindow: boolean;
    cleanDexDisplay: boolean;
    appCompatMode: boolean;
    isMock: boolean;
  }) => invoke<AppSession>("start_app_window", params),
  stopSession: (sessionId: string) =>
    invoke<void>("stop_session", { sessionId }),
  resizeMirrorSession: (sessionId: string, pointerX: number, pointerY: number) =>
    invoke<void>("resize_mirror_session", { sessionId, pointerX, pointerY }),
  stopAllSessions: () => invoke<void>("stop_all_sessions"),
  transferFileOrApk: (params: {
    deviceSerial: string;
    localPath: string;
    isMock: boolean;
  }) => invoke<TransferResult>("transfer_file_or_apk", params),
  pickFiles: () => invoke<string[]>("pick_files"),
  listDeviceApps: (params: { deviceSerial: string; isMock: boolean }) =>
    invoke<AndroidAppInfo[]>("list_device_apps", params),
  getAppIcon: (params: {
    deviceSerial: string;
    packageName: string;
    isMock: boolean;
  }) => invoke<string | null>("get_app_icon", params),
  switchDeviceToWifi: (params: { deviceSerial: string; isMock: boolean }) =>
    invoke<string>("switch_device_to_wifi", params),
  pairWirelessDevice: (params: { address: string; code: string }) =>
    invoke<string>("pair_wireless_device", params),
  connectWirelessDevice: (params: { address: string }) =>
    invoke<string>("connect_wireless_device", params),
  disconnectWirelessDevice: (params: { address: string }) =>
    invoke<string>("disconnect_wireless_device", params),
  startQrPairing: () => invoke<QrPairingSession>("start_qr_pairing"),
  cancelQrPairing: () => invoke<void>("cancel_qr_pairing"),
  startGameInput: (params: {
    deviceSerial: string;
    bindings: KeyBinding[];
    isMock: boolean;
  }) => invoke<GameInputStatus>("start_game_input", params),
  stopGameInput: () => invoke<GameInputStatus>("stop_game_input"),
  getGameInputStatus: () => invoke<GameInputStatus>("get_game_input_status"),
  openKeymapOverlay: (deviceSerial: string) =>
    invoke<void>("open_keymap_overlay", { deviceSerial }),
};

export const events = {
  onDevicesUpdated: (cb: (devices: DeviceInfo[]) => void): Promise<UnlistenFn> =>
    listen<DeviceInfo[]>("devices-updated", (e) => cb(e.payload)),
  onSessionsUpdated: (cb: (sessions: AppSession[]) => void): Promise<UnlistenFn> =>
    listen<AppSession[]>("sessions-updated", (e) => cb(e.payload)),
  onSettingsUpdated: (cb: (settings: AppSettings) => void): Promise<UnlistenFn> =>
    listen<AppSettings>("settings-updated", (e) => cb(e.payload)),
  onAutoHandoff: (cb: (target: string) => void): Promise<UnlistenFn> =>
    listen<string>("auto-handoff-complete", (e) => cb(e.payload)),
  onQrPairingStatus: (
    cb: (status: QrPairingStatus) => void
  ): Promise<UnlistenFn> =>
    listen<QrPairingStatus>("qr-pairing-status", (e) => cb(e.payload)),
  onSessionError: (cb: (message: string) => void): Promise<UnlistenFn> =>
    listen<string>("session-error", (e) => cb(e.payload)),
  onGameInputStatus: (
    cb: (status: GameInputStatus) => void
  ): Promise<UnlistenFn> =>
    listen<GameInputStatus>("game-input-status", (e) => cb(e.payload)),
};
