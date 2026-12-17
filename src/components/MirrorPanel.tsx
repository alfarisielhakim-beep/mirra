import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertCircle,
  AppWindow,
  CheckCircle2,
  FileUp,
  FolderOpen,
  Gamepad2,
  Layers,
  MonitorOff,
  Play,
  Sliders,
  Sun,
  UploadCloud,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";
import { api } from "../lib/tauri";
import { KeymapEditor } from "./KeymapEditor";
import type {
  DeviceInfo,
  GameInputStatus,
  KeyBinding,
  KeymapConfig,
  MirrorConfig,
  QualityPreset,
  TransferResult,
} from "../types/mirra";

interface MirrorPanelProps {
  device: DeviceInfo | null;
  config: MirrorConfig;
  onChangeConfig: (next: MirrorConfig) => void;
  onStartMirror: () => void;
  isStarting: boolean;
  onTransferFile: (path: string) => Promise<TransferResult>;
  onSwitchToWifi: () => void;
  isSwitchingWifi: boolean;
  gameInputStatus: GameInputStatus | null;
  onStartMapper: (bindings: KeyBinding[]) => Promise<void>;
  onStopMapper: () => Promise<void>;
}

const PRESETS: Record<
  Exclude<QualityPreset, "custom">,
  { label: string; desc: string; maxSize: number; maxFps: number; bitrateMbps: number }
> = {
  performance: {
    label: "Performance",
    desc: "720p · 60fps · 4 Mbps",
    maxSize: 720,
    maxFps: 60,
    bitrateMbps: 4,
  },
  balanced: {
    label: "Balanced",
    desc: "1080p · 60fps · 8 Mbps",
    maxSize: 1080,
    maxFps: 60,
    bitrateMbps: 8,
  },
  ultra: {
    label: "Ultra",
    desc: "1440p · 60fps · 16 Mbps",
    maxSize: 1440,
    maxFps: 60,
    bitrateMbps: 16,
  },
};

export function MirrorPanel({
  device,
  config,
  onChangeConfig,
  onStartMirror,
  isStarting,
  onTransferFile,
  onSwitchToWifi,
  isSwitchingWifi,
  gameInputStatus,
  onStartMapper,
  onStopMapper,
}: MirrorPanelProps) {
  const [isDragHover, setIsDragHover] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);
  const [lastTransfer, setLastTransfer] = useState<TransferResult | null>(null);

  const deviceRef = useRef(device);
  const transferRef = useRef(onTransferFile);
  deviceRef.current = device;
  transferRef.current = onTransferFile;

  const processPaths = async (paths: string[]) => {
    if (!paths.length || !deviceRef.current) return;
    setTransferBusy(true);
    try {
      let lastRes: TransferResult | null = null;
      for (const p of paths) {
        lastRes = await transferRef.current(p);
      }
      if (lastRes) {
        setLastTransfer(
          paths.length > 1 && lastRes.success
            ? {
                ...lastRes,
                message: `Transferred ${paths.length} items (last: ${lastRes.filename})`,
              }
            : lastRes
        );
      }
    } catch (err) {
      setLastTransfer({
        success: false,
        kind: "file",
        filename: "",
        message: String(err),
      });
    } finally {
      setTransferBusy(false);
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setIsDragHover(true);
        } else if (event.payload.type === "leave") {
          setIsDragHover(false);
        } else if (event.payload.type === "drop") {
          setIsDragHover(false);
          await processPaths(event.payload.paths ?? []);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleBrowseFiles = async () => {
    if (!device || !isReady) return;
    const picked = await api.pickFiles();
    if (picked.length > 0) {
      await processPaths(picked);
    }
  };

  if (!device) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6">
        <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center mb-4">
          <Sliders className="w-5 h-5 text-zinc-400" />
        </div>
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Select or connect an Android device
        </h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mt-1.5 leading-relaxed">
          Connect via USB cable with USB Debugging enabled, pair wirelessly, or
          turn on <strong>Demo Mode</strong> in Settings to preview Mirra.
        </p>
      </div>
    );
  }

  const isReady = device.state === "device";
  const canSwitchWifi =
    (device.transport === "usb" || device.transport === "mock") && isReady;

  const selectPreset = (preset: QualityPreset) => {
    if (preset === "custom") {
      onChangeConfig({ ...config, preset: "custom" });
      return;
    }
    const p = PRESETS[preset];
    onChangeConfig({
      ...config,
      preset,
      maxSize: p.maxSize,
      maxFps: p.maxFps,
      bitrateMbps: p.bitrateMbps,
    });
  };

  return (
    <div className="space-y-5">
      {/* Device Hero Card */}
      <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {device.model}
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                isReady
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
              }`}
            >
              {isReady ? "Ready" : device.state}
            </span>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 font-mono">
            {device.serial}
            {device.ipAddress ? ` · ${device.ipAddress}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {canSwitchWifi && (
            <button
              onClick={onSwitchToWifi}
              disabled={isSwitchingWifi}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Wifi className="w-3.5 h-3.5 text-sky-500" />
              {isSwitchingWifi ? "Switching..." : "Switch to Wi-Fi"}
            </button>
          )}
          <button
            onClick={onStartMirror}
            disabled={!isReady || isStarting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm shadow-indigo-500/25 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isStarting ? "Launching..." : "Start Mirroring"}
          </button>
        </div>
      </div>

      {/* Quality Presets */}
      <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Stream Quality
            </h3>
          </div>
          <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            {config.maxSize === 0 ? "Native" : `${config.maxSize}p`} ·{" "}
            {config.maxFps}fps · {config.bitrateMbps} Mbps
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {(["performance", "balanced", "ultra"] as const).map((key) => {
            const p = PRESETS[key];
            const active = config.preset === key;
            return (
              <button
                key={key}
                onClick={() => selectPreset(key)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? "bg-indigo-500/10 border-indigo-500/50 text-zinc-900 dark:text-zinc-100"
                    : "bg-zinc-50/60 dark:bg-zinc-950/50 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
                }`}
              >
                <div className="text-xs font-semibold">{p.label}</div>
                <div className="text-[11px] opacity-75 mt-0.5">{p.desc}</div>
              </button>
            );
          })}
          <button
            onClick={() => selectPreset("custom")}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
              config.preset === "custom"
                ? "bg-indigo-500/10 border-indigo-500/50 text-zinc-900 dark:text-zinc-100"
                : "bg-zinc-50/60 dark:bg-zinc-950/50 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
            }`}
          >
            <div className="text-xs font-semibold">Custom</div>
            <div className="text-[11px] opacity-75 mt-0.5">Manual tuning</div>
          </button>
        </div>

        {config.preset === "custom" && (
          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Max Resolution
              </label>
              <select
                value={config.maxSize}
                onChange={(e) =>
                  onChangeConfig({ ...config, maxSize: Number(e.target.value) })
                }
                className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
              >
                <option value={0}>Native</option>
                <option value={720}>720p</option>
                <option value={1080}>1080p</option>
                <option value={1440}>1440p</option>
                <option value={2160}>4K (2160p)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Max FPS ({config.maxFps})
              </label>
              <input
                type="range"
                min={30}
                max={120}
                step={15}
                value={config.maxFps}
                onChange={(e) =>
                  onChangeConfig({ ...config, maxFps: Number(e.target.value) })
                }
                className="w-full accent-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Bitrate ({config.bitrateMbps} Mbps)
              </label>
              <input
                type="range"
                min={2}
                max={32}
                step={2}
                value={config.bitrateMbps}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    bitrateMbps: Number(e.target.value),
                  })
                }
                className="w-full accent-indigo-500"
              />
            </div>
          </div>
        )}
        {/* Codec & Audio Bitrate Selectors */}
        <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Video Codec
            </span>
            <div className="inline-flex rounded-lg p-0.5 bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              {(["h264", "h265"] as const).map((codec) => (
                <button
                  key={codec}
                  type="button"
                  onClick={() => onChangeConfig({ ...config, videoCodec: codec })}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium uppercase transition-colors cursor-pointer ${
                    config.videoCodec === codec
                      ? "bg-indigo-600 text-white"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                  }`}
                >
                  {codec}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Audio Codec
            </span>
            <div className="inline-flex rounded-lg p-0.5 bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              {(
                [
                  { id: "opus", label: "Opus" },
                  { id: "aac", label: "AAC" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeConfig({ ...config, audioCodec: item.id })}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    config.audioCodec === item.id
                      ? "bg-indigo-600 text-white"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              Audio {config.audioBitRate ?? 192}k
            </label>
            <input
              type="range"
              min={64}
              max={320}
              step={32}
              disabled={!config.audioEnabled}
              value={config.audioBitRate ?? 192}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  audioBitRate: Number(e.target.value),
                })
              }
              className="w-28 accent-indigo-500 disabled:opacity-40"
            />
          </div>
        </div>
      </div>

      {/* QoL Toggles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <ToggleCard
          icon={<AppWindow className="w-4 h-4" />}
          label="Borderless"
          hint="Hide title bar"
          active={config.borderless}
          onClick={() =>
            onChangeConfig({ ...config, borderless: !config.borderless })
          }
        />
        <ToggleCard
          icon={<Gamepad2 className="w-4 h-4" />}
          label="Gaming Input"
          hint="UHID keyboard & pad"
          active={config.gamingInput}
          onClick={() =>
            onChangeConfig({ ...config, gamingInput: !config.gamingInput })
          }
        />
        <ToggleCard
          icon={<MonitorOff className="w-4 h-4" />}
          label="Turn Screen Off"
          hint="Save phone battery"
          active={config.turnScreenOff}
          onClick={() =>
            onChangeConfig({ ...config, turnScreenOff: !config.turnScreenOff })
          }
        />
        <ToggleCard
          icon={
            config.audioEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )
          }
          label="Audio Forwarding"
          hint="Stream to PC speakers"
          active={config.audioEnabled}
          onClick={() =>
            onChangeConfig({ ...config, audioEnabled: !config.audioEnabled })
          }
        />
        <ToggleCard
          icon={<Sun className="w-4 h-4" />}
          label="Stay Awake"
          hint="Prevent sleep"
          active={config.stayAwake}
          onClick={() =>
            onChangeConfig({ ...config, stayAwake: !config.stayAwake })
          }
        />
        <ToggleCard
          icon={<Layers className="w-4 h-4" />}
          label="Always on Top"
          hint="Pin window above apps"
          active={config.alwaysOnTop}
          onClick={() =>
            onChangeConfig({ ...config, alwaysOnTop: !config.alwaysOnTop })
          }
        />
      </div>

      {/* Game Key Mapper */}
      <KeymapEditor
        device={device}
        keymap={config.keymap}
        status={gameInputStatus}
        onChangeKeymap={(keymap: KeymapConfig) =>
          onChangeConfig({ ...config, keymap })
        }
        onStartMapper={onStartMapper}
        onStopMapper={onStopMapper}
      />

      {/* File & APK Dropzone */}
      <div
        className={`p-5 rounded-2xl border-2 border-dashed transition-all ${
          isDragHover
            ? "border-indigo-500 bg-indigo-500/10"
            : "border-zinc-300 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30"
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-200/70 dark:bg-zinc-800 flex items-center justify-center shrink-0">
              {transferBusy ? (
                <FileUp className="w-5 h-5 text-indigo-500 animate-bounce" />
              ) : (
                <UploadCloud className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
              )}
            </div>
            <div>
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {transferBusy
                  ? "Transferring to device..."
                  : "Drop files or APKs anywhere here"}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                Files push to <code className="font-mono">/sdcard/Download</code>{" "}
                and <code className="font-mono">.apk</code> packages install automatically.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleBrowseFiles}
            disabled={!isReady || transferBusy}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 transition-colors disabled:opacity-50"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Choose File / APK
          </button>
        </div>

        {lastTransfer && (
          <div
            className={`mt-3 px-3 py-2 rounded-lg text-xs flex items-center gap-2 ${
              lastTransfer.success
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20"
            }`}
          >
            {lastTransfer.success ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{lastTransfer.message}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ToggleCard({
  icon,
  label,
  hint,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
        active
          ? "bg-indigo-500/10 border-indigo-500/40 text-zinc-900 dark:text-zinc-100"
          : "bg-white dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
      }`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className={active ? "text-indigo-500" : "text-zinc-400"}>
          {icon}
        </span>
        <span
          className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
            active ? "bg-indigo-500 justify-end" : "bg-zinc-300 dark:bg-zinc-700 justify-start"
          }`}
        >
          <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
        </span>
      </div>
      <div className="text-xs font-medium">{label}</div>
      <div className="text-[11px] opacity-70 mt-0.5">{hint}</div>
    </button>
  );
}
