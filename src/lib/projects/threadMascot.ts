import type { MascotEyes, MascotShape, ThreadMascot, ThreadSettings } from "./types";

export const MASCOT_SHAPES: readonly MascotShape[] = ["cloud", "flower", "cube", "triangle", "bean", "puff"];
export const MASCOT_EYES: readonly MascotEyes[] = ["pills", "short", "dashes", "big"];

/** The approved palette, [root, tip] of the fur. */
export const MASCOT_PALETTE: readonly [string, string][] = [
  ["#f0bc14", "#ffdc64"],
  ["#f08a24", "#ffc48a"],
  ["#fc3b2f", "#ffa89c"],
  ["#e26a9d", "#ffbdd9"],
  ["#a88cf0", "#e6dcff"],
  ["#2e7ed6", "#b3e0ff"],
  ["#14b8a6", "#99f0e0"],
  ["#32b763", "#baf3ca"],
  ["#8a8a88", "#d4d4d0"],
];

const HEX = /^#[0-9a-f]{6}$/i;

/** FNV-1a over the id's UTF-16 units, then a murmur-style finaliser so close ids spread out. */
function idHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** The mascot a thread gets from its id: the same on every load, with nothing stored. */
export function defaultMascot(id: string): ThreadMascot {
  const h = idHash(id);
  const shape = MASCOT_SHAPES[h % MASCOT_SHAPES.length];
  const colors = MASCOT_PALETTE[Math.floor(h / MASCOT_SHAPES.length) % MASCOT_PALETTE.length];
  const eyes = MASCOT_EYES[Math.floor(h / (MASCOT_SHAPES.length * MASCOT_PALETTE.length)) % MASCOT_EYES.length];
  return { shape, colors: [colors[0], colors[1]], eyes };
}

/** The tip of a custom colour: the root lightened toward white, close to how the palette's tips
 *  sit over their roots. */
export function tipFor(root: string): string {
  if (!HEX.test(root)) return "#ffffff";
  const k = 0.6;
  const ch = (i: number) => {
    const v = parseInt(root.slice(i, i + 2), 16);
    return Math.round(v + (255 - v) * k).toString(16).padStart(2, "0");
  };
  return `#${ch(1)}${ch(3)}${ch(5)}`;
}

/** A stored mascot, only when well formed. */
export function parseMascot(v: unknown): ThreadMascot | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const colors = Array.isArray(o.colors) ? o.colors : [];
  if (!MASCOT_SHAPES.includes(o.shape as MascotShape) || !MASCOT_EYES.includes(o.eyes as MascotEyes)) return undefined;
  if (colors.length !== 2 || !colors.every((c) => typeof c === "string" && HEX.test(c))) return undefined;
  return { shape: o.shape as MascotShape, colors: [(colors[0] as string).toLowerCase(), (colors[1] as string).toLowerCase()], eyes: o.eyes as MascotEyes };
}

/** The mascot a thread shows: the one chosen in its settings, else its default. */
export function mascotOf(id: string, settings?: ThreadSettings): ThreadMascot {
  return settings?.mascot ?? defaultMascot(id);
}

/** A different mascot at random (the "Al azar" button). */
export function randomMascot(current: ThreadMascot, rnd: () => number = Math.random): ThreadMascot {
  for (let i = 0; i < 8; i++) {
    const colors = MASCOT_PALETTE[Math.floor(rnd() * MASCOT_PALETTE.length)];
    const next: ThreadMascot = {
      shape: MASCOT_SHAPES[Math.floor(rnd() * MASCOT_SHAPES.length)],
      colors: [colors[0], colors[1]],
      eyes: MASCOT_EYES[Math.floor(rnd() * MASCOT_EYES.length)],
    };
    if (mascotKey(next) !== mascotKey(current)) return next;
  }
  return current;
}

export function mascotKey(m: ThreadMascot): string {
  return `${m.shape}|${m.colors[0]}|${m.colors[1]}|${m.eyes}`;
}
