import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  KeyRound,
  Link2,
  QrCode,
  RefreshCw,
  Unplug,
  Wifi,
  AlertCircle,
} from "lucide-react";
import { api, events } from "../lib/tauri";
import type {
  DeviceInfo,
  QrPairingSession,
  QrPairingStatus,
} from "../types/mirra";

interface WirelessPanelProps {
  devices: DeviceInfo[];
  onRefreshDevices: () => void;
  onToast: (msg: string) => void;
}

export function WirelessPanel({
  devices,
  onRefreshDevices,
  onToast,
}: WirelessPanelProps) {
  const [mode, setMode] = useState<"qr" | "manual">("qr");
  const [qrSession, setQrSession] = useState<QrPairingSession | null>(null);
  const [qrStatus, setQrStatus] = useState<QrPairingStatus>({
    state: "idle",
    message: "Click Generate QR Code to start Android 11+ wireless pairing.",
  });

  const [pairAddr, setPairAddr] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [connectAddr, setConnectAddr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    events
      .onQrPairingStatus((status) => {
        setQrStatus(status);
        if (status.state === "connected") {
          onRefreshDevices();
          onToast(status.message);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
      api.cancelQrPairing().catch(() => {});
    };
  }, [onRefreshDevices, onToast]);

  const startQr = async () => {
    try {
      const session = await api.startQrPairing();
      setQrSession(session);
    } catch (e) {
      onToast(String(e));
    }
  };

  const handleManualPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairAddr.trim() || !pairCode.trim()) return;
    setBusy(true);
    try {
      const out = await api.pairWirelessDevice({
        address: pairAddr.trim(),
        code: pairCode.trim(),
      });
      onToast(out || "Paired successfully! Now enter the Wireless Debugging IP:Port below to connect.");
      setPairCode("");
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDirectConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectAddr.trim()) return;
    setBusy(true);
    try {
      const out = await api.connectWirelessDevice({
        address: connectAddr.trim(),
      });
      onToast(out);
      onRefreshDevices();
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(false);
    }
  };

  const wifiDevices = devices.filter((d) => d.transport === "wifi");

  return (
    <div className="space-y-5 max-w-2xl">
      {/* Mode Switcher */}
      <div className="inline-flex p-1 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
        <button
          onClick={() => setMode("qr")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            mode === "qr"
              ? "bg-indigo-600 text-white"
              : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
          }`}
        >
          <QrCode className="w-3.5 h-3.5" />
          QR Code (Android 11+)
        </button>
        <button
          onClick={() => setMode("manual")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            mode === "manual"
              ? "bg-indigo-600 text-white"
              : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          Manual IP &amp; Code
        </button>
      </div>

      {mode === "qr" ? (
        <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row items-center gap-6">
          <div className="p-4 rounded-2xl bg-white border border-zinc-200 shrink-0 shadow-xs">
            {qrSession ? (
              <QRCodeSVG value={qrSession.qrPayload} size={164} />
            ) : (
              <div className="w-[164px] h-[164px] flex flex-col items-center justify-center text-zinc-400 bg-zinc-100 rounded-xl">
                <QrCode className="w-10 h-10 mb-2 opacity-50" />
                <span className="text-[11px]">Ready to generate</span>
              </div>
            )}
          </div>

          <div className="flex-1 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Pair with Wireless Debugging QR
            </h3>
            <ol className="list-decimal list-inside space-y-1 text-zinc-600 dark:text-zinc-400 text-[11px] leading-relaxed">
              <li>Make sure your PC and phone are on the same Wi-Fi network.</li>
              <li>
                Open <strong>Developer options &rarr; Wireless debugging</strong> on
                Android 11+.
              </li>
              <li>
                Tap <strong>Pair device with QR code</strong> and scan this code.
              </li>
            </ol>

            <div
              className={`px-3 py-2 rounded-xl text-[11px] flex items-center gap-2 border ${
                qrStatus.state === "connected"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : qrStatus.state === "error" || qrStatus.state === "timeout"
                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                  : "bg-zinc-100 dark:bg-zinc-950 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800"
              }`}
            >
              {qrStatus.state === "connected" ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : qrStatus.state === "error" || qrStatus.state === "timeout" ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Wifi
                  className={`w-3.5 h-3.5 shrink-0 ${
                    qrStatus.state === "listening" || qrStatus.state === "pairing"
                      ? "animate-pulse text-indigo-500"
                      : ""
                  }`}
                />
              )}
              <span>{qrStatus.message}</span>
            </div>

            <button
              onClick={startQr}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {qrSession ? "Regenerate QR Code" : "Generate QR Code"}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <form
            onSubmit={handleManualPair}
            className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3"
          >
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              1. Pair with Pairing Code
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Use &ldquo;Pair device with pairing code&rdquo; in Wireless debugging.
            </p>
            <input
              type="text"
              value={pairAddr}
              onChange={(e) => setPairAddr(e.target.value)}
              placeholder="192.168.1.42:37123"
              className="w-full px-3 py-2 rounded-xl text-xs bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
            />
            <input
              type="text"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
              placeholder="6-digit pairing code"
              className="w-full px-3 py-2 rounded-xl text-xs bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50"
            >
              Pair Device
            </button>
          </form>

          <form
            onSubmit={handleDirectConnect}
            className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3"
          >
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              2. Connect IP &amp; Port
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Connect to an already-paired device or TCP/IP port 5555.
            </p>
            <input
              type="text"
              value={connectAddr}
              onChange={(e) => setConnectAddr(e.target.value)}
              placeholder="192.168.1.42:5555"
              className="w-full px-3 py-2 rounded-xl text-xs bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5" />
              Connect
            </button>
          </form>
        </div>
      )}

      {/* Active Wireless Devices */}
      {wifiDevices.length > 0 && (
        <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Wireless Connections
          </h3>
          <div className="space-y-2">
            {wifiDevices.map((d) => (
              <div
                key={d.serial}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
              >
                <div>
                  <span className="font-semibold">{d.model}</span>
                  <span className="ml-2 font-mono text-[11px] text-zinc-500">
                    {d.serial}
                  </span>
                </div>
                <button
                  onClick={async () => {
                    await api.disconnectWirelessDevice({ address: d.serial });
                    onRefreshDevices();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Unplug className="w-3 h-3" />
                  Disconnect
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
