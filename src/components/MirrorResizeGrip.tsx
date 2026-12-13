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
      className="h-screen w-screen flex items-end justify-end p-1 bg-transparent select-none cursor-nwse-resize group"
    >
      <div
        data-tauri-drag-region
        className="w-3.5 h-3.5 border-r-2 border-b-2 border-white/45 group-hover:border-indigo-400 rounded-br-md transition-colors pointer-events-none"
      />
    </div>
  );
}
