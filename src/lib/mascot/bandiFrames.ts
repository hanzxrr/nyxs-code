import type { MascotMood } from "@/lib/mascotMood";

/**
 * Bandi, the Nyxs mascot: a pixel-art raccoon drawn as rectangles on a grid of cells. Every
 * animation is 43 frames at 12 fps, stepped (no tweening), and stands on the ground line at
 * y = 21. Each frame is worked out from its index, so nothing here holds state.
 */

/** A cell rectangle: x, y, width, height (in cells), colour and opacity. */
export type BandiRect = readonly [number, number, number, number, string, number];

/** The grid every frame is drawn on, in cells. The ground (the composer's top edge) is y = 21. */
export const BANDI_VIEW = { x: -8, y: -12, w: 52, h: 34 } as const;
export const BANDI_FPS = 12;
export const BANDI_FRAMES = 43;

const G = "#9AA1AA", GS = "#747B85", DK = "#2D3036", DKS = "#1F2226", W = "#FFFFFF", K = "#111111";
const CR = "#EEE9E1", BE = "#B9BEC5", SH = "#BFC4CA", PAW = "#5E646C", LAP = "#8B8B8B";
const OR = "#F2A541", GREEN = "#3FA66B", RED = "#E5484D", BLUE = "#2A78D6", YEL = "#FFC93C", DOT = "#8A93A0";
const INK = "#4A5060", PAPER = "#F6F1E3", LINE = "#C9C1AE", CAP_RED = "#D64545", CAP = "#E9DFCB", ZB = "#9BAAD4";

type Draw = (x: number, y: number, w: number, h: number, c: string, a?: number) => void;
type Glyph = readonly string[];

const EX: Glyph = ["11", "11", "11", "11", "..", "11"];
const Q: Glyph = [".111.", "1...1", "...1.", "..1..", ".....", "..1.."];
const CHECK: Glyph = [".....1", "....11", "1..11.", "1111..", ".11..."];
const SPARK: Glyph = [".1.", "111", ".1."];
const RING: Glyph = [".111.", "1...1", "1...1", "1...1", ".111."];
const ARROW: Glyph = ["1...", "11..", "111.", "1111", ".11."];
const Z4: Glyph = ["1111", "..1.", ".1..", "1111"];
const Z5: Glyph = ["11111", "...1.", "..1..", ".1...", "11111"];
const Z6: Glyph = ["111111", "....1.", "...1..", "..1...", ".1....", "111111"];
const MOON: Glyph = ["..111..", ".11....", "11.....", "11.....", "11.....", ".11....", "..111.."];

type Box = readonly [number, number, number, number];
const ARMS: Record<"L" | "R", Record<string, readonly Box[]>> = {
  L: { out: [[6, 11, 4, 3]], up: [[7, 6, 3, 5]], low: [[7, 13, 3, 3]], hold: [[9, 13, 4, 3]], cover: [[9, 8, 5, 3]], none: [] },
  R: {
    out: [[26, 11, 4, 3]], up: [[26, 6, 3, 5]], tilt: [[26, 8, 2, 3], [28, 5, 2, 4]], low: [[26, 13, 3, 3]], hold: [[23, 13, 4, 3]],
    cover: [[21, 8, 5, 3]], head: [[26, 6, 2, 5], [24, 3, 3, 3]], head2: [[26, 6, 2, 5], [23, 4, 3, 3]], none: [],
  },
};

type Eye = "open" | "wide" | "half" | "happy" | "shut";
interface Pose {
  dx?: number;
  dy?: number;
  /** Crouched one cell, legs shorter. */
  sq?: boolean;
  eyes?: Eye | readonly [Eye, Eye];
  px?: number;
  py?: number;
  mouth?: boolean;
  blush?: boolean;
  tail?: number;
  armL?: string;
  armR?: string;
  legR?: number;
}

/** Linear value between [frame, value] keys, held at both ends. */
function key(t: number, keys: readonly (readonly [number, number])[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [a, va] = keys[i], [b, vb] = keys[i + 1];
    if (t < b) return va + ((vb - va) * (t - a)) / (b - a);
  }
  return keys[keys.length - 1][1];
}

function painter(out: BandiRect[]) {
  const r: Draw = (x, y, w, h, c, a = 1) => { if (a > 0) out.push([x, y, w, h, c, Math.min(1, a)]); };
  const glyph = (rows: Glyph, x: number, y: number, c: string, a = 1) =>
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === "1") r(x + i, y + j, 1, 1, c, a); }));
  const tail = (p: number, x: number, y: number) => {
    r(26 + x, 16 + y, 2, 2, G); r(28 + x, 15 + y, 2, 2, DK);
    if (p === 0) { r(30 + x, 14 + y, 2, 2, G); r(32 + x, 12 + y, 2, 2, DK); }
    if (p === 1) { r(30 + x, 15 + y, 2, 2, G); r(32 + x, 15 + y, 2, 2, DK); }
    if (p === 2) { r(30 + x, 13 + y, 2, 2, G); r(31 + x, 11 + y, 2, 2, DK); }
    if (p === 3) { r(30 + x, 12 + y, 2, 2, G); r(30 + x, 9 + y, 2, 3, DK); }
  };
  /** Bandi from the front. */
  const bandi = (o: Pose = {}) => {
    const x = o.dx ?? 0, s = o.sq ? 1 : 0, y = (o.dy ?? 0) + s;
    tail(o.tail ?? 0, x, o.dy ?? 0);
    r(12 + x, 3 + y, 3, 2, G); r(21 + x, 3 + y, 3, 2, G); r(13 + x, 4 + y, 1, 1, DK); r(22 + x, 4 + y, 1, 1, DK);
    r(10 + x, 5 + y, 16, 12, G); r(10 + x, 7 + y, 16, 3, DK);
    const px = o.px ?? 1, py = o.py ?? 1;
    ([13 + x, 21 + x] as const).forEach((ex, i) => {
      const e: Eye = Array.isArray(o.eyes) ? o.eyes[i] : ((o.eyes as Eye | undefined) ?? "open");
      if (e === "open") { r(ex, 8 + y, 2, 2, W); r(ex + px, 8 + y + py, 1, 1, K); }
      else if (e === "wide") { r(ex, 8 + y, 2, 2, W); r(ex + (i ? 0 : 1), 8 + y, 1, 1, K); }
      else if (e === "half") { r(ex, 9 + y, 2, 1, W); r(ex + px, 9 + y, 1, 1, K); }
      else if (e === "happy") {
        if (i === 0) { r(ex, 9 + y, 1, 1, W); r(ex + 1, 8 + y, 1, 1, W); }
        else { r(ex, 8 + y, 1, 1, W); r(ex + 1, 9 + y, 1, 1, W); }
      } else r(ex, 9 + y, 2, 1, SH);
    });
    r(16 + x, 11 + y, 4, 2, CR); r(17 + x, 11 + y, 2, 1, DK);
    if (o.mouth) r(17 + x, 12 + y, 2, 1, "#7A3B3B");
    if (o.blush) { r(11 + x, 11 + y, 2, 1, "#F29BAA"); r(23 + x, 11 + y, 2, 1, "#F29BAA"); }
    r(13 + x, 13 + y, 10, 4, BE);
    const lr = o.legR ?? 0;
    r(13 + x, 17 + y, 3, 4 - s, G); r(20 + x, 17 + y, 3, 4 - s - lr, G);
    for (const [side, name] of [["L", o.armL ?? "out"], ["R", o.armR ?? "out"]] as const)
      for (const [a, b, w, h] of ARMS[side][name]) r(a + x, b + y, w, h, G);
  };
  return { r, glyph, tail, bandi };
}

type P = ReturnType<typeof painter>;
const blink = (t: number, at: number[]): Eye => (at.includes(t) ? "shut" : "open");

const CONFETTI = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cols = [RED, BLUE, GREEN, YEL, "#B467D6", OR];
  return Array.from({ length: 16 }, (_, i) => ({ x: Math.floor(rnd() * 42), y0: -12 - Math.floor(rnd() * 14), c: cols[i % cols.length], v: 1 + Math.floor(rnd() * 2) }));
})();

function mini({ r }: P, x: number, y: number, c: string) {
  r(x, y, 1, 1, G); r(x + 4, y, 1, 1, G); r(x + 1, y, 3, 1, c); r(x, y + 1, 5, 4, G); r(x, y + 2, 5, 1, DK);
  r(x + 1, y + 2, 1, 1, W); r(x + 3, y + 2, 1, 1, W); r(x + 2, y + 4, 1, 1, CR);
}

/** Typing at a laptop: the choreography of a classic desk-pet laptop loop, drawn facing right
 *  and mirrored around Bandi's middle so the laptop sits on its left. */
function laptop(t: number, out: BandiRect[]) {
  const raw: BandiRect[] = [];
  const r: Draw = (x, y, w, h, c) => raw.push([x, y, w, h, c, 1]);
  const front = (o: { sq?: boolean; wink?: boolean; armR?: Box | null } = {}) => {
    const d = o.sq ? 1 : 0;
    // Drawn on the left so that, mirrored, the tail is on the right as in every other mood.
    r(8, 16, 2, 2, G); r(6, 15, 2, 2, DK); r(4, 14, 2, 2, G); r(2, 12, 2, 2, DK);
    r(12, 3 + d, 3, 2, G); r(21, 3 + d, 3, 2, G); r(13, 4 + d, 1, 1, DK); r(22, 4 + d, 1, 1, DK);
    r(10, 5 + d, 16, 12, G); r(10, 7 + d, 16, 3, DK);
    if (o.wink) r(13, 9 + d, 2, 1, SH); else { r(13, 8 + d, 2, 2, W); r(14, 9 + d, 1, 1, K); }
    r(21, 8 + d, 2, 2, W); r(22, 9 + d, 1, 1, K);
    r(16, 11 + d, 4, 2, CR); r(17, 11 + d, 2, 1, DK); r(13, 13 + d, 10, 4, BE);
    r(6, 11 + d, 4, 3, G);
    const a = o.armR === undefined ? ([26, 11 + d, 4, 3] as Box) : o.armR;
    if (a) r(a[0], a[1], a[2], a[3], G);
    r(13, 17 + d, 3, 4 - d, G); r(20, 17 + d, 3, 4 - d, G);
  };
  const three = (arm: number, d = 0) => {
    r(7, 15 + d, 3, 2, G); r(5, 14 + d, 2, 2, DK); r(3, 13 + d, 2, 2, G); r(1, 11 + d, 2, 2, DK);
    r(14, 3 + d, 3, 2, GS); r(21, 3 + d, 3, 2, G); r(15, 4 + d, 1, 1, DKS); r(22, 4 + d, 1, 1, DK);
    r(10, 5 + d, 3, 12, GS); r(13, 5 + d, 13, 12, G); r(10, 7 + d, 3, 3, DKS); r(13, 7 + d, 13, 3, DK);
    r(17, 8 + d, 2, 2, W); r(18, 9 + d, 1, 1, K); r(22, 8 + d, 2, 2, W); r(23, 9 + d, 1, 1, K);
    r(24, 11 + d, 3, 2, CR); r(26, 11 + d, 1, 1, DK); r(16, 13 + d, 8, 4, BE);
    r(14, 17 + d, 3, 4, GS); r(21, 17 + d, 3, 4, G);
    r(26, 13 + d, 2, 2, G);
    if (arm === 0) { r(28, 15 + d, 2, 2, G); r(30, 17 + d, 2, 2, PAW); }
    if (arm === 1) { r(28, 14 + d, 2, 2, G); r(30, 15 + d, 2, 2, PAW); }
    if (arm === 2) { r(28, 15 + d, 2, 2, G); r(31, 17 + d, 2, 2, PAW); }
  };
  const turn = () => {
    const d = -1;
    r(8, 15 + d, 2, 2, G); r(6, 14 + d, 2, 2, DK);
    r(13, 3 + d, 3, 2, G); r(21, 3 + d, 3, 2, G);
    r(11, 5 + d, 2, 12, GS); r(13, 5 + d, 12, 12, G); r(11, 7 + d, 2, 3, DKS); r(13, 7 + d, 12, 3, DK);
    r(15, 8 + d, 2, 2, W); r(16, 9 + d, 1, 1, K); r(21, 8 + d, 2, 2, W); r(22, 9 + d, 1, 1, K);
    r(18, 11 + d, 3, 2, CR); r(19, 11 + d, 1, 1, DK); r(15, 13 + d, 8, 4, BE);
    r(14, 17 + d, 3, 4, GS); r(20, 17 + d, 3, 4, G);
  };
  const ground = (s: "open" | "half") => {
    r(31, 20, 7, 1, LAP);
    const steps = s === "open" ? [[38, 19], [39, 18], [40, 17], [41, 16]] : [[38, 19], [39, 19], [40, 18], [41, 18]];
    for (const [x, y] of steps) r(x, y, 1, 1, LAP);
  };
  if (t < 4) front();
  else if (t < 9) front({ sq: true, wink: true, armR: [26, 14, 2, 2] });
  else if (t < 10) { front({ armR: [26, 10, 4, 3] }); r(26, 8, 6, 2, LAP); }
  else if (t < 12) { front({ armR: [26, 10, 4, 3] }); r(26, 9, 6, 1, LAP); r(31, 3, 1, 6, LAP); }
  else if (t < 13) { front(); r(30, 12, 8, 2, LAP); }
  else if (t < 14) { front({ armR: [26, 13, 4, 2] }); ground("open"); }
  else if (t < 15) { front(); ground("half"); }
  else if (t < 16) { turn(); ground("open"); }
  else if (t < 17) { three(1, -1); ground("open"); }
  else if (t < 35) { three((t - 17) % 3); ground("open"); }
  else if (t < 36) { turn(); ground("half"); }
  else if (t < 37) { front({ armR: [26, 11, 4, 3] }); r(30, 12, 8, 2, LAP); }
  else if (t < 40) front({ armR: [26, 12, 2, 2] });
  else front();
  for (const [x, y, w, h, c] of raw) out.push([36 - x - w, y, w, h, c, 1]);
}

function sleep({ r, glyph, bandi }: P, t: number) {
  const eye: Eye = t <= 9 || t >= 39 ? "open" : t <= 11 || (t >= 37 && t <= 38) ? "half" : "shut";
  bandi({ eyes: eye, tail: t >= 16 && t <= 35 ? t % 3 : 0 });
  // Moonlight from the right leaves the left side in shadow.
  const sh = key(t, [[13, 0], [24, 0.32], [34, 0.32], [38, 0]]);
  r(10, 5, 3, 12, DKS, sh); r(6, 11, 4, 3, DKS, sh); r(13, 17, 3, 4, DKS, sh);
  // A striped nightcap fades in while it slides down two cells, and lifts off at the end.
  const ca = key(t, [[13, 0], [21, 1], [36, 1], [39, 0]]), cy = Math.round(key(t, [[13, -2], [24, 0], [36, 0], [39, -2]]));
  r(13, 3 + cy, 10, 2, CAP_RED, ca); r(14, 1 + cy, 8, 2, CAP, ca); r(15, -1 + cy, 6, 2, CAP_RED, ca);
  r(16, -3 + cy, 5, 2, CAP, ca); r(19, -5 + cy, 3, 2, CAP_RED, ca); r(22, -6 + cy, 2, 2, CAP, ca);
  const ma = key(t, [[13, 0], [22, 1], [36, 1], [39, 0]]);
  glyph(MOON, 37, -6, YEL, ma);
  glyph(Z4, 34, -7 + Math.round(key(t, [[16, 0], [27, -3]])), ZB, key(t, [[16, 0], [19, 1], [24, 1], [27, 0]]) * ma);
  glyph(Z4, 28, 1, DK, key(t, [[24, 0], [28, 1], [34, 1], [37, 0]]));
  glyph(Z5, 30, -5, DK, key(t, [[27, 0], [31, 1], [36, 1], [38, 0]]));
  glyph(Z6, 32, -11, DK, key(t, [[30, 0], [34, 1], [37, 1], [39, 0]]));
}

type Anim = (p: P, t: number) => void;

const ANIMS: Record<Exclude<MascotMood, "intro" | "code" | "sleep">, Anim> = {
  wave: ({ glyph, bandi }, t) => {
    const w = t >= 6 && t <= 30;
    bandi({ armR: w ? (Math.floor((t - 6) / 2) % 2 ? "tilt" : "up") : "out", eyes: w && t >= 8 ? "happy" : blink(t, [38]), dy: t === 10 || t === 22 ? -1 : 0, tail: w ? (t % 4 < 2 ? 0 : 2) : 0 });
    glyph(SPARK, 31, 1, YEL, w && t >= 8 && t % 4 < 2 ? 1 : 0);
  },
  rest: ({ bandi }, t) => bandi({ eyes: blink(t, [14, 36]), px: t >= 18 && t <= 26 ? 0 : 1, tail: Math.floor(t / 11) % 2, sq: t >= 40 }),
  think: ({ r, bandi }, t) => {
    const th = t >= 5 && t <= 36;
    bandi({ armR: th ? (Math.floor(t / 3) % 2 ? "head" : "head2") : "out", eyes: th ? "open" : blink(t, [40]), py: th ? 0 : 1, tail: Math.floor(t / 8) % 2 });
    if (th && t >= 8) {
      const p = (t - 8) % 12;
      r(29, 1, 2, 2, DOT);
      if (p >= 4) r(32, -2, 2, 2, DOT);
      if (p >= 8) r(35, -6, 3, 3, DOT);
    }
  },
  search: ({ r, glyph, bandi }, t) => {
    const spots = [[31, 3], [33, 5], [31, 7], [29, 5]], found = t >= 28 && t <= 38;
    const [mx, my] = t < 28 ? spots[Math.floor(t / 4) % 4] : [31, 3];
    bandi({ eyes: found && t >= 30 ? "happy" : "open", py: 0, tail: found ? 2 : Math.floor(t / 6) % 2 });
    r(mx + 1, my + 1, 3, 3, "#CFE3FF"); glyph(RING, mx, my, INK); r(mx, my + 5, 1, 1, INK); r(mx - 1, my + 6, 1, 1, INK);
    if (found) r(mx + 2, my + 2, 1, 1, OR);
    glyph(SPARK, 36, 0, YEL, found && t >= 30 && t % 4 < 2 ? 1 : 0);
  },
  celebrate: ({ r, glyph, bandi }, t) => {
    const jump: Record<number, number> = { 10: -2, 11: -4, 12: -5, 13: -4, 14: -2, 16: -2, 17: -4, 18: -5, 19: -4, 20: -2 };
    const up = t >= 10 && t <= 30;
    bandi({ dy: jump[t] ?? 0, sq: [7, 8, 9, 15, 21].includes(t), armL: up ? "up" : "out", armR: up ? "up" : "out", eyes: t >= 10 && t <= 36 ? "happy" : "open", mouth: t >= 10 && t <= 21, tail: up ? 2 : 0 });
    if (t >= 10 && t <= 34) for (const c of CONFETTI) { const y = c.y0 + (t - 10) * c.v; if (y >= -12 && y < 21) r(c.x, y, 1, 1, c.c); }
    glyph(CHECK, 35, -10, GREEN, t >= 12 && t <= 34 ? (t === 12 ? 0.5 : 1) : 0);
  },
  surprised: ({ r, glyph, bandi }, t) => {
    const jump: Record<number, number> = { 6: -3, 7: -2, 8: -1 }, sp = t >= 6 && t <= 30;
    bandi({ dy: jump[t] ?? 0, sq: t === 9, armL: sp && t <= 12 ? "up" : "out", armR: sp && t <= 12 ? "up" : "out", eyes: sp ? (t === 26 || t === 28 ? "shut" : "wide") : "open", mouth: sp && t <= 24, tail: sp ? 3 : 0 });
    glyph(EX, 17, -8, YEL, t >= 6 && t <= 14 ? 1 : 0);
    if (t >= 12 && t <= 20) r(8, 4 + Math.floor((t - 12) / 2), 1, 2, "#7FB8FF");
  },
  sad: ({ glyph, bandi }, t) => {
    const al = t >= 6 && t <= 30, sl = t >= 31 && t <= 36;
    bandi({ dx: al && t <= 24 ? (t % 2 ? 1 : -1) : 0, sq: sl, armL: al ? "up" : sl ? "low" : "out", armR: al ? "up" : sl ? "low" : "out", eyes: al ? "wide" : sl ? "half" : "open", mouth: al, tail: al ? 3 : sl ? 1 : 0 });
    glyph(EX, 17, -9, RED, al && t % 6 < 4 ? 1 : 0);
  },
  shy: ({ bandi }, t) => {
    const cover = (t >= 6 && t <= 20) || (t >= 29 && t <= 34), peek = t >= 21 && t <= 28;
    bandi({ armL: cover ? "cover" : peek ? "low" : "out", armR: cover || peek ? "cover" : "out", eyes: t >= 35 ? "happy" : peek ? ["open", "shut"] : "open", blush: t >= 10 && t <= 40 });
  },
  commit: ({ r, glyph, bandi }, t) => {
    const up = t >= 10 && t <= 14, low = t >= 15 && t <= 18;
    bandi({ armL: up ? "up" : low ? "hold" : "out", armR: up ? "up" : low ? "hold" : "out", eyes: t >= 13 && t <= 34 ? "happy" : "open", py: t >= 3 && t <= 12 ? 0 : 1, tail: t >= 20 && t <= 34 ? (t % 4 < 2 ? 0 : 2) : 0 });
    const cy = t >= 6 && t <= 12 ? Math.min(0, -12 + 2 * (t - 6)) : t >= 13 && t <= 14 ? 0 : low ? [4, 8, 11, 13][t - 15] : null;
    if (cy !== null) { r(17, cy, 3, 3, OR); r(18, cy + 1, 1, 1, W); }
    glyph(SPARK, 17, 13, YEL, t >= 19 && t <= 21 ? 1 : 0);
    glyph(CHECK, 30, -7, GREEN, t >= 20 && t <= 34 ? 1 : 0);
  },
  waiting: ({ glyph, bandi }, t) => {
    bandi({ armL: "low", armR: "low", eyes: blink(t, [20, 21]), legR: t % 6 < 2 ? 1 : 0, tail: t % 12 < 6 ? 0 : 1 });
    glyph(Q, 16, -9 + (Math.floor(t / 6) % 2 ? -1 : 0), BLUE);
  },
  review: ({ r, glyph, bandi }, t) => {
    const ok = t >= 34 && t <= 40;
    bandi({ armL: "hold", armR: "hold", eyes: ok ? "happy" : "open", px: Math.floor(t / 4) % 2, tail: Math.floor(t / 10) % 2 });
    r(13, 12, 10, 8, PAPER); r(13, 12, 10, 1, "#E4DCC8");
    if (!ok) r(14, 14 + 2 * (Math.floor(t / 8) % 3), 8, 1, "#FFE9A8");
    r(15, 14, 4, 1, "#D64584"); r(20, 14, 1, 1, DOT); r(15, 16, 6, 1, BLUE); r(16, 18, 3, 1, GREEN); r(20, 18, 2, 1, DOT);
    glyph(CHECK, 28, 3, GREEN, ok ? 1 : 0);
  },
  browser: ({ r, glyph, bandi }, t) => {
    const point = t >= 18 && t <= 30, clicked = t >= 26;
    bandi({ armR: point ? "tilt" : "out", eyes: clicked && t <= 36 ? "happy" : "open", py: 0, tail: Math.floor(t / 7) % 2 });
    r(29, -7, 14, 12, INK); r(30, -5, 12, 9, W); r(30, -6, 1, 1, RED); r(32, -6, 1, 1, YEL); r(34, -6, 1, 1, GREEN);
    if (!clicked) {
      const scroll = Math.min(8, Math.floor(t / 3));
      ([[8, "#C9CED6"], [6, "#DADDE2"], [9, "#C9CED6"], [5, "#DADDE2"], [7, "#C9CED6"]] as const).forEach(([w, c], i) => {
        const y = -4 + (((i * 2 - scroll) % 10) + 10) % 10;
        if (y <= 3) r(31, y, w, 1, c);
      });
      r(32, 2, 6, 1, BLUE);
    } else { r(30, -5, 12, 3, "#CFE3FF"); r(31, -1, 8, 1, "#C9CED6"); r(31, 1, 6, 1, "#DADDE2"); }
    const cx = t < 20 ? 37 : t < 25 ? 37 - (t - 20) : 32, cy = t < 20 ? 3 : t < 25 ? 3 - Math.floor((t - 20) / 2) : 1;
    glyph(ARROW, cx, cy, DK, t >= 16 && t <= 30 ? 1 : 0);
    glyph(SPARK, 33, 0, YEL, t >= 26 && t <= 28 ? 1 : 0);
  },
  plan: ({ r, bandi }, t) => {
    const done = (k: number) => t >= 10 + 10 * k, act = Math.min(2, Math.floor((t - 4) / 10)), hop = [10, 20, 30].includes(t);
    bandi({ armL: "hold", armR: "hold", eyes: hop || t === 11 || t === 21 || (t >= 31 && t <= 38) ? "happy" : "open", px: Math.floor(t / 3) % 2, dy: hop ? -1 : 0, tail: Math.floor(t / 9) % 2 });
    const y0 = hop ? -1 : 0;
    r(13, 11 + y0, 10, 10, "#B8875A"); r(14, 12 + y0, 8, 8, PAPER); r(16, 10 + y0, 4, 2, PAW);
    [13, 15, 17].forEach((y, k) => { r(15, y + y0, 1, 1, done(k) ? GREEN : DOT); r(17, y + y0, 4, 1, done(k) ? "#DDD6C4" : LINE); });
    if (t >= 4 && t < 34) {
      const ry = [13, 15, 17][act] + y0, tx = 17 + ((t - 4) % 4);
      r(tx, ry, 1, 1, DK); r(tx + 1, ry - 1, 1, 1, YEL); r(tx + 2, ry - 2, 1, 1, YEL); r(tx + 3, ry - 3, 1, 1, "#F29BAA");
    }
  },
  orchestrate: (p, t) => {
    const { r, bandi } = p, beat = Math.floor(t / 3) % 2, conducting = t >= 4 && t <= 36;
    bandi({ armR: conducting ? (beat ? "tilt" : "up") : "out", eyes: t >= 8 && t <= 36 ? "happy" : "open", tail: beat ? 0 : 2 });
    if (conducting) {
      if (beat) { r(30, 4, 1, 1, "#6B4F2A"); r(31, 3, 1, 1, "#6B4F2A"); }
      else r(29, 3, 1, 3, "#6B4F2A");
    }
    ([[31, -1, BLUE, 6], [37, -1, GREEN, 10], [34, -9, "#B467D6", 14]] as const).forEach(([x, y, c, from], i) => {
      if (t >= from && t <= 38) mini(p, x, y + ((t + i * 2) % 6 < 3 ? 0 : -1), c);
    });
  },
  voice: ({ r, bandi }, t) => {
    const talk = t >= 4 && t <= 20, listen = t >= 22 && t <= 38, nod = listen && t % 8 < 2 ? 1 : 0;
    bandi({ mouth: talk && t % 4 < 2, dy: nod, eyes: listen && t >= 30 ? "happy" : blink(t, [21]), tail: Math.floor(t / 8) % 2 });
    r(11, 2 + nod, 14, 1, DK); r(10, 3 + nod, 1, 3, DK); r(25, 3 + nod, 1, 3, DK);
    r(8, 7 + nod, 2, 4, "#3A3F47"); r(26, 7 + nod, 2, 4, "#3A3F47");
    r(25, 11 + nod, 1, 1, DK); r(23, 12 + nod, 2, 1, DK); r(21, 12 + nod, 2, 1, PAW);
    const big = t % 4 < 2;
    if (talk) (big ? [3, 5, 3] : [2, 4, 2]).forEach((h, i) => r(31 + 2 * i, 11 - Math.floor(h / 2), 1, h, "#2BB3A3"));
    if (listen) (big ? [2, 4, 2] : [3, 5, 3]).forEach((h, i) => r(1 + 2 * i, 11 - Math.floor(h / 2), 1, h, BLUE));
  },
  compact: ({ r, glyph, bandi }, t) => {
    const h = t < 8 ? 14 : t < 12 ? 11 : t < 16 ? 8 : t < 20 ? 6 : 4, squash = [8, 12, 16, 20].includes(t), up = t >= 6 && t <= 28;
    bandi({ sq: squash, armL: up ? "up" : "out", armR: up ? "up" : "out", eyes: squash ? "shut" : t >= 25 && t <= 30 ? "happy" : "open", py: 0, tail: Math.floor(t / 7) % 2 });
    const top = 3 + (squash ? 1 : 0) - h, a = t >= 34 ? Math.max(0, 1 - (t - 34) / 3) : 1;
    if (t < 24) for (let i = 0; i < h; i++) r(13, top + i, 10, 1, i % 2 ? "#E4DCC8" : PAPER, a);
    else r(14, top, 8, h, BLUE, a);
    glyph(SPARK, 25, -3, YEL, t >= 24 && t <= 27 ? 1 : 0);
    if (t >= 30 && t <= 38) r(9, 4 + Math.floor((t - 30) / 2), 1, 2, "#7FB8FF");
  },
  video: ({ r, glyph, bandi }, t) => {
    const clap = t === 10 || t === 30, open = !clap && !(t >= 11 && t <= 14) && !(t >= 31 && t <= 34), y0 = clap ? 1 : 0;
    bandi({ eyes: clap ? "shut" : t >= 11 && t <= 20 ? "happy" : "open", dy: y0, tail: Math.floor(t / 8) % 2 });
    r(28, 12 + y0, 11, 8, DK); r(29, 14 + y0, 7, 1, W); r(29, 16 + y0, 5, 1, W); r(29, 18 + y0, 6, 1, DOT);
    if (open) ([[28, 10, 3], [31, 9, 3], [34, 8, 3], [37, 7, 2]] as const).forEach(([x, y, w], i) => r(x, y + y0, w, 2, i % 2 ? W : DK));
    else for (let i = 0; i < 6; i++) r(28 + 2 * i, 10 + y0, i === 5 ? 1 : 2, 2, i % 2 ? W : DK);
    if (clap) { glyph(SPARK, 24, 7, YEL); glyph(SPARK, 40, 6, YEL); }
    r(36, -8, 3, 3, RED, t >= 12 && t % 6 < 4 ? 1 : 0);
  },
};

/** The frames a mood keeps looping once it has played through: the laptop keeps typing and
 *  the nap keeps snoring instead of starting over (which would wake it up every few seconds). */
export const BANDI_LOOP: Partial<Record<MascotMood, readonly [number, number]>> = { code: [17, 34], sleep: [24, 35] };

/** Which of the 43 frames to show `tick` frames after a mood started. */
export function bandiFrameIndex(mood: MascotMood, tick: number): number {
  if (tick < BANDI_FRAMES) return tick;
  const loop = BANDI_LOOP[mood];
  return loop ? loop[0] + ((tick - BANDI_FRAMES) % (loop[1] - loop[0] + 1)) : tick % BANDI_FRAMES;
}

/** The rectangles of one frame of `mood`, back to front. A new session's intro is the whole
 *  laptop routine once (out, typing, packed away); while coding it keeps typing. */
export function bandiFrame(mood: MascotMood, frame: number): BandiRect[] {
  const out: BandiRect[] = [];
  if (mood === "code" || mood === "intro") laptop(frame, out);
  else if (mood === "sleep") sleep(painter(out), frame);
  else ANIMS[mood](painter(out), frame);
  return out;
}
