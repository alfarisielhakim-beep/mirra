<div align="center">
  <img src="src-tauri/icons/icon.png" alt="Mirra logo" width="84" height="84" />
  <h1>Mirra</h1>
  <p>
    Desktop control center for Android mirroring, wireless ADB pairing, and DeX-style app windows.<br />
    Built with <strong>Tauri v2</strong>, <strong>Rust</strong>, <strong>React</strong>, and <strong>scrcpy</strong>.
  </p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-4f46e5.svg" alt="Apache 2.0 License" /></a>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB.svg" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Platform-Windows_x64-0078D6.svg" alt="Windows x64" />
    <a href="https://github.com/alfarisielhakim-beep/mirra/releases/tag/v0.1.0"><img src="https://img.shields.io/badge/Download-v0.1.0-10b981.svg" alt="Download Mirra v0.1.0" /></a>
  </p>

  <br />
  <img src="docs/preview.png" alt="Mirra Mirror tab showing Demo Mode devices, stream presets, and file dropzone" width="820" />
</div>

## Screenshots

<p align="center">
  <img src="docs/preview-apps.png" alt="Mirra DeX Apps tab showing launchable Android apps and display presets" width="560" />
  &nbsp;
  <img src="docs/preview-phone.png" alt="Mirra Demo Mode phone mirroring window" width="245" />
</p>

---

## Why Mirra

Command-line `scrcpy` and `adb` are fast and reliable, but non-technical users still have to type IP addresses, remember pairing ports, and look up package IDs. Mirra wraps both tools into a single desktop window with persistent preferences and zero CLI setup.

## Capabilities

- **Multi-device rail:** Polls USB and Wi-Fi devices every 2 seconds, showing model, Android version, battery percentage, charging state, and connection transport.
- **Stream presets and quality controls:** Switch between Performance (720p, 4 Mbps), Balanced (1080p, 8 Mbps), Ultra (1440p, 16 Mbps), or custom resolution, FPS, and bitrate. Includes toggles for Borderless (rounded-corner window with a floating drag pill and edge resizing), Turn Screen Off, Audio Forwarding, Stay Awake, and Always on Top.
- **DeX-style app windows:** Scans launchable Android apps via `scrcpy --list-apps`, extracts and caches launcher icons from the device APK, and opens individual apps inside isolated virtual displays (`--new-display=<size> --start-app=+<pkg>`). Supports Phone, Tablet, and Desktop display presets plus Pinned Favorites.
- **File push and APK install:** Drag files or `.apk` packages onto the dropzone, or pick them with the file dialog. Regular files push to `/sdcard/Download`; `.apk` files install via `adb install -r`.
- **Wireless handoff and pairing:**
  - 1-click **Switch to Wi-Fi** (`adb tcpip 5555`, automatic IP lookup, and `adb connect`) with an optional **Auto-Handoff on USB connect** setting.
  - **QR Code pairing (Android 11+)** backed by a Rust mDNS listener (`_adb-tls-pairing._tcp` and `_adb-tls-connect._tcp`), plus a manual IP and 6-digit code tab when mDNS is blocked.
- **System tray and process cleanup:** Closing the window minimizes Mirra to the Windows System Tray. Quitting terminates all `scrcpy` child processes started by the app.
- **Demo mode:** Toggle **Demo / Mock Mode** in Settings to preview the full interface without a physical phone attached.

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript + Tailwind UI"] <-->|"Tauri Commands & Events"| Rust["Tauri v2 Rust Backend"]
    Rust --> ADB["Bundled adb.exe"]
    Rust --> SCRCPY["Bundled scrcpy.exe + scrcpy-server"]
    Rust --> MDNS["mDNS UDP 224.0.0.251:5353"]
```

## Project Layout

```text
├── .github/                  # Issue templates & Windows CI workflow
├── scripts/
│   └── fetch-scrcpy.ps1      # Downloads official scrcpy Win64 bundle
├── src/                      # React + TypeScript + Tailwind frontend
│   ├── components/           # Sidebar, MirrorPanel, AppDrawer, WirelessPanel, Settings
│   ├── lib/                  # Typed Tauri command & event bindings
│   └── types/                # Shared TypeScript interfaces
├── src-tauri/                # Tauri v2 Rust backend
│   ├── resources/scrcpy/     # Bundled scrcpy + adb (gitignored)
│   └── src/                  # adb.rs, scrcpy.rs, network.rs, tray.rs, config.rs
├── LICENSE                   # Apache 2.0
└── THIRD_PARTY_NOTICES.md    # Genymobile scrcpy & Android Platform-Tools notices
```

## Installation

### Prerequisites

- **OS:** Windows 10 or Windows 11 (x64) with Microsoft Edge WebView2 (preinstalled on Windows 11)
- **Android device:** Enable **Developer options** and **USB debugging** (Android 11+ required for Wireless QR pairing and virtual display app windows)
- **Build tools (if building from source):** Node.js 20+, Rust (`stable`), and a C/C++ toolchain (`x86_64-pc-windows-gnu` or MSVC)

### Option 1: Windows Installer (Recommended)

1. Download **`Mirra_0.1.0_x64-setup.exe`** from the [v0.1.0 Release](https://github.com/alfarisielhakim-beep/mirra/releases/tag/v0.1.0) page (`scrcpy` and `adb` are bundled).
2. Run the installer and launch **Mirra**.
3. Connect your Android phone via USB (with **USB debugging** enabled) or pair wirelessly in the **Wireless** tab.

### Option 2: Build and Run from Source

1. **Clone the repository:**
   ```powershell
   git clone https://github.com/alfarisielhakim-beep/mirra.git
   cd mirra
   ```
2. **Download `scrcpy` and `adb` binaries** into `src-tauri/resources/scrcpy/` (excluded from Git):
   ```powershell
   npm run fetch-scrcpy
   ```
3. **Install frontend packages:**
   ```powershell
   npm install
   ```
4. **Run in development mode:**
   ```powershell
   npm run tauri dev
   ```
5. **Or build the standalone release executable:**
   ```powershell
   npm run tauri build
   ```
   The compiled binary will be generated at `src-tauri/target/release/mirra.exe` (or inside your configured `CARGO_TARGET_DIR`).

## Upstream Sources and Attribution

Mirra is licensed under the [Apache License 2.0](LICENSE) and orchestrates the following upstream open-source projects:

- **Screen mirroring & virtual display engine:** [`Genymobile/scrcpy`](https://github.com/Genymobile/scrcpy) by Romain Vimont (Genymobile), licensed under Apache License 2.0. Downloaded directly from official GitHub releases via `scripts/fetch-scrcpy.ps1`.
- **Device bridge (`adb`):** [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) by Google LLC / AOSP, licensed under Apache License 2.0 (included in the official `scrcpy` Windows release bundle).
- **Desktop runtime & UI:** [Tauri v2](https://v2.tauri.app), [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com), and [Lucide Icons](https://lucide.dev).

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full license notices.

## Contributors

- **Alfarisiel** ([`@alfarisielhakim-beep`](https://github.com/alfarisielhakim-beep))
- **Google Antigravity** (AI coding assistant)
