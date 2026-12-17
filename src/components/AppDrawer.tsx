import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AppWindow,
  Folder,
  Globe,
  MessageCircle,
  Monitor,
  Music,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Tablet,
} from "lucide-react";
import { api } from "../lib/tauri";
import { KeymapEditor } from "./KeymapEditor";
import type {
  AndroidAppInfo,
  DeviceInfo,
  GameInputStatus,
  KeyBinding,
  KeymapConfig,
  MirrorConfig,
  VirtualDisplayPreset,
} from "../types/mirra";

interface AppDrawerProps {
  device: DeviceInfo | null;
  displayPreset: VirtualDisplayPreset;
  onChangeDisplayPreset: (preset: VirtualDisplayPreset) => void;
  pinnedApps: string[];
  onTogglePin: (packageName: string) => void;
  mirrorConfig: MirrorConfig;
  singleDexWindow: boolean;
  onToggleSingleDexWindow: () => void;
  cleanDexDisplay: boolean;
  onToggleCleanDexDisplay: () => void;
  appCompatMode: boolean;
  onToggleAppCompatMode: () => void;
  gameInputStatus: GameInputStatus | null;
  onChangeKeymap: (keymap: KeymapConfig) => void;
  onStartMapper: (bindings: KeyBinding[]) => Promise<void>;
  onStopMapper: () => Promise<void>;
  onError: (msg: string) => void;
}

const BADGE_PALETTE = [
  "bg-indigo-600",
  "bg-sky-600",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-violet-600",
];

function badgeColor(pkg: string): string {
  let hash = 0;
  for (let i = 0; i < pkg.length; i++) {
    hash = (hash * 31 + pkg.charCodeAt(i)) | 0;
  }
  return BADGE_PALETTE[Math.abs(hash) % BADGE_PALETTE.length];
}

function curatedAppMark(pkg: string): {
  bg: string;
  icon: React.ReactNode;
} | null {
  const p = pkg.toLowerCase();
  if (p.includes("whatsapp")) {
    return { bg: "bg-emerald-600", icon: <MessageCircle className="w-5 h-5" /> };
  }
  if (p.includes("youtube")) {
    return { bg: "bg-rose-600", icon: <Play className="w-5 h-5 fill-current" /> };
  }
  if (p.includes("spotify")) {
    return { bg: "bg-green-600", icon: <Music className="w-5 h-5" /> };
  }
  if (p.includes("chrome") || p.includes("browser") || p.includes("firefox")) {
    return { bg: "bg-sky-600", icon: <Globe className="w-5 h-5" /> };
  }
  if (p.includes("telegram")) {
    return { bg: "bg-blue-500", icon: <Send className="w-5 h-5" /> };
  }
  if (p.includes("files") || p.includes("documentsui")) {
    return { bg: "bg-amber-600", icon: <Folder className="w-5 h-5" /> };
  }
  return null;
}

export function AppDrawer({
  device,
  displayPreset,
  onChangeDisplayPreset,
  pinnedApps,
  onTogglePin,
  mirrorConfig,
  singleDexWindow,
  onToggleSingleDexWindow,
  cleanDexDisplay,
  onToggleCleanDexDisplay,
  appCompatMode,
  onToggleAppCompatMode,
  gameInputStatus,
  onChangeKeymap,
  onStartMapper,
  onStopMapper,
  onError,
}: AppDrawerProps) {
  const [appsByDevice, setAppsByDevice] = useState<
    Record<string, AndroidAppInfo[]>
  >({});
  const [iconCache, setIconCache] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "pinned">("all");
  const [launchingPkg, setLaunchingPkg] = useState<string | null>(null);
  const fetchingIconsRef = useRef<Set<string>>(new Set());

  const serial = device?.serial ?? null;
  const isReady = device?.state === "device";
  const apps = serial ? appsByDevice[serial] ?? [] : [];

  const fetchApps = async (force = false) => {
    if (!device || !isReady) return;
    if (!force && appsByDevice[device.serial]) return;
    setLoading(true);
    setLoadError(null);
    try {
      const list = await api.listDeviceApps({
        deviceSerial: device.serial,
        isMock: device.transport === "mock",
      });
      setAppsByDevice((prev) => ({ ...prev, [device.serial]: list }));
    } catch (e) {
      const msg = String(e);
      setLoadError(msg);
      onError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (device && isReady) {
      fetchApps(false);
    }
  }, [device?.serial, device?.state]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps
      .filter((a) => {
        if (filterMode === "pinned" && !pinnedApps.includes(a.packageName)) {
          return false;
        }
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.packageName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ap = pinnedApps.includes(a.packageName) ? 0 : 1;
        const bp = pinnedApps.includes(b.packageName) ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return a.name.localeCompare(b.name);
      });
  }, [apps, query, filterMode, pinnedApps]);

  // Lazily extract real APK launcher icons for visible apps (up to 32 per batch)
  useEffect(() => {
    if (!device || !isReady || device.transport === "mock") return;
    const candidates = filteredApps
      .slice(0, 32)
      .filter(
        (a) =>
          !(a.packageName in iconCache) &&
          !fetchingIconsRef.current.has(a.packageName)
      );

    if (candidates.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const item of candidates) {
        if (cancelled) break;
        fetchingIconsRef.current.add(item.packageName);
        try {
          const dataUrl = await api.getAppIcon({
            deviceSerial: device.serial,
            packageName: item.packageName,
            isMock: false,
          });
          if (!cancelled) {
            setIconCache((prev) => ({ ...prev, [item.packageName]: dataUrl }));
          }
        } catch {
          if (!cancelled) {
            setIconCache((prev) => ({ ...prev, [item.packageName]: null }));
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [device?.serial, isReady, filteredApps]);

  const handleLaunch = async (appInfo: AndroidAppInfo) => {
    if (!device || !isReady) return;
    setLaunchingPkg(appInfo.packageName);
    try {
      await api.startAppWindow({
        deviceSerial: device.serial,
        deviceName: device.model,
        appInfo,
        displayPreset,
        mirrorConfig,
        singleDexWindow,
        cleanDexDisplay,
        appCompatMode,
        isMock: device.transport === "mock",
      });
    } catch (e) {
      onError(String(e));
    } finally {
      setLaunchingPkg(null);
    }
  };

  if (!device) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6">
        <AppWindow className="w-8 h-8 text-zinc-400 mb-3" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          No device selected
        </h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          Select a connected device in the sidebar to launch apps in virtual windows.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search installed apps"
            placeholder="Search installed apps or package IDs..."
            className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
          />
        </div>

        <div
          className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
          role="group"
          aria-label="Virtual display preset"
        >
          {(
            [
              {
                id: "phone",
                label: "Phone",
                icon: <Smartphone className="w-3 h-3" aria-hidden="true" />,
              },
              {
                id: "tablet",
                label: "Tablet",
                icon: <Tablet className="w-3 h-3" aria-hidden="true" />,
              },
              {
                id: "desktop",
                label: "Desktop",
                icon: <Monitor className="w-3 h-3" aria-hidden="true" />,
              },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeDisplayPreset(item.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                displayPreset === item.id
                  ? "bg-indigo-600 text-white"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleSingleDexWindow}
          aria-pressed={singleDexWindow}
          title="Replace previous DeX app window instead of stacking multiple encoders"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer ${
            singleDexWindow
              ? "bg-indigo-600/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300"
              : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
          }`}
        >
          <AppWindow className="w-3.5 h-3.5" aria-hidden="true" />
          Single Window
        </button>

        <button
          type="button"
          onClick={onToggleCleanDexDisplay}
          aria-pressed={cleanDexDisplay}
          title="Hide secondary launcher and stretched wallpaper on virtual display"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer ${
            cleanDexDisplay
              ? "bg-indigo-600/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300"
              : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
          }`}
        >
          <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
          Clean Display
        </button>

        <button
          type="button"
          onClick={onToggleAppCompatMode}
          aria-pressed={appCompatMode}
          title="Launch apps on main display to avoid virtual display video decoder errors (e.g. YouTube)"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer ${
            appCompatMode
              ? "bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-300"
              : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Compat Mode
        </button>

        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setFilterMode(filterMode === "all" ? "pinned" : "all")
            }
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
              filterMode === "pinned"
                ? "bg-indigo-500/15 border-indigo-500/40 text-indigo-500"
                : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
            }`}
          >
            <Pin className="w-3.5 h-3.5" aria-hidden="true" />
            Pinned
          </button>

          <button
            type="button"
            onClick={() => fetchApps(true)}
            disabled={loading || !isReady}
            aria-label="Rescan device apps"
            title="Rescan device apps"
            className="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <KeymapEditor
        device={device}
        keymap={mirrorConfig.keymap}
        status={gameInputStatus}
        onChangeKeymap={onChangeKeymap}
        onStartMapper={onStartMapper}
        onStopMapper={onStopMapper}
      />

      {loadError ? (
        <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600 dark:text-rose-400 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Could not scan apps: {loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchApps(true)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium shrink-0"
          >
            Retry
          </button>
        </div>
      ) : loading && apps.length === 0 ? (
        <div className="py-14 text-center text-xs text-zinc-500">
          Scanning launchable apps on {device.model}...
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="py-14 text-center rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 text-xs text-zinc-500">
          {filterMode === "pinned"
            ? "No pinned apps yet. Hover an app card and click the pin icon to keep it at the top."
            : "No matching apps found. Clear the search filter or click Rescan."}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {filteredApps.map((appItem) => {
            const isPinned = pinnedApps.includes(appItem.packageName);
            const isLaunching = launchingPkg === appItem.packageName;
            const realIcon = iconCache[appItem.packageName];
            const curated = curatedAppMark(appItem.packageName);
            const initials = appItem.name
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() ?? "")
              .join("");

            return (
              <div
                key={appItem.packageName}
                className="group relative p-3.5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-500/50 transition-all"
              >
                <button
                  type="button"
                  onClick={() => onTogglePin(appItem.packageName)}
                  aria-label={isPinned ? `Unpin ${appItem.name}` : `Pin ${appItem.name}`}
                  title={isPinned ? "Unpin app" : "Pin to top"}
                  className={`absolute top-2.5 right-2.5 p-1 rounded-lg transition-opacity ${
                    isPinned
                      ? "text-indigo-500 opacity-100"
                      : "text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-zinc-200"
                  }`}
                >
                  {isPinned ? (
                    <Pin className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleLaunch(appItem)}
                  disabled={isLaunching}
                  className="w-full text-left flex items-center gap-3"
                >
                  {realIcon ? (
                    <img
                      src={realIcon}
                      alt={`${appItem.name} icon`}
                      width={40}
                      height={40}
                      className="w-10 h-10 rounded-xl object-cover shrink-0 bg-zinc-100 dark:bg-zinc-800"
                    />
                  ) : curated ? (
                    <div
                      className={`w-10 h-10 rounded-xl ${curated.bg} flex items-center justify-center text-white shrink-0`}
                    >
                      {curated.icon}
                    </div>
                  ) : (
                    <div
                      className={`w-10 h-10 rounded-xl ${badgeColor(
                        appItem.packageName
                      )} flex items-center justify-center text-white text-xs font-bold shrink-0`}
                    >
                      {initials || "A"}
                    </div>
                  )}
                  <div className="min-w-0 pr-4">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {isLaunching ? "Opening..." : appItem.name}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {appItem.packageName}
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
