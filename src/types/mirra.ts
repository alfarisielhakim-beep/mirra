export type DeviceTransport = "usb" | "wifi" | "mock";

export interface DeviceInfo {
  serial: string;
  state: string;
  transport: DeviceTransport;
  model: string;
  manufacturer: string;
  androidVersion: string;
  batteryLevel: number | null;
  isCharging: boolean;
  ipAddress: string | null;
}

export type QualityPreset = "performance" | "balanced" | "ultra" | "custom";

export type KeyBindingKind = "tap" | "hold" | "stick";
export type StickDirection = "up" | "down" | "left" | "right";

export interface KeyBinding {
  id: string;
  key: string;
  label: string;
  kind: KeyBindingKind;
  x: number;
  y: number;
  group?: string;
  direction?: StickDirection;
  radius: number;
}

export interface KeymapConfig {
  enabled: boolean;
  presetId: string;
  bindings: KeyBinding[];
}

export interface GameInputStatus {
  active: boolean;
  deviceSerial: string | null;
  displayId: number;
  width: number;
  height: number;
  bindingCount: number;
  error: string | null;
}

export interface MirrorConfig {
  preset: QualityPreset;
  maxSize: number;
  maxFps: number;
  bitrateMbps: number;
  turnScreenOff: boolean;
  audioEnabled: boolean;
  stayAwake: boolean;
  alwaysOnTop: boolean;
  borderless: boolean;
  gamingInput: boolean;
  videoCodec: "h264" | "h265";
  audioCodec: "aac" | "opus";
  audioBitRate: number;
  keymap: KeymapConfig;
}

export type VirtualDisplayPreset = "phone" | "tablet" | "desktop";

export interface AppSession {
  id: string;
  deviceSerial: string;
  deviceName: string;
  sessionType: "mirror" | "app";
  label: string;
  packageName: string | null;
  startedAt: number;
  isMock: boolean;
}

export interface AppSettings {
  theme: "dark" | "light";
  mockMode: boolean;
  autoHandoffWifi: boolean;
  customScrcpyDir: string | null;
  mirrorDefaults: MirrorConfig;
  virtualDisplayPreset: VirtualDisplayPreset;
  pinnedApps: string[];
  minimizeToTray: boolean;
  singleDexWindow: boolean;
  cleanDexDisplay: boolean;
  appCompatMode: boolean;
}

export interface TransferResult {
  success: boolean;
  kind: "file" | "apk";
  filename: string;
  message: string;
}

export interface AndroidAppInfo {
  name: string;
  packageName: string;
  iconUrl?: string | null;
}

export interface BinaryStatus {
  adbPath: string;
  scrcpyPath: string;
  bundledFound: boolean;
  scrcpyVersion: string | null;
}

export interface QrPairingSession {
  serviceName: string;
  password: string;
  qrPayload: string;
}

export interface QrPairingStatus {
  state: "idle" | "listening" | "pairing" | "connected" | "error" | "timeout";
  message: string;
}

export type ActiveTab = "mirror" | "apps" | "wireless" | "settings";
