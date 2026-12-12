import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { DemoWindow } from "./components/DemoWindow";
import "./index.css";

const params = new URLSearchParams(window.location.search);
const demoMode = params.get("demoWindow");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {demoMode === "mirror" || demoMode === "app" ? (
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
