import { useEffect } from "react";
import { GripHorizontal, X } from "lucide-react";
import { api } from "../lib/tauri";

interface MirrorPillProps {
  sessionId: string;
  deviceName: string;
}

export function MirrorPill({ sessionId, deviceName }: MirrorPillProps) {
  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
  }, []);

  const handleClose = () => {
    if (sessionId) {
      void api.stopSession(sessionId);
    }
  };

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-transparent select-none overflow-hidden">
      <div
        data-tauri-drag-region
        title={`Drag to move ${deviceName}`}
        className="h-6 px-2.5 rounded-full bg-zinc-950/90 border border-white/15 text-zinc-200 shadow-lg flex items-center gap-2 cursor-grab active:cursor-grabbing"
      >
        <GripHorizontal
          data-tauri-drag-region
          className="w-3.5 h-3.5 text-zinc-400 shrink-0 pointer-events-none"
          aria-hidden="true"
        />
        <span
          data-tauri-drag-region
          className="text-[11px] font-medium tracking-tight truncate max-w-[96px] pointer-events-none"
        >
          {deviceName}
        </span>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close mirror window"
          title="Close mirror"
          className="w-4 h-4 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
        >
          <X className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
