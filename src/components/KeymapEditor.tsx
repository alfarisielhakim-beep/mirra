import { useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Gamepad2,
  Play,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import { api } from "../lib/tauri";
import { KEYMAP_PRESETS, getPresetById, normalizeKeymapConfig } from "../lib/keymap";
import type {
  DeviceInfo,
  GameInputStatus,
  KeyBinding,
  KeymapConfig,
} from "../types/mirra";

interface KeymapEditorProps {
  device: DeviceInfo | null;
  keymap: KeymapConfig | undefined;
  status: GameInputStatus | null;
  onChangeKeymap: (next: KeymapConfig) => void;
  onStartMapper: (bindings: KeyBinding[]) => Promise<void>;
  onStopMapper: () => Promise<void>;
}

export function KeymapEditor({
  device,
  keymap,
  status,
  onChangeKeymap,
  onStartMapper,
  onStopMapper,
}: KeymapEditorProps) {
  const resolved = normalizeKeymapConfig(keymap);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [overlayError, setOverlayError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    resolved.bindings[0]?.id ?? null
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const isActive = Boolean(status?.active);
  const isReady = device?.state === "device";

  const applyPreset = (presetId: string) => {
    const preset = getPresetById(presetId);
    const next: KeymapConfig = {
      ...resolved,
      presetId: preset.id,
      bindings: preset.bindings.map((b) => ({ ...b })),
    };
    setSelectedId(next.bindings[0]?.id ?? null);
    onChangeKeymap(next);
  };

  const updateBinding = (id: string, patch: Partial<KeyBinding>) => {
    const target = resolved.bindings.find((b) => b.id === id);
    if (!target) return;

    const nextBindings = resolved.bindings.map((b) => {
      if (b.id === id) {
        return { ...b, ...patch };
      }
      // Propagate center coordinates and radius across all keys in the same stick group.
      if (
        target.kind === "stick" &&
        b.kind === "stick" &&
        target.group &&
        b.group === target.group
      ) {
        return {
          ...b,
          x: patch.x !== undefined ? patch.x : b.x,
          y: patch.y !== undefined ? patch.y : b.y,
          radius: patch.radius !== undefined ? patch.radius : b.radius,
        };
      }
      return b;
    });

    onChangeKeymap({ ...resolved, bindings: nextBindings });
  };

  const addTapBinding = () => {
    const id = `custom-${Date.now()}`;
    const next: KeyBinding = {
      id,
      key: "G",
      label: "Action",
      kind: "tap",
      x: 0.5,
      y: 0.5,
      radius: 0.16,
    };
    onChangeKeymap({
      ...resolved,
      presetId: "custom",
      bindings: [...resolved.bindings, next],
    });
    setSelectedId(id);
  };

  const removeBinding = (id: string) => {
    const nextBindings = resolved.bindings.filter((b) => b.id !== id);
    onChangeKeymap({ ...resolved, bindings: nextBindings });
    if (selectedId === id) {
      setSelectedId(nextBindings[0]?.id ?? null);
    }
  };

  const handleToggleMapper = async () => {
    if (!device || !isReady) return;
    setBusy(true);
    try {
      if (isActive) {
        await onStopMapper();
      } else {
        await onStartMapper(resolved.bindings);
      }
    } finally {
      setBusy(false);
    }
  };

  const moveMarkerFromPointer = (clientX: number, clientY: number, id: string) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
    const y = Math.max(0.02, Math.min(0.98, (clientY - rect.top) / rect.height));
    updateBinding(id, {
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
    });
  };

  const stickLeader = resolved.bindings.find((b) => b.kind === "stick");
  const visibleMarkers = resolved.bindings.filter(
    (b) => b.kind !== "stick" || b.id === stickLeader?.id
  );
  const selectedBinding =
    resolved.bindings.find((b) => b.id === selectedId) ?? resolved.bindings[0] ?? null;

  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              isActive
                ? "bg-emerald-500/15 text-emerald-500"
                : "bg-indigo-500/10 text-indigo-500"
            }`}
          >
            <Gamepad2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Game Key Mapper
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                  isActive
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                    : "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {isActive
                  ? `Active (Display #${status?.displayId ?? 0})`
                  : "Inactive"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Multi-touch WASD joystick &amp; skills for Mirror and DeX windows (focus-guarded).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              if (!device) return;
              setOverlayError(null);
              try {
                await api.openKeymapOverlay(device.serial);
              } catch (e) {
                setOverlayError(String(e));
              }
            }}
            disabled={!isReady}
            title="Open transparent mapping overlay directly on top of your Mirror / DeX window"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            Overlay on Mirror
          </button>

          <button
            type="button"
            onClick={handleToggleMapper}
            disabled={!isReady || busy}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              isActive
                ? "bg-rose-600 hover:bg-rose-500 text-white"
                : "bg-indigo-600 hover:bg-indigo-500 text-white"
            }`}
          >
            {isActive ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                {busy ? "Stopping..." : "Stop Mapper"}
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                {busy ? "Starting..." : "Start Mapper"}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
          >
            Edit Map
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {overlayError && (
        <div className="px-3 py-1.5 rounded-lg text-[11px] bg-amber-500/10 text-amber-600 dark:text-amber-300 border border-amber-500/20">
          {overlayError}
        </div>
      )}

      {/* Preset row */}
      <div className="flex flex-wrap items-center gap-2">
        {KEYMAP_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => applyPreset(p.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
              resolved.presetId === p.id
                ? "bg-indigo-500/10 border-indigo-500/50 text-indigo-600 dark:text-indigo-400"
                : "bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {expanded && (
        <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
          {/* Interactive 16:9 landscape touch map */}
          <div
            ref={canvasRef}
            onPointerMove={(e) => {
              if (draggingId) {
                moveMarkerFromPointer(e.clientX, e.clientY, draggingId);
              }
            }}
            onPointerUp={() => setDraggingId(null)}
            onPointerLeave={() => setDraggingId(null)}
            className="relative w-full aspect-video rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden select-none touch-none"
          >
            <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#6366f1_1px,transparent_1px)] [background-size:20px_20px]" />
            <div className="absolute top-2 left-3 text-[10px] font-mono text-zinc-400">
              Drag markers to match your game HUD (landscape 16:9)
            </div>

            {visibleMarkers.map((b) => {
              const isStick = b.kind === "stick";
              const isSelected = selectedBinding?.id === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedId(b.id);
                    setDraggingId(b.id);
                  }}
                  style={{
                    left: `${b.x * 100}%`,
                    top: `${b.y * 100}%`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center rounded-full border transition-transform cursor-grab active:cursor-grabbing ${
                    isStick ? "w-16 h-16" : "w-10 h-10"
                  } ${
                    isSelected
                      ? "bg-indigo-600/80 border-white text-white scale-105 shadow-lg shadow-indigo-500/30"
                      : "bg-zinc-800/85 border-indigo-400/60 text-zinc-100 hover:bg-indigo-600/60"
                  }`}
                >
                  <span className="text-[11px] font-bold leading-none">
                    {isStick ? "WASD" : b.key}
                  </span>
                  <span className="text-[9px] opacity-80 mt-0.5 truncate max-w-[54px]">
                    {isStick ? `r=${Math.round(b.radius * 100)}%` : b.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected binding controls */}
          {selectedBinding && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800">
              <div>
                <label className="block text-[10px] font-medium text-zinc-500 mb-1">
                  Key
                </label>
                <input
                  type="text"
                  value={selectedBinding.key}
                  onChange={(e) =>
                    updateBinding(selectedBinding.id, {
                      key: e.target.value.toUpperCase().slice(0, 6),
                    })
                  }
                  className="w-full px-2 py-1 rounded-lg text-xs font-mono bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-[10px] font-medium text-zinc-500 mb-1">
                  Label
                </label>
                <input
                  type="text"
                  value={selectedBinding.label}
                  onChange={(e) =>
                    updateBinding(selectedBinding.id, { label: e.target.value })
                  }
                  className="w-full px-2 py-1 rounded-lg text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-[10px] font-medium text-zinc-500 mb-1">
                  Type
                </label>
                <select
                  value={selectedBinding.kind}
                  disabled={selectedBinding.kind === "stick"}
                  onChange={(e) =>
                    updateBinding(selectedBinding.id, {
                      kind: e.target.value as KeyBinding["kind"],
                    })
                  }
                  className="w-full px-2 py-1 rounded-lg text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 disabled:opacity-60"
                >
                  <option value="tap">Tap</option>
                  <option value="hold">Hold</option>
                  <option value="stick">Stick</option>
                </select>
              </div>

              {selectedBinding.kind === "stick" ? (
                <div>
                  <label className="block text-[10px] font-medium text-zinc-500 mb-1">
                    Stick Radius ({Math.round(selectedBinding.radius * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.1}
                    max={0.25}
                    step={0.01}
                    value={selectedBinding.radius}
                    onChange={(e) =>
                      updateBinding(selectedBinding.id, {
                        radius: Number(e.target.value),
                      })
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
              ) : (
                <div className="text-[11px] font-mono text-zinc-500">
                  x:{Math.round(selectedBinding.x * 100)}% y:
                  {Math.round(selectedBinding.y * 100)}%
                </div>
              )}

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={addTapBinding}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  Add
                </button>
                {selectedBinding.kind !== "stick" && (
                  <button
                    type="button"
                    onClick={() => removeBinding(selectedBinding.id)}
                    aria-label="Delete binding"
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
