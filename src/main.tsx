import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { DemoWindow } from "./components/DemoWindow";
import { KeymapOverlay } from "./components/KeymapOverlay";
import { MirrorPill } from "./components/MirrorPill";
import { MirrorResizeGrip } from "./components/MirrorResizeGrip";
import "./index.css";

const params = new URLSearchParams(window.location.search);
const demoMode = params.get("demoWindow");
const isMirrorPill = params.get("mirrorPill") === "1";
const isMirrorResize = params.get("mirrorResize") === "1";
const isKeymapOverlay = params.get("keymapOverlay") === "1";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isKeymapOverlay ? (
      <KeymapOverlay />
    ) : isMirrorResize ? (
      <MirrorResizeGrip sessionId={params.get("sessionId") ?? ""} />
    ) : isMirrorPill ? (
      <MirrorPill
        sessionId={params.get("sessionId") ?? ""}
        deviceName={params.get("device") ?? "Mirra"}
      />
    ) : demoMode === "mirror" || demoMode === "app" ? (
      <DemoWindow
        mode={demoMode}
        deviceName={params.get("device") ?? "Pixel 9 Pro (Demo)"}
        appName={params.get("appName") ?? undefined}
        packageName={params.get("pkg") ?? undefined}
        screenOff={params.get("screenOff") === "1"}
      />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
