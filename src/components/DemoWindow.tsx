import { useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  ArrowLeft,
  BatteryCharging,
  Circle,
  Folder,
  Globe,
  MessageCircle,
  Music,
  Play,
  Search,
  Send,
  Square,
  Wifi,
  X,
} from "lucide-react";

interface DemoWindowProps {
  mode: "mirror" | "app";
  deviceName: string;
  appName?: string;
  packageName?: string;
  screenOff?: boolean;
}

const HOME_APPS = [
  { name: "WhatsApp", pkg: "com.whatsapp", bg: "bg-emerald-600", icon: <MessageCircle className="w-6 h-6" /> },
  { name: "Spotify", pkg: "com.spotify.music", bg: "bg-green-600", icon: <Music className="w-6 h-6" /> },
  { name: "YouTube", pkg: "com.google.android.youtube", bg: "bg-rose-600", icon: <Play className="w-6 h-6 fill-current" /> },
  { name: "Chrome", pkg: "com.android.chrome", bg: "bg-sky-600", icon: <Globe className="w-6 h-6" /> },
  { name: "Telegram", pkg: "org.telegram.messenger", bg: "bg-blue-500", icon: <Send className="w-6 h-6" /> },
  { name: "Files", pkg: "com.google.android.apps.nbu.files", bg: "bg-amber-600", icon: <Folder className="w-6 h-6" /> },
];

export function DemoWindow({
  mode,
  deviceName,
  appName,
  packageName,
  screenOff,
}: DemoWindowProps) {
  const [activeApp, setActiveApp] = useState<string | null>(
    mode === "app" ? appName ?? "App" : null
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0d12] text-zinc-100 select-none overflow-hidden">
      {/* Android Status Bar (also acts as drag region when borderless) */}
      <div
        data-tauri-drag-region
        className="h-7 px-4 flex items-center justify-between text-[11px] font-medium text-zinc-300 bg-black/40 shrink-0 cursor-grab active:cursor-grabbing"
      >
        <span>14:38</span>
        <div className="flex items-center gap-2">
          <span className="px-1.5 py-0.5 rounded text-[9px] bg-amber-500/15 text-amber-400 border border-amber-500/25">
            Demo
          </span>
          <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="flex items-center gap-0.5">
            <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            86%
          </span>
          <button
            type="button"
            onClick={() => void getCurrentWebviewWindow().close()}
            aria-label="Close window"
            className="w-4 h-4 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Screen Content */}
      {activeApp ? (
        <div className="flex-1 flex flex-col bg-zinc-950 p-5">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
            <div>
              <h1 className="text-base font-semibold text-zinc-100">
                {activeApp}
              </h1>
              <p className="text-[11px] font-mono text-zinc-500">
                {packageName ?? `Simulated window on ${deviceName}`}
              </p>
            </div>
            {mode === "mirror" && (
              <button
                type="button"
                onClick={() => setActiveApp(null)}
                className="px-2.5 py-1 rounded-lg text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
              >
                Home
              </button>
            )}
          </div>

          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-zinc-400">
            <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-bold text-lg">
              {activeApp.slice(0, 2).toUpperCase()}
            </div>
            <p className="text-sm font-medium text-zinc-200 mt-2">
              {activeApp} (Demo Preview)
            </p>
            <p className="text-xs text-zinc-500 max-w-xs">
              Connect a real Android 11+ device via USB or Wi-Fi to interact with the live app stream.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between p-5 bg-zinc-950">
          <div className="space-y-6">
            {/* Clock Widget */}
            <div className="pt-4 text-center">
              <div className="text-4xl font-light tracking-tight text-zinc-100">
                14:38
              </div>
              <div className="text-xs text-zinc-400 mt-1">
                {deviceName} {screenOff ? "(Phone screen off)" : ""}
              </div>
            </div>

            {/* Search Pill */}
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-500">
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Search apps on {deviceName}...</span>
            </div>

            {/* App Grid */}
            <div className="grid grid-cols-3 gap-4 pt-2">
              {HOME_APPS.map((app) => (
                <button
                  key={app.pkg}
                  type="button"
                  onClick={() => setActiveApp(app.name)}
                  className="flex flex-col items-center gap-1.5 group"
                >
                  <div
                    className={`w-12 h-12 rounded-2xl ${app.bg} flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-transform`}
                  >
                    {app.icon}
                  </div>
                  <span className="text-[11px] text-zinc-300">{app.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Android Navigation Bar */}
      <div className="h-10 px-10 flex items-center justify-between bg-black/50 border-t border-zinc-900 shrink-0 text-zinc-400">
        <button
          type="button"
          aria-label="Back"
          onClick={() => setActiveApp(null)}
          className="p-1.5 hover:text-zinc-100"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Home"
          onClick={() => setActiveApp(null)}
          className="p-1.5 hover:text-zinc-100"
        >
          <Circle className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Recents"
          className="p-1.5 hover:text-zinc-100"
        >
          <Square className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
