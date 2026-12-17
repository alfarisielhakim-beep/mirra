import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, Plus, Trash2, X } from "lucide-react";
import { api } from "../lib/tauri";
import { KEYMAP_PRESETS, getPresetById, normalizeKeymapConfig } from "../lib/keymap";
import type { AppSettings, KeyBinding, KeymapConfig } from "../types/mirra";

export function KeymapOverlay() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [keymap, setKeymap] = useState<KeymapConfig>(() => normalizeKeymapConfig());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    api.getSettings().then((s) => {
      setSettings(s);
      const km = normalizeKeymapConfig(s.mirrorDefaults?.keymap);
      setKeymap(km);
      setSelectedId(km.bindings[0]?.id ?? null);
    });
  }, []);

  const persist = async (nextKeymap: KeymapConfig) => {
    setKeymap(nextKeymap);
    if (!settings) return;
    const nextSettings: AppSettings = {
      ...settings,
      mirrorDefaults: {
        ...settings.mirrorDefaults,
        keymap: nextKeymap,
      },
    };
    setSettings(nextSettings);
    await api.updateSettings(nextSettings).catch(() => {});
  };

  const updateBinding = (id: string, patch: Partial<KeyBinding>) => {
    const target = keymap.bindings.find((b) => b.id === id);
    if (!target) return;

    const nextBindings = keymap.bindings.map((b) => {
      if (b.id === id) return { ...b, ...patch };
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

    setKeymap({ ...keymap, bindings: nextBindings });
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

  const handleApplyPreset = (presetId: string) => {
    const preset = getPresetById(presetId);
    const next: KeymapConfig = {
      ...keymap,
      presetId: preset.id,
      bindings: preset.bindings.map((b) => ({ ...b })),
    };
    setSelectedId(next.bindings[0]?.id ?? null);
    void persist(next);
  };

  const handleAddKey = () => {
    const id = `custom-${Date.now()}`;
    const next: KeymapConfig = {
      ...keymap,
      presetId: "custom",
      bindings: [
        ...keymap.bindings,
        {
          id,
          key: "G",
          label: "Action",
          kind: "tap",
          x: 0.5,
          y: 0.5,
          radius: 0.16,
        },
      ],
    };
    setSelectedId(id);
    void persist(next);
  };

  const handleDelete = (id: string) => {
    const nextBindings = keymap.bindings.filter((b) => b.id !== id);
    const next = { ...keymap, bindings: nextBindings };
    setSelectedId(nextBindings[0]?.id ?? null);
    void persist(next);
  };

  const handleDone = async () => {
    await persist(keymap);
    await getCurrentWindow().close();
  };

  const stickLeader = keymap.bindings.find((b) => b.kind === "stick");
  const visibleMarkers = keymap.bindings.filter(
    (b) => b.kind !== "stick" || b.id === stickLeader?.id
  );
  const selected =
    keymap.bindings.find((b) => b.id === selectedId) ?? keymap.bindings[0] ?? null;

  return (
    <div
      ref={canvasRef}
      onPointerMove={(e) => {
        if (draggingId) {
          moveMarkerFromPointer(e.clientX, e.clientY, draggingId);
        }
      }}
      onPointerUp={() => {
        if (draggingId) {
          setDraggingId(null);
          void persist(keymap);
        }
      }}
      className="relative w-screen h-screen bg-black/20 select-none touch-none overflow-hidden"
    >
      {/* Floating top control bar */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-zinc-950/90 border border-zinc-700/80 text-zinc-100 shadow-xl backdrop-blur-md"
      >
        <div className="flex items-center gap-1">
          {KEYMAP_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleApplyPreset(p.id)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                keymap.presetId === p.id
                  ? "bg-indigo-600 text-white"
                  : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              {p.label.split(" ")[0]}
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-zinc-700" />

        {selected && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <input
              type="text"
              value={selected.key}
              onChange={(e) =>
                updateBinding(selected.id, {
                  key: e.target.value.toUpperCase().slice(0, 6),
                })
              }
              onBlur={() => void persist(keymap)}
              className="w-14 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-center font-mono text-white"
              title="Key"
            />
            <input
              type="text"
              value={selected.label}
              onChange={(e) =>
                updateBinding(selected.id, { label: e.target.value })
              }
              onBlur={() => void persist(keymap)}
              className="w-20 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-white"
              title="Label"
            />
            {selected.kind === "stick" ? (
              <label className="flex items-center gap-1 text-zinc-300">
                <span>R:{Math.round(selected.radius * 100)}%</span>
                <input
                  type="range"
                  min={0.1}
                  max={0.25}
                  step={0.01}
                  value={selected.radius}
                  onChange={(e) =>
                    updateBinding(selected.id, {
                      radius: Number(e.target.value),
                    })
                  }
                  onMouseUp={() => void persist(keymap)}
                  className="w-16 accent-indigo-500"
                />
              </label>
            ) : (
              <select
                value={selected.kind}
                onChange={(e) => {
                  updateBinding(selected.id, {
                    kind: e.target.value as KeyBinding["kind"],
                  });
                }}
                onBlur={() => void persist(keymap)}
                className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-white"
              >
                <option value="tap">Tap</option>
                <option value="hold">Hold</option>
              </select>
            )}
            {selected.kind !== "stick" && (
              <button
                type="button"
                onClick={() => handleDelete(selected.id)}
                className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                title="Delete key"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div className="h-4 w-px bg-zinc-700" />

        <button
          type="button"
          onClick={handleAddKey}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          Add
        </button>

        <button
          type="button"
          onClick={handleDone}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
        >
          <Check className="w-3 h-3" aria-hidden="true" />
          Done
        </button>

        <button
          type="button"
          onClick={() => getCurrentWindow().close()}
          className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          aria-label="Close overlay"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Draggable markers over the live game HUD */}
      {visibleMarkers.map((b) => {
        const isStick = b.kind === "stick";
        const isSelected = selected?.id === b.id;
        return (
          <div
            key={b.id}
            style={{
              left: `${b.x * 100}%`,
              top: `${b.y * 100}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2"
          >
            {isStick && (
              <div
                style={{
                  width: `${b.radius * 200}vh`,
                  height: `${b.radius * 200}vh`,
                }}
                className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-indigo-400/70 bg-indigo-500/10"
              />
            )}
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                setSelectedId(b.id);
                setDraggingId(b.id);
              }}
              className={`relative flex flex-col items-center justify-center rounded-full border-2 transition-transform cursor-grab active:cursor-grabbing ${
                isStick ? "w-16 h-16" : "w-11 h-11"
              } ${
                isSelected
                  ? "bg-indigo-600/80 border-white text-white scale-105 shadow-lg shadow-indigo-500/40"
                  : "bg-zinc-900/75 border-indigo-400/80 text-zinc-100 hover:bg-indigo-600/70"
              }`}
            >
              <span className="text-[11px] font-bold leading-none">
                {isStick ? "WASD" : b.key}
              </span>
              <span className="text-[9px] opacity-85 mt-0.5 truncate max-w-[54px]">
                {isStick ? "Move" : b.label}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
