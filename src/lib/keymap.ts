import type { KeyBinding, KeymapConfig } from "../types/mirra";

export interface KeymapPreset {
  id: string;
  label: string;
  desc: string;
  bindings: KeyBinding[];
}

function makeStick(
  prefix: string,
  cx: number,
  cy: number,
  radius: number
): KeyBinding[] {
  return [
    {
      id: `${prefix}-up`,
      key: "W",
      label: "Move Up",
      kind: "stick",
      x: cx,
      y: cy,
      group: "move",
      direction: "up",
      radius,
    },
    {
      id: `${prefix}-down`,
      key: "S",
      label: "Move Down",
      kind: "stick",
      x: cx,
      y: cy,
      group: "move",
      direction: "down",
      radius,
    },
    {
      id: `${prefix}-left`,
      key: "A",
      label: "Move Left",
      kind: "stick",
      x: cx,
      y: cy,
      group: "move",
      direction: "left",
      radius,
    },
    {
      id: `${prefix}-right`,
      key: "D",
      label: "Move Right",
      kind: "stick",
      x: cx,
      y: cy,
      group: "move",
      direction: "right",
      radius,
    },
  ];
}

export const KEYMAP_PRESETS: KeymapPreset[] = [
  {
    id: "moba",
    label: "MOBA (MLBB)",
    desc: "WASD joystick + skills, basic attack, battle spell, recall",
    bindings: [
      ...makeStick("moba", 0.16, 0.76, 0.16),
      { id: "moba-atk", key: "SPACE", label: "Attack", kind: "hold", x: 0.89, y: 0.82, radius: 0.16 },
      { id: "moba-s1", key: "Q", label: "Skill 1", kind: "tap", x: 0.76, y: 0.84, radius: 0.16 },
      { id: "moba-s2", key: "E", label: "Skill 2", kind: "tap", x: 0.80, y: 0.66, radius: 0.16 },
      { id: "moba-s3", key: "R", label: "Ultimate", kind: "tap", x: 0.90, y: 0.56, radius: 0.16 },
      { id: "moba-spell", key: "F", label: "Spell", kind: "tap", x: 0.69, y: 0.86, radius: 0.16 },
      { id: "moba-recall", key: "B", label: "Recall", kind: "tap", x: 0.56, y: 0.89, radius: 0.16 },
    ],
  },
  {
    id: "rpg",
    label: "Action RPG (WuWa / Genshin)",
    desc: "WASD joystick + attack, dodge, skill, burst, jump, party switch",
    bindings: [
      ...makeStick("rpg", 0.15, 0.75, 0.18),
      { id: "rpg-atk", key: "J", label: "Attack", kind: "hold", x: 0.87, y: 0.78, radius: 0.18 },
      { id: "rpg-dodge", key: "SHIFT", label: "Dodge", kind: "tap", x: 0.77, y: 0.83, radius: 0.18 },
      { id: "rpg-jump", key: "SPACE", label: "Jump", kind: "tap", x: 0.91, y: 0.60, radius: 0.18 },
      { id: "rpg-skill", key: "E", label: "Skill", kind: "tap", x: 0.79, y: 0.67, radius: 0.18 },
      { id: "rpg-ult", key: "Q", label: "Burst", kind: "tap", x: 0.70, y: 0.74, radius: 0.18 },
      { id: "rpg-p1", key: "1", label: "Char 1", kind: "tap", x: 0.94, y: 0.28, radius: 0.18 },
      { id: "rpg-p2", key: "2", label: "Char 2", kind: "tap", x: 0.94, y: 0.39, radius: 0.18 },
      { id: "rpg-p3", key: "3", label: "Char 3", kind: "tap", x: 0.94, y: 0.50, radius: 0.18 },
    ],
  },
  {
    id: "fps",
    label: "FPS / Shooter",
    desc: "WASD joystick + fire, ADS, reload, jump, crouch",
    bindings: [
      ...makeStick("fps", 0.16, 0.74, 0.17),
      { id: "fps-fire", key: "F", label: "Fire", kind: "hold", x: 0.87, y: 0.74, radius: 0.17 },
      { id: "fps-ads", key: "Q", label: "Aim", kind: "tap", x: 0.90, y: 0.54, radius: 0.17 },
      { id: "fps-reload", key: "R", label: "Reload", kind: "tap", x: 0.77, y: 0.84, radius: 0.17 },
      { id: "fps-jump", key: "SPACE", label: "Jump", kind: "tap", x: 0.92, y: 0.38, radius: 0.17 },
      { id: "fps-crouch", key: "C", label: "Crouch", kind: "tap", x: 0.84, y: 0.88, radius: 0.17 },
    ],
  },
];

export function getPresetById(id: string): KeymapPreset {
  return KEYMAP_PRESETS.find((p) => p.id === id) ?? KEYMAP_PRESETS[0];
}

export function normalizeKeymapConfig(keymap?: KeymapConfig): KeymapConfig {
  if (!keymap || !keymap.bindings || keymap.bindings.length === 0) {
    const preset = getPresetById(keymap?.presetId ?? "moba");
    return {
      enabled: keymap?.enabled ?? false,
      presetId: preset.id,
      bindings: preset.bindings.map((b) => ({ ...b })),
    };
  }
  return keymap;
}
