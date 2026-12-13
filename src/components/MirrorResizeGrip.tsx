import { useEffect } from "react";

export function MirrorResizeGrip() {
  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
  }, []);

  return (
    <div
      data-tauri-drag-region
      title="Drag to resize"
      className="h-screen w-screen flex items-center justify-center bg-transparent select-none cursor-nwse-resize group"
    >
      <div
        data-tauri-drag-region
        className="w-5 h-5 rounded-md bg-zinc-950/80 border border-white/25 group-hover:border-indigo-400 shadow-md flex items-center justify-center transition-colors pointer-events-none"
      >
        <div
          data-tauri-drag-region
          className="w-2.5 h-2.5 border-r-2 border-b-2 border-zinc-300 group-hover:border-indigo-300 rounded-br-sm pointer-events-none"
        />
      </div>
    </div>
  );
}
