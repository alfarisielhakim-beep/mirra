import { useEffect } from "react";
import { ExternalLink, ShieldCheck, X } from "lucide-react";
import type { BinaryStatus } from "../types/mirra";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  binaryStatus: BinaryStatus | null;
}

export function AboutModal({ open, onClose, binaryStatus }: AboutModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <h2
              id="about-modal-title"
              className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
            >
              About Mirra
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              v0.1.0, Apache License 2.0
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close About dialog"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
          <p>
            <strong>Mirra</strong> is an open-source desktop control center that
            wraps <code className="px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">scrcpy</code> and{" "}
            <code className="px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">adb</code> into a plug-and-play
            Android mirroring and DeX-style app launcher.
          </p>

          <div className="rounded-xl p-3.5 bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
              <ShieldCheck className="w-4 h-4 text-indigo-500" />
              Third-Party Attribution
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Built on top of <strong>scrcpy</strong> by Romain Vimont
              (Genymobile), licensed under the{" "}
              <strong>Apache License 2.0</strong>, and{" "}
              <strong>Android SDK Platform-Tools (adb)</strong> by Google LLC.
            </p>
            <a
              href="https://github.com/Genymobile/scrcpy"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              github.com/Genymobile/scrcpy
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {binaryStatus && (
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1">
              <div>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Engine:
                </span>{" "}
                {binaryStatus.scrcpyVersion ?? "Not detected"}
              </div>
              <div className="truncate">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Source:
                </span>{" "}
                {binaryStatus.bundledFound ? "Bundled sidecar" : "System PATH"}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
