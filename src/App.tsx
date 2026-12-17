import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppWindow,
  MonitorSmartphone,
  Settings,
  Wifi,
} from "lucide-react";
import { api, events } from "./lib/tauri";
import type {
  ActiveTab,
  AppSession,
  AppSettings,
  BinaryStatus,
  DeviceInfo,
  GameInputStatus,
  KeyBinding,
  KeymapConfig,
  MirrorConfig,
} from "./types/mirra";
import { normalizeKeymapConfig } from "./lib/keymap";
import { Sidebar } from "./components/Sidebar";
import { MirrorPanel } from "./components/MirrorPanel";
import { AppDrawer } from "./components/AppDrawer";
import { WirelessPanel } from "./components/WirelessPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { ActiveSessionsBar } from "./components/ActiveSessionsBar";
import { AboutModal } from "./components/AboutModal";

const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  mockMode: false,
  autoHandoffWifi: false,
  customScrcpyDir: null,
  mirrorDefaults: {
    preset: "balanced",
    maxSize: 1080,
    maxFps: 60,
    bitrateMbps: 8,
    turnScreenOff: false,
    audioEnabled: true,
    stayAwake: true,
    alwaysOnTop: false,
    borderless: true,
    gamingInput: false,
    videoCodec: "h264",
    audioCodec: "opus",
    audioBitRate: 192,
    keymap: normalizeKeymapConfig(),
  },
  virtualDisplayPreset: "desktop",
  pinnedApps: [],
  minimizeToTray: true,
  singleDexWindow: true,
  cleanDexDisplay: true,
  appCompatMode: false,
};

export function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedSerial, setSelectedSerial] = useState<string | null>(null);
  const [sessions, setSessions] = useState<AppSession[]>([]);
  const [gameInputStatus, setGameInputStatus] = useState<GameInputStatus | null>(null);
  const [binaryStatus, setBinaryStatus] = useState<BinaryStatus | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("mirror");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isStartingMirror, setIsStartingMirror] = useState(false);
  const [isSwitchingWifi, setIsSwitchingWifi] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", settings.theme === "dark");
  }, [settings.theme]);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
    api.getBinaryStatus().then(setBinaryStatus).catch(() => {});
    api.refreshDevices().then(setDevices).catch(() => {});
    api.getSessions().then(setSessions).catch(() => {});
    api.getGameInputStatus().then(setGameInputStatus).catch(() => {});

    const unsubs: Array<() => void> = [];
    events.onDevicesUpdated((list) => setDevices(list)).then((u) => unsubs.push(u));
    events.onSessionsUpdated((list) => setSessions(list)).then((u) => unsubs.push(u));
    events.onSettingsUpdated((s) => setSettings(s)).then((u) => unsubs.push(u));
    events.onGameInputStatus((st) => setGameInputStatus(st)).then((u) => unsubs.push(u));
    events
      .onAutoHandoff((target) => showToast(`Auto-switched to Wi-Fi: ${target}`))
      .then((u) => unsubs.push(u));
    events
      .onSessionError((msg) => showToast(msg))
      .then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [showToast]);

  useEffect(() => {
    if (devices.length === 0) {
      setSelectedSerial(null);
      return;
    }
    if (!selectedSerial || !devices.some((d) => d.serial === selectedSerial)) {
      setSelectedSerial(devices[0].serial);
    }
  }, [devices, selectedSerial]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.serial === selectedSerial) ?? null,
    [devices, selectedSerial]
  );

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    try {
      await api.updateSettings(next);
      const list = await api.refreshDevices();
      setDevices(list);
      api.getBinaryStatus().then(setBinaryStatus).catch(() => {});
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleChangeMirrorConfig = (mirrorDefaults: MirrorConfig) => {
    handleUpdateSettings({ ...settings, mirrorDefaults });
  };

  const handleChangeKeymap = (keymap: KeymapConfig) => {
    handleChangeMirrorConfig({ ...settings.mirrorDefaults, keymap });
  };

  const handleStartMapper = async (bindings: KeyBinding[]) => {
    if (!selectedDevice) return;
    try {
      const st = await api.startGameInput({
        deviceSerial: selectedDevice.serial,
        bindings,
        isMock: selectedDevice.transport === "mock",
      });
      setGameInputStatus(st);
      showToast(`Game Key Mapper active (Display #${st.displayId})`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleStopMapper = async () => {
    try {
      const st = await api.stopGameInput();
      setGameInputStatus(st);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const list = await api.refreshDevices();
      setDevices(list);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleStartMirror = async () => {
    if (!selectedDevice) return;
    setIsStartingMirror(true);
    try {
      await api.startMirroring({
        deviceSerial: selectedDevice.serial,
        deviceName: selectedDevice.model,
        mirrorConfig: settings.mirrorDefaults,
        isMock: selectedDevice.transport === "mock",
      });
    } catch (e) {
      showToast(String(e));
    } finally {
      setIsStartingMirror(false);
    }
  };

  const handleSwitchWifi = async () => {
    if (!selectedDevice) return;
    setIsSwitchingWifi(true);
    try {
      const target = await api.switchDeviceToWifi({
        deviceSerial: selectedDevice.serial,
        isMock: selectedDevice.transport === "mock",
      });
      showToast(`Connected wirelessly to ${target}. Safe to unplug USB!`);
      await handleRefresh();
    } catch (e) {
      showToast(String(e));
    } finally {
      setIsSwitchingWifi(false);
    }
  };

  const tabs: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    {
      id: "mirror",
      label: "Mirror",
      icon: <MonitorSmartphone className="w-3.5 h-3.5" />,
    },
    {
      id: "apps",
      label: "DeX Apps",
      icon: <AppWindow className="w-3.5 h-3.5" />,
    },
    {
      id: "wireless",
      label: "Wireless",
      icon: <Wifi className="w-3.5 h-3.5" />,
    },
    {
      id: "settings",
      label: "Settings",
      icon: <Settings className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-100 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      <div className="flex-1 flex min-h-0">
        <Sidebar
          devices={devices}
          selectedSerial={selectedSerial}
          onSelectDevice={setSelectedSerial}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
          mockMode={settings.mockMode}
          onOpenAbout={() => setAboutOpen(true)}
        />

        <main className="flex-1 flex flex-col min-w-0">
          {/* Top Navigation Bar */}
          <header className="h-14 shrink-0 px-6 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between bg-white/60 dark:bg-[#09090b]">
            <nav className="flex items-center gap-1">
              {tabs.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-zinc-900 text-white dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/50"
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                );
              })}
            </nav>

            {toast && (
              <div className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white shadow-sm">
                {toast}
              </div>
            )}
          </header>

          {/* Main Workspace */}
          <div className="flex-1 overflow-y-auto p-6">
            {activeTab === "mirror" && (
              <MirrorPanel
                device={selectedDevice}
                config={settings.mirrorDefaults}
                onChangeConfig={handleChangeMirrorConfig}
                onStartMirror={handleStartMirror}
                isStarting={isStartingMirror}
                onTransferFile={(localPath) =>
                  api.transferFileOrApk({
                    deviceSerial: selectedDevice!.serial,
                    localPath,
                    isMock: selectedDevice!.transport === "mock",
                  })
                }
                onSwitchToWifi={handleSwitchWifi}
                isSwitchingWifi={isSwitchingWifi}
                gameInputStatus={gameInputStatus}
                onStartMapper={handleStartMapper}
                onStopMapper={handleStopMapper}
              />
            )}

            {activeTab === "apps" && (
              <AppDrawer
                device={selectedDevice}
                displayPreset={settings.virtualDisplayPreset}
                onChangeDisplayPreset={(virtualDisplayPreset) =>
                  handleUpdateSettings({ ...settings, virtualDisplayPreset })
                }
                pinnedApps={settings.pinnedApps}
                onTogglePin={(pkg) => {
                  const exists = settings.pinnedApps.includes(pkg);
                  const pinnedApps = exists
                    ? settings.pinnedApps.filter((p) => p !== pkg)
                    : [...settings.pinnedApps, pkg];
                  handleUpdateSettings({ ...settings, pinnedApps });
                }}
                mirrorConfig={settings.mirrorDefaults}
                singleDexWindow={settings.singleDexWindow}
                onToggleSingleDexWindow={() =>
                  handleUpdateSettings({
                    ...settings,
                    singleDexWindow: !settings.singleDexWindow,
                  })
                }
                cleanDexDisplay={settings.cleanDexDisplay}
                onToggleCleanDexDisplay={() =>
                  handleUpdateSettings({
                    ...settings,
                    cleanDexDisplay: !settings.cleanDexDisplay,
                  })
                }
                appCompatMode={settings.appCompatMode}
                onToggleAppCompatMode={() =>
                  handleUpdateSettings({
                    ...settings,
                    appCompatMode: !settings.appCompatMode,
                  })
                }
                gameInputStatus={gameInputStatus}
                onChangeKeymap={handleChangeKeymap}
                onStartMapper={handleStartMapper}
                onStopMapper={handleStopMapper}
                onError={showToast}
              />
            )}

            {activeTab === "wireless" && (
              <WirelessPanel
                devices={devices}
                onRefreshDevices={handleRefresh}
                onToast={showToast}
              />
            )}

            {activeTab === "settings" && (
              <SettingsPanel
                settings={settings}
                binaryStatus={binaryStatus}
                onUpdateSettings={handleUpdateSettings}
              />
            )}
          </div>
        </main>
      </div>

      <ActiveSessionsBar
        sessions={sessions}
        onStopSession={(id) => api.stopSession(id)}
        onStopAll={() => api.stopAllSessions()}
      />

      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        binaryStatus={binaryStatus}
      />
    </div>
  );
}

export default App;
