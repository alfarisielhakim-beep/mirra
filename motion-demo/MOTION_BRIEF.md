# Mirra — Motion Brief & Scene Prompt

## Summary
A 33-second, 9:16 vertical (`1080 × 1920`) product launch demo for **Mirra** (Android Control Center for Windows) adapted from the pacing, 3D UI camera choreography, and kinetic typography of the LangEase reference (`SgmuplXU2iY`). All visuals, colors, copy, and screenshots are 100% on-brand Mirra Dark (`#09090b`, Indigo `#6366f1`, Cyan `#38bdf8`, Emerald `#10b981`) with zero invented metrics.

---

## Reference Breakdown

### Moves Reference (`https://www.youtube.com/watch?v=SgmuplXU2iY`)
- **Pace:** Fast, beat-synced — 1 to 3 seconds per beat across 11 beats (33 seconds total).
- **Change:** Continuous 3D camera pushes and subtle orbital tilts, UI morphs (progress bar → completion ring → floating UI cards), a 3D Y-axis card flip, and a brand-emblem graphic wipe into the tagline and outro.
- **Type:** Clean geometric sans-serif (`Inter`), Light-to-Regular weights with tight tracking; hierarchy via two-tone accent color contrast and brief motion blur on rapid word swaps.
- **Colour & Light:** Reference uses a white studio canvas with blue-cyan glow (excluded — only moves and timing are inherited; Mirra's brand palette outranks the reference).
- **The One Idea:** Compress a technical desktop-to-phone workflow into one effortless rhythm: *Hook → Instant Connect → Stream Meter → 3D Desktop Control Center → DeX App Windows → 1-Click Launch → Brand Lockup*.

### Look Reference (Mirra Codebase & UI)
- **Background:** `#09090b` (zinc-950)
- **Panels & Borders:** `#18181b` (zinc-900) / `#27272a` (zinc-800)
- **Text:** `#f4f4f5` (primary) and `#a1a1aa` (muted)
- **Accents:** Indigo `#6366f1` / `#4f46e5`, Cyan `#38bdf8`, Emerald `#10b981` (Connected/Ready)
- **Font:** `Inter`, `-apple-system`, `BlinkMacSystemFont`, `"Segoe UI"`, `Roboto`, sans-serif
- **Motion Feel:** Crisp cubic ease-out, zero bouncy overshoot, generous Reels safe-zone margins (`y: 260–1480`, `x: 96–984`).

---

## Build Brief (Motion-Brief-Writer Format)

```text
Canvas: 1080 x 1920 (9:16 vertical Reels / TikTok / Shorts), 33.0 seconds, 60fps deterministic animation.
Safe zone: Keep all headlines, CTAs, and logos inside y=260..1460 and x=96..984.

Brand & Assets (local only, zero external CDN requests):
- Background: #09090b | Panels: #18181b | Border: #27272a
- Text: #f4f4f5 | Muted: #a1a1aa
- Accents: #6366f1, #4f46e5 (indigo), #38bdf8 (cyan), #10b981 (emerald)
- Font: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif
- Assets: icon.png, preview.png, preview-apps.png, preview-phone.png

Fixed Copy & Real Product Specs (do not alter or invent figures):
- 0.0–2.5s   HOOK: "Mirror" -> "Wireless" -> "DeX Apps" (rapid kinetic word swap with brief directional blur)
- 2.5–5.5s   HERO CONCEPT: "Any Android" + [icon.png] + "On Your PC" (3D glass icon tile; cursor hovers & clicks at 4.6s)
- 5.5–7.8s   DROP-IN: "Plug in. Or scan QR." + 3D-tilted phone mockup (preview-phone.png) with Android 11+ Wireless QR badge
- 7.8–10.5s  MULTI-DEVICE CLUSTER: "USB. Wi-Fi. DeX." framed by angled device & window cards (Pixel 9 Pro · USB · 86%, SM-A356E · Wi-Fi · 88%, Phone/Desktop cards)
- 10.5–12.8s STREAM METER: Macro pill progress bar (indigo-to-cyan) filling 0 -> 100 ("100/100"), sub-label "Ultra · 1440p · 60fps · 16 Mbps"
- 12.8–14.5s CONNECTED: Bar morphs into emerald/cyan glass ring with animated checkmark, "Connected", subtle geometric confetti burst
- 14.5–18.0s DESKTOP UI 3D: Real Mirra Mirror screen (preview.png) in 3D perspective push-in with floating feature chips ("Borderless", "Turn Screen Off", "Audio Forwarding", "Stay Awake"), ending in a 3D Y-axis card flip (17.4–18.0s)
- 18.0–21.2s DEX APPS: Real Mirra DeX Apps screen (preview-apps.png) + "DeX-Style App Windows" + orbiting mode chips ("Phone", "Tablet", "Desktop") and floating preview-phone.png
- 21.2–24.8s 1-CLICK ACTION & WIPE: Action card ("Drop files or APKs · Zero CLI setup") + bold indigo pill CTA "Start Mirroring"; cursor clicks at 23.6s, triggering Mirra dual-screen icon wipe (23.9–24.8s)
- 24.8–28.5s TAGLINE: Light sweep trail revealing "Mirror. Control. Launch." (indigo, cyan, white) + "Built with Tauri v2, Rust & scrcpy"
- 28.5–33.0s OUTRO LOCKUP: Mirra icon + "Mirra" + "Android Control Center" + "Open Source · Windows x64 · v0.1.0" + "github.com/alfarisielhakim-beep/mirra" (holds cleanly for 4.5s; returns smoothly to 0.0s on loop)

Engineering Rules:
- One self-contained HTML file (motion-demo/index.html) referencing local assets/ only.
- Every frame computed purely from elapsed time `t` via `window.seek(seconds)`.
- Autoplay loop on normal open; pause & wait for `window.seek(seconds)` when `?render` is in URL.
- `prefers-reduced-motion: reduce` displays the final hero lockup cleanly.
- After build: capture and inspect keyframe stills across all beats for overlap, cut-off text, safe-zone compliance, and copy accuracy.
```

---

## Claude Motion Prompt (Reference-to-Motion Format)

```text
Make me a motion graphic. 9:16 vertical (1080 x 1920), 33 seconds, for Mirra — an Android Control Center for Windows.
Look: dark #09090b background, #18181b glass panels with #27272a borders, indigo #6366f1 and cyan #38bdf8 accents, emerald #10b981 status, Inter sans-serif, crisp ease-out motion with no bouncing, all text inside the Reels safe zone.
0-2.5s HOOK: Rapid beat-synced centered word swaps with subtle motion blur — "Mirror", "Wireless", "DeX Apps".
2.5-5.5s HERO: Centered 3D glass Mirra icon between "Any Android" and "On Your PC"; camera pushes in as a cursor clicks the icon.
5.5-7.8s CONNECT: "Plug in. Or scan QR." above a 3D-tilted Android phone sliding in from bottom-left with a Wireless QR badge.
7.8-10.5s CLUSTER: "USB. Wi-Fi. DeX." surrounded by four angled device and window cards entering from the edges.
10.5-12.8s METER: Macro rounded progress bar filling indigo-to-cyan with tabular counter "0/100" to "100/100" and "Ultra · 1440p · 60fps · 16 Mbps".
12.8-14.5s DONE: Bar collapses into an emerald-cyan glass checkmark ring with "Connected" and sparse confetti shards.
14.5-18s DESKTOP: 3D-tilted Mirra Mirror UI pushing forward with feature chips ("Borderless", "Turn Screen Off", "Audio Forwarding"), ending in a 90-degree 3D Y-axis card flip.
18-21.2s DEX APPS: Mirra DeX Apps screen emerges from the flip with "DeX-Style App Windows" and orbiting Phone, Tablet, and Desktop window cards.
21.2-24.8s ACTION: Clean card with "Start Mirroring" indigo pill button; cursor clicks it, triggering a Mirra dual-screen emblem wipe.
24.8-28.5s TAGLINE: Soft light trail builds "Mirror. Control. Launch." above "Built with Tauri v2, Rust & scrcpy".
28.5-33s OUTRO: Mirra icon, "Mirra", "Android Control Center", "Windows x64 · v0.1.0", and "github.com/alfarisielhakim-beep/mirra".
Before you finish, render a still every 2 seconds, check each one for cut-off or unreadable text, and fix it.
```
