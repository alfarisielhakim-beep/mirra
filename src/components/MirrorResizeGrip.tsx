import { useEffect, useRef } from "react";
import { api } from "../lib/tauri";

interface MirrorResizeGripProps {
  sessionId: string;
}

export function MirrorResizeGrip({ sessionId }: MirrorResizeGripProps) {
  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const latestPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const flushResize = () => {
    rafRef.current = null;
    const pos = latestPosRef.current;
    if (!pos || !sessionId) return;
    void api.resizeMirrorSession(sessionId, pos.x, pos.y);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !sessionId) return;
    e.preventDefault();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !sessionId) return;
    const scale = window.devicePixelRatio || 1;
    latestPosRef.current = {
      x: Math.round(e.screenX * scale),
      y: Math.round(e.screenY * scale),
    };
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(flushResize);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (latestPosRef.current && sessionId) {
      void api.resizeMirrorSession(
        sessionId,
        latestPosRef.current.x,
        latestPosRef.current.y
      );
    }
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title="Drag to resize"
      className="h-screen w-screen flex items-center justify-center bg-transparent select-none cursor-nwse-resize group"
    >
      <div className="w-4 h-4 rounded-md bg-zinc-950/85 border border-white/25 group-hover:border-indigo-400 shadow-md flex items-center justify-center transition-colors pointer-events-none">
        <div className="w-2 h-2 border-r-2 border-b-2 border-zinc-300 group-hover:border-indigo-300 rounded-br-xs pointer-events-none" />
      </div>
    </div>
  );
}
