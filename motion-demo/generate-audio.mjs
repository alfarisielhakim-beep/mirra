import fs from "node:fs";
import path from "node:path";

const SR = 48000;
const DURATION = 33.0;
const TOTAL_SAMPLES = Math.floor(SR * DURATION);
const BPM = 124;
const BEAT = 60 / BPM; // 0.483871s

const left = new Float32Array(TOTAL_SAMPLES);
const right = new Float32Array(TOTAL_SAMPLES);

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Deterministic PRNG for clean repeatable hats/claps/whooshes
let seed = 133742;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
}

function addSample(i, l, r) {
  if (i >= 0 && i < TOTAL_SAMPLES) {
    left[i] += l;
    right[i] += r;
  }
}

// 1. Punchy modern electronic kick
function addKick(startSec, gain = 0.72) {
  const len = Math.floor(SR * 0.24);
  const start = Math.floor(startSec * SR);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const freq = 46 + 115 * Math.exp(-t * 36);
    phase += (2 * Math.PI * freq) / SR;
    const env = Math.exp(-t * 14) * (1 - Math.exp(-t * 900));
    const click = Math.exp(-t * 240) * Math.sin(2 * Math.PI * 1600 * t) * 0.22;
    const s = (Math.sin(phase) * env + click) * gain;
    addSample(start + i, s, s);
  }
}

// 2. Crisp layered clap/snare
function addClap(startSec, gain = 0.34) {
  const len = Math.floor(SR * 0.18);
  const start = Math.floor(startSec * SR);
  let lp = 0;
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const n = rand();
    // Bandpass-ish noise
    lp += 0.32 * (n - lp);
    hp = 0.82 * (hp + lp - prev);
    prev = lp;
    // Subtle triple-burst flam envelope
    const flam =
      Math.exp(-t * 42) +
      0.55 * Math.exp(-Math.max(0, t - 0.011) * 55) * (t > 0.011 ? 1 : 0) +
      0.4 * Math.exp(-Math.max(0, t - 0.022) * 26) * (t > 0.022 ? 1 : 0);
    const s = hp * flam * gain;
    addSample(start + i, s * 0.96, s * 1.04);
  }
}

// 3. Silky high-passed hi-hat
function addHat(startSec, gain = 0.14, decay = 0.045, pan = 0) {
  const len = Math.floor(SR * Math.min(0.22, decay * 4.5));
  const start = Math.floor(startSec * SR);
  let prev = 0;
  let hp = 0;
  const gL = gain * (1 - Math.max(0, pan));
  const gR = gain * (1 + Math.min(0, pan));
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const n = rand();
    hp = 0.88 * (hp + n - prev);
    prev = n;
    const env = Math.exp(-t / decay);
    const s = hp * env;
    addSample(start + i, s * gL, s * gR);
  }
}

// 4. Warm electric-piano / synth chord with subtle stereo detune & sidechain ducking
function addChord(startSec, durSec, midiNotes, gain = 0.18, sidechain = true) {
  const start = Math.floor(startSec * SR);
  const len = Math.floor((durSec + 0.35) * SR);
  const freqs = midiNotes.map(midiToHz);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const absT = startSec + t;
    const atk = clamp(t / 0.035, 0, 1);
    const rel = t > durSec ? Math.exp(-(t - durSec) * 7.5) : 1;
    let duck = 1;
    if (sidechain) {
      const beatPhase = (absT % BEAT) / BEAT;
      duck = 0.38 + 0.62 * Math.min(1, beatPhase * 3.2);
    }
    let sL = 0;
    let sR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const f = freqs[k];
      const wL = 2 * Math.PI * (f * 0.9988) * t;
      const wR = 2 * Math.PI * (f * 1.0012) * t;
      const toneL = Math.sin(wL) + 0.24 * Math.sin(wL * 2) * Math.exp(-t * 1.4) + 0.08 * Math.sin(wL * 3) * Math.exp(-t * 3.0);
      const toneR = Math.sin(wR) + 0.24 * Math.sin(wR * 2) * Math.exp(-t * 1.4) + 0.08 * Math.sin(wR * 3) * Math.exp(-t * 3.0);
      sL += toneL;
      sR += toneR;
    }
    const env = atk * rel * duck * (gain / freqs.length);
    addSample(start + i, sL * env, sR * env);
  }
}

// 5. Warm sub-bass with sidechain
function addBass(startSec, durSec, midiNote, gain = 0.30, sidechain = true) {
  const start = Math.floor(startSec * SR);
  const len = Math.floor(durSec * SR);
  const f = midiToHz(midiNote);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const absT = startSec + t;
    const atk = clamp(t / 0.015, 0, 1);
    const rel = clamp((durSec - t) / 0.04, 0, 1);
    let duck = 1;
    if (sidechain) {
      const bp = (absT % BEAT) / BEAT;
      duck = 0.28 + 0.72 * Math.min(1, bp * 3.5);
    }
    const w = 2 * Math.PI * f * t;
    const s = (Math.sin(w) + 0.28 * Math.sin(w * 2)) * atk * rel * duck * gain;
    addSample(start + i, s, s);
  }
}

// 6. Plucky modern SaaS mallet / synth arp
function addPluck(startSec, midiNote, gain = 0.16, pan = 0) {
  const start = Math.floor(startSec * SR);
  const len = Math.floor(0.28 * SR);
  const f = midiToHz(midiNote);
  const gL = gain * (1 - Math.max(0, pan));
  const gR = gain * (1 + Math.min(0, pan));
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 14) * clamp(t / 0.004, 0, 1);
    const w = 2 * Math.PI * f * t;
    const s = (Math.sin(w) + 0.35 * Math.sin(w * 2) * Math.exp(-t * 22) + 0.12 * Math.sin(w * 3) * Math.exp(-t * 35)) * env;
    addSample(start + i, s * gL, s * gR);
  }
}

// 7. Crisp UI Click SFX
function addClick(startSec, gain = 0.42, pitch = 1950) {
  const start = Math.floor(startSec * SR);
  const len = Math.floor(0.055 * SR);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 140);
    const s = (Math.sin(2 * Math.PI * pitch * t) * 0.7 + Math.sin(2 * Math.PI * (pitch * 1.48) * t) * 0.3) * env * gain;
    addSample(start + i, s, s);
  }
}

// 8. Smooth Airy Whoosh Transition SFX
function addWhoosh(startSec, durSec = 0.42, gain = 0.28) {
  const start = Math.floor(startSec * SR);
  const len = Math.floor(durSec * SR);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const u = t / durSec;
    const env = Math.sin(u * Math.PI);
    const cutoff = 0.03 + 0.28 * Math.sin(u * Math.PI);
    lp += cutoff * (rand() - lp);
    const s = lp * env * gain;
    const pan = (u - 0.5) * 0.6;
    addSample(start + i, s * (1 - pan), s * (1 + pan));
  }
}

// 9. Pitch-Rising Meter Tension Riser (Beat 5: 10.65 - 12.75s)
function addRiser(startSec, durSec, gain = 0.22) {
  const start = Math.floor(startSec * SR);
  const len = Math.floor(durSec * SR);
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const freq = 180 + 780 * u * u;
    phase += (2 * Math.PI * freq) / SR;
    const env = Math.pow(u, 1.5) * (1 - Math.pow(Math.max(0, u - 0.94) / 0.06, 2));
    lp += (0.04 + 0.22 * u) * (rand() - lp);
    const tone = (Math.sin(phase) * 0.55 + Math.sin(phase * 1.5) * 0.25 + lp * 0.65) * env * gain;
    addSample(start + i, tone * 0.95, tone * 1.05);
  }
}

// 10. Crystalline Confirmation Chime (Beat 6: Connected!)
function addChime(startSec, gain = 0.28) {
  const notes = [72, 76, 79, 84, 88]; // C5 E5 G5 C6 E6
  notes.forEach((m, idx) => {
    const t0 = startSec + idx * 0.045;
    const start = Math.floor(t0 * SR);
    const len = Math.floor(1.1 * SR);
    const f = midiToHz(m);
    const pan = (idx - 2) * 0.22;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const env = Math.exp(-t * 3.8) * clamp(t / 0.006, 0, 1);
      const s = (Math.sin(2 * Math.PI * f * t) + 0.18 * Math.sin(2 * Math.PI * f * 2 * t)) * env * (gain * 0.45);
      addSample(start + i, s * (1 - pan), s * (1 + pan));
    }
  });
}

// =========================================================================
// MUSICAL ARRANGEMENT (33.0s @ 124 BPM)
// =========================================================================

// Chord progression: Fmaj9 -> G6 -> Am9 -> Em7 (uplifting modern tech vibe)
const PROG = [
  { root: 41, notes: [53, 57, 60, 64, 67], arp: [65, 69, 72, 76] }, // Fmaj9
  { root: 43, notes: [55, 59, 62, 64, 67], arp: [67, 71, 74, 76] }, // G6
  { root: 45, notes: [57, 60, 64, 67, 71], arp: [69, 72, 76, 79] }, // Am9
  { root: 40, notes: [52, 55, 59, 62, 67], arp: [64, 67, 71, 74] }, // Em7
];

// Beat 1 (0.0 - 2.42s): Kinetic Hook Word-Swap Hits
[0.0, 0.80, 1.60].forEach((t, idx) => {
  addKick(t, 0.55);
  addPluck(t, [69, 72, 76][idx], 0.22, (idx - 1) * 0.35);
  addWhoosh(t + 0.02, 0.28, 0.18);
});

// Full Groove Bars (from 2.42s to 24.68s, with breakdown on Beat 5: 10.5 - 12.8s)
const BAR = BEAT * 4;
for (let bar = 0; bar < 12; bar++) {
  const barStart = 2.42 + bar * BAR;
  if (barStart >= 24.4) break;
  const ch = PROG[bar % 4];
  const isBreakdown = barStart >= 10.0 && barStart < 12.6;
  const isHighEnergy = barStart >= 5.2 && !isBreakdown;

  addChord(barStart, BAR * 0.96, ch.notes, isBreakdown ? 0.14 : 0.21, !isBreakdown);
  if (!isBreakdown) {
    addBass(barStart, BAR * 0.94, ch.root, isHighEnergy ? 0.30 : 0.22, true);
  }

  for (let b = 0; b < 4; b++) {
    const bt = barStart + b * BEAT;
    if (bt >= 24.4) break;
    if (!isBreakdown) {
      addKick(bt, isHighEnergy ? 0.68 : 0.50);
      if (b === 1 || b === 3) {
        addClap(bt, isHighEnergy ? 0.34 : 0.22);
      }
      // 8th & 16th hi-hats
      addHat(bt + BEAT * 0.5, isHighEnergy ? 0.14 : 0.08, 0.045, 0.2);
      if (isHighEnergy) {
        addHat(bt + BEAT * 0.25, 0.07, 0.025, -0.25);
        addHat(bt + BEAT * 0.75, 0.09, 0.03, 0.3);
      }
    }
    // Syncopated pluck arpeggio in active showcase sections
    if (isHighEnergy && bt >= 5.5 && bt < 22.0) {
      addPluck(bt + BEAT * 0.25, ch.arp[(b * 2) % 4], 0.12, b % 2 === 0 ? -0.35 : 0.35);
      addPluck(bt + BEAT * 0.75, ch.arp[(b * 2 + 1) % 4], 0.10, b % 2 === 0 ? 0.3 : -0.3);
    }
  }
}

// =========================================================================
// FRAME-ACCURATE UI & TRANSITION SFX
// =========================================================================

// Beat 2: Cursor clicks Mirra Icon at 4.65s
addClick(4.65, 0.48, 2100);
addWhoosh(5.15, 0.45, 0.28);

// Beat 3: QR Scan Sweep Chime
addPluck(6.15, 79, 0.18, 0.2);
addPluck(6.32, 84, 0.18, -0.2);
addWhoosh(7.50, 0.40, 0.24);

// Beat 4: Multi-Device Cards popping in
[7.85, 8.05, 8.25, 8.45].forEach((t, i) => addClick(t, 0.24, 1500 + i * 180));

// Beat 5: Macro Stream Meter 0 -> 100 Riser
addRiser(10.55, 2.20, 0.26);

// Beat 6: Connected! Crystalline Chime + Sub Impact
addKick(12.82, 0.76);
addChime(12.82, 0.36);

// Beat 7: 3D Desktop Control Center + 4 Toggles Flipping ON + 3D Y-Axis Flip Whoosh
addWhoosh(14.40, 0.45, 0.26);
[15.25, 15.65, 16.05, 16.45].forEach((t, i) => addClick(t, 0.34, 1750 + i * 140));
addWhoosh(17.45, 0.55, 0.36);

// Beat 8: DeX Apps
addPluck(18.55, 76, 0.18, -0.25);
addPluck(18.75, 81, 0.18, 0.25);
addWhoosh(20.95, 0.42, 0.26);

// Beat 9: APK Drop + Start Mirroring Click + Dual-Screen Wipe
addClick(22.05, 0.36, 1600);
addClick(23.55, 0.52, 2200);
addWhoosh(23.85, 0.85, 0.42);

// Beat 10: "Mirror. Control. Launch." (3 bold synchronized hits)
[
  { t: 25.00, notes: [53, 60, 64, 69], root: 41 },
  { t: 25.70, notes: [55, 62, 67, 71], root: 43 },
  { t: 26.40, notes: [57, 64, 67, 72], root: 45 },
].forEach((hit) => {
  addKick(hit.t, 0.75);
  addChord(hit.t, 0.85, hit.notes, 0.25, false);
  addBass(hit.t, 0.65, hit.root, 0.32, false);
});

// Beat 11: Final Mirra Lockup (Warm Resolved Cmaj9 + Gentle Fade)
addChord(28.50, 3.60, [48, 55, 60, 64, 67, 71], 0.24, false);
addBass(28.50, 3.20, 36, 0.26, false);
addChime(28.55, 0.24);

// =========================================================================
// MASTERING: Soft Clip + Peak Normalize + Clean Outro Fade
// =========================================================================
let peak = 0.001;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const t = i / SR;
  const fadeOut = t > 32.0 ? clamp((32.95 - t) / 0.95, 0, 1) : 1;
  left[i] = Math.tanh(left[i] * 1.15) * fadeOut;
  right[i] = Math.tanh(right[i] * 1.15) * fadeOut;
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
}
const norm = 0.89 / peak; // -1 dBFS target
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  left[i] *= norm;
  right[i] *= norm;
}

// Write 48kHz 16-bit Stereo PCM WAV
const dataBytes = TOTAL_SAMPLES * 4;
const buf = Buffer.alloc(44 + dataBytes);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + dataBytes, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16); // PCM chunk size
buf.writeUInt16LE(1, 20);  // PCM format
buf.writeUInt16LE(2, 22);  // Stereo
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(dataBytes, 40);

let offset = 44;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  buf.writeInt16LE(clamp(Math.round(left[i] * 32767), -32768, 32767), offset);
  buf.writeInt16LE(clamp(Math.round(right[i] * 32767), -32768, 32767), offset + 2);
  offset += 4;
}

const outPath = path.resolve("motion-demo/assets/soundtrack.wav");
fs.writeFileSync(outPath, buf);
console.log(`Generated ${outPath} (${(buf.length / 1024 / 1024).toFixed(2)} MB, 48kHz stereo, ${DURATION}s)`);
