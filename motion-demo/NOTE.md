# Mirra — Launch Film (`NOTE.md`)

## The One Idea
Mirra's own dual-screen mark (an anodized indigo desktop frame and a glossy cyan phone frame) is built as a real Three.js extruded 3D object (`M.hero3d`). The phone frame physically locks into the desktop frame, and the camera dives straight through the mark into Mirra's real captured Windows UI — showing USB/QR wireless pairing, magnified `1440p · 60fps · 16 Mbps` stream quality, a physical cursor click on `"Start Mirroring"`, DeX-style app windows, and file/APK drag-and-drop.

## Beats & What Each Buys
1. **0.0–3.2s (Hook):** `"Your Android,"` / `"inside Windows."` / `"No terminal."` — rapid kinetic type on alternating dark/light studio grounds; buys immediate clarity of what Mirra replaces.
2. **3.2–7.2s (3D Hero):** Real Three.js extruded dual-screen mark (`satin` indigo + `brandPlastic` cyan) locking together with studio key/rim light + `"Every phone. One window."` — buys craft and brand ownership.
3. **7.2–11.2s (Wireless Proof):** Magnified captured phone window (`preview-phone.png`) + animated Wireless QR scan sweep (`Android 11+ mDNS`) — buys zero-cable ease.
4. **11.2–15.6s (Quality Proof):** Macro camera glide across real Mirra Mirror UI (`preview.png`) + tabular counter `720p → 1440p` and `60 fps · 16 Mbps Ultra` — buys performance credibility.
5. **15.6–20.2s (Physical Demo):** Snap-back to full Control Center, glide to `"Start Mirroring"`, oversize cursor settles and physically presses the button — buys tactile desktop control.
6. **20.2–24.8s (DeX Apps Proof):** Hard cut on click to real Mirra DeX Apps UI (`preview-apps.png`) + floating virtual-display phone window — buys multi-window Android apps on Windows.
7. **24.8–28.4s (Utility + Stack):** Magnified dropzone (`"Drop files. Install APKs."`) → hard cut to `"Built on Tauri, Rust, and scrcpy."` — buys developer trust.
8. **28.4–33.0s (Brand Close):** Mirra mark + `"Mirra"` + `"Android Control Center for Windows."` settling with a 1.20s resolved hold.

## Real vs Illustrative
- **Real captured UI & specs:** `assets/preview.png`, `assets/preview-apps.png`, `assets/preview-phone.png`, `assets/icon.png`, stream preset `1440p · 60 fps · 16 Mbps Ultra`, stack `Tauri, Rust, scrcpy`, `Android 11+ mDNS`.
- **Illustrative:** The geometric SVG QR pattern in Act 3 and the 3D extruded reconstruction of Mirra's dual-screen mark in Act 2.
- **Audio:** Extracted directly from the user-provided reference video (`SgmuplXU2iY` — `assets/ref-audio.wav`).

## Gate Results
- **G0 (Render exists & audio):** `mirra-launch-reel.mp4` (`1080×1920`, `30fps`, `33.00s`, H.264 + AAC audio from `ref-audio.wav`).
- **G1 (Proof readable):** Verified by eye on rendered 1080×1920 stills (`stills/still_*.png`); real Mirra UI is magnified (`1.22 W` – `1.62 W`) so labels and controls read cleanly on mobile.
- **G2 (No empty frame):** Hard cuts land mid-motion; zero flat/blank frames.
- **G3 (End card short):** Final beat is `4.6s` (`13.9% <= 25%`); resolved stillness hold is `1.20s` (`<= 1.4s`).
- **G4 (One hero per frame):** Verified by eye across all rendered stills.
- **G5 (No page chrome):** `lint.mjs` executed across 36 samples → **`GATE G5: PASS`** (`C1–C7, D1, P1, T1, V1–V5` all `PASS`).

## What Could Still Be Improved
- Adding live screen-recorded video footage of an actual Android phone mirroring inside Mirra's window (replacing the static `preview-phone.png` inside Act 3 and Act 6) would push realism even further.
- For public commercial posting, replace `ref-audio.wav` with a licensed track (or use `assets/soundtrack.wav`, our custom royalty-free 124 BPM soundtrack also included in `motion-demo/assets/`).
