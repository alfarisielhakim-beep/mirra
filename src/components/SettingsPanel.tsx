import { useState } from "react";
import {
  FlaskConical,
  FolderOpen,
  Moon,
  ShieldCheck,
  Sun,
  Terminal,
  Wifi,
} from "lucide-react";
import type { AppSettings, BinaryStatus } from "../types/mirra";

interface SettingsPanelProps {
  settings: AppSettings;
  binaryStatus: BinaryStatus | null;
  onUpdateSettings: (next: AppSettings) => void;
}

export function SettingsPanel({
  settings,
  binaryStatus,
  onUpdateSettings,
}: SettingsPanelProps) {
  const [customPath, setCustomPath] = useState(
    settings.customScrcpyDir ?? ""
  );

  const toggle = (
    key: "mockMode" | "autoHandoffWifi" | "minimizeToTray" | "appCompatMode"
  ) => {
    onUpdateSettings({
      ...settings,
      [key]: !settings[key],
    });
  };

  return (
    <div className="space-y-5 max-w-2xl">
      {/* Appearance */}
      <section className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Appearance
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => onUpdateSettings({ ...settings, theme: "dark" })}
            className={`p-3 rounded-xl border flex items-center gap-3 text-left cursor-pointer transition-all ${
              settings.theme === "dark"
                ? "bg-indigo-500/10 border-indigo-500/50 text-zinc-900 dark:text-zinc-100"
                : "border-zinc-200 dark:border-zinc-800 text-zinc-500"
            }`}
          >
            <Moon className="w-4 h-4 text-indigo-400" />
            <div>
              <div className="text-xs font-semibold">Obsidian Dark</div>
              <div className="text-[11px] opacity-75">Default control center</div>
            </div>
          </button>
          <button
            onClick={() => onUpdateSettings({ ...settings, theme: "light" })}
            className={`p-3 rounded-xl border flex items-center gap-3 text-left cursor-pointer transition-all ${
              settings.theme === "light"
                ? "bg-indigo-500/10 border-indigo-500/50 text-zinc-900 dark:text-zinc-100"
                : "border-zinc-200 dark:border-zinc-800 text-zinc-500"
            }`}
          >
            <Sun className="w-4 h-4 text-amber-500" />
            <div>
              <div className="text-xs font-semibold">Clean Light</div>
              <div className="text-[11px] opacity-75">Daylight workspace</div>
            </div>
          </button>
        </div>
      </section>

      {/* Behavior & Demo */}
      <section className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800">
        <SettingRow
          icon={<FlaskConical className="w-4 h-4 text-amber-500" aria-hidden="true" />}
          title="Demo / Mock Mode"
          description="Simulate connected Android devices & DeX apps without plugging in a phone."
          checked={settings.mockMode}
          onToggle={() => toggle("mockMode")}
        />
        <SettingRow
          icon={<Wifi className="w-4 h-4 text-sky-500" />}
          title="Auto-Handoff on USB Connect"
          description="Automatically switch newly plugged USB devices to wireless ADB over Wi-Fi."
          checked={settings.autoHandoffWifi}
          onToggle={() => toggle("autoHandoffWifi")}
        />
        <SettingRow
          icon={<Terminal className="w-4 h-4 text-indigo-500" />}
          title="Minimize to System Tray"
          description="Keep Mirra running quietly in the background when closing the window."
          checked={settings.minimizeToTray}
          onToggle={() => toggle("minimizeToTray")}
        />
        <SettingRow
          icon={<ShieldCheck className="w-4 h-4 text-amber-500" />}
          title="App Compatibility Mode (Main Display)"
          description="Launch DeX apps on the phone's main display instead of a virtual display to prevent video decoder errors in apps like YouTube."
          checked={settings.appCompatMode}
          onToggle={() => toggle("appCompatMode")}
        />
      </section>

      {/* Binary Engine */}
      <section className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            scrcpy &amp; ADB Engine
          </h3>
          {binaryStatus && (
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                binaryStatus.bundledFound
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
              }`}
            >
              {binaryStatus.scrcpyVersion ?? "Fallback PATH"}
            </span>
          )}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={customPath}
            onChange={(e) => setCustomPath(e.target.value)}
            placeholder="Optional: custom folder containing scrcpy.exe & adb.exe"
            className="flex-1 px-3 py-2 rounded-xl text-xs bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
          />
          <button
            onClick={() =>
              onUpdateSettings({
                ...settings,
                customScrcpyDir: customPath.trim() || null,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
        {binaryStatus && (
          <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
            Active: {binaryStatus.scrcpyPath}
          </p>
        )}
      </section>

      {/* Known Android OS Limitations */}
      <section className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800">
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
          <strong className="text-zinc-700 dark:text-zinc-300">Note:</strong>{" "}
          Protected screens (such as WhatsApp view-once photos or banking apps
          using Android <code className="font-mono">FLAG_SECURE</code>) appear
          black by OS design and cannot be captured without root.
        </p>
      </section>
    </div>
  );
}

function SettingRow({
  icon,
  title,
  description,
  checked,
  onToggle,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5">{icon}</div>
        <div>
          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            {title}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {description}
          </div>
        </div>
      </div>
      <button
        onClick={onToggle}
        className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
          checked
            ? "bg-indigo-600 justify-end"
            : "bg-zinc-300 dark:bg-zinc-700 justify-start"
        }`}
      >
        <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
      </button>
    </div>
  );
}
