import { SERVER_FILL_EFFECTS, type ServerFillChoice, type ServerFillEffect } from "@/lib/appearance";

/** The part of a canvas 2D context the effects draw with (a fake one in the tests). */
export type FillCanvas = Pick<
  CanvasRenderingContext2D,
  "fillStyle" | "strokeStyle" | "lineWidth" | "globalAlpha" | "fillRect" | "beginPath" | "arc" | "fill" | "stroke" | "moveTo" | "lineTo" | "closePath" | "createLinearGradient"
>;

export type Rgb = readonly [number, number, number];

export interface FillColors {
  /** The fill's colour: the theme's accent. */
  base: Rgb;
  /** The particles' brighter colour. */
  glow: Rgb;
}

export interface Frame {
  w: number;
  h: number;
  /** How full the row is, 0 to 1. */
  p: number;
  /** Seconds since the last frame. */
  dt: number;
  /** Seconds, for the waves and wobbles. */
  t: number;
  colors: FillColors;
}

interface Effect<S> {
  init: (w: number, h: number) => S;
  draw: (c: FillCanvas, f: Frame, s: S) => void;
}

const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// Each list of particles is capped: a frame that comes late must not pile up thousands of them.
const MAX_PARTICLES = 400;

interface Spark { x: number; y: number; vx: number; vy: number; life: number; dur: number; r: number }
interface Bubble { x: number; y: number; vy: number; r: number; ph: number }
interface Dot { tx: number; ty: number; x: number; y: number; ph: number }
interface Grain { c: number; y: number; vy: number }

/** A tint that brightens toward the edge, which sheds sparks that rise, arc down and fade. */
const sparks: Effect<{ ps: Spark[] }> = {
  init: () => ({ ps: [] }),
  draw(c, { w, h, p, dt, colors }, s) {
    const x = p * w;
    const g = c.createLinearGradient(0, 0, Math.max(1, x), 0);
    g.addColorStop(0, rgba(colors.base, 0.06));
    g.addColorStop(1, rgba(colors.base, 0.2));
    c.fillStyle = g;
    c.fillRect(0, 0, x, h);
    if (p > 0 && p < 1) {
      c.fillStyle = rgba(colors.glow, 0.9);
      c.fillRect(x - 1, 0, 1.5, h);
      for (let i = 0; i < 3 && s.ps.length < MAX_PARTICLES; i++) {
        s.ps.push({ x, y: rnd(2, h - 2), vx: rnd(-40, 10), vy: rnd(-35, -5), life: 1, dur: rnd(0.5, 1.1), r: rnd(0.6, 1.6) });
      }
    }
    for (const q of s.ps) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy += 20 * dt;
      q.life -= dt / q.dur;
      c.fillStyle = rgba(colors.glow, q.life);
      c.beginPath();
      c.arc(q.x, q.y, q.r, 0, Math.PI * 2);
      c.fill();
    }
    s.ps = s.ps.filter((q) => q.life > 0);
  },
};

/** A fill with a rippling edge, and bubbles that rise through it. */
const liquid: Effect<{ bs: Bubble[] }> = {
  init: () => ({ bs: [] }),
  draw(c, { w, h, p, dt, t, colors }, s) {
    const x = p * w;
    const moving = p > 0 && p < 1;
    c.beginPath();
    c.moveTo(0, 0);
    for (let y = 0; y <= h; y += 2) {
      const wob = moving ? Math.sin(y * 0.25 + t * 7) * 3 + Math.sin(y * 0.11 - t * 4) * 2 : 0;
      c.lineTo(Math.max(0, x + wob), y);
    }
    c.lineTo(0, h);
    c.closePath();
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, rgba(colors.base, 0.14));
    g.addColorStop(1, rgba(colors.base, 0.28));
    c.fillStyle = g;
    c.fill();
    if (x > 8 && Math.random() < 0.5 && s.bs.length < MAX_PARTICLES) s.bs.push({ x: rnd(4, x - 4), y: h + 2, vy: rnd(-22, -12), r: rnd(0.8, 2.2), ph: rnd(0, 6) });
    c.lineWidth = 1;
    for (const b of s.bs) {
      b.y += b.vy * dt;
      c.strokeStyle = rgba(colors.glow, Math.min(0.7, (b.y / h) * 0.9));
      c.beginPath();
      c.arc(b.x + Math.sin(t * 5 + b.ph) * 1.5, b.y, b.r, 0, Math.PI * 2);
      c.stroke();
    }
    s.bs = s.bs.filter((b) => b.y > -4 && b.x < x);
  },
};

const GRID = 4;

/** Dim dots drift over the row; as it fills, each flies to its place in a grid that is the fill. */
const swarm: Effect<{ ps: Dot[] }> = {
  init(w, h) {
    const ps: Dot[] = [];
    for (let gx = GRID / 2; gx < w; gx += GRID) for (let gy = GRID / 2; gy < h; gy += GRID) ps.push({ tx: gx, ty: gy, x: rnd(0, w), y: rnd(0, h), ph: rnd(0, 6) });
    return { ps };
  },
  draw(c, { w, p, dt, t, colors }, s) {
    const x = p * w;
    const pull = Math.min(1, dt * 7);
    for (const q of s.ps) {
      const on = q.tx < x;
      if (on) {
        q.x += (q.tx - q.x) * pull;
        q.y += (q.ty - q.y) * pull;
      } else {
        q.x += Math.sin(t * 1.3 + q.ph) * 6 * dt;
        q.y += Math.cos(t * 1.7 + q.ph) * 6 * dt;
      }
      const placed = Math.abs(q.x - q.tx) + Math.abs(q.y - q.ty) < 1;
      c.fillStyle = on ? (placed ? rgba(colors.base, 0.55) : rgba(colors.glow, 0.9)) : rgba(colors.glow, 0.13);
      c.fillRect(q.x - 0.75, q.y - 0.75, 1.5, 1.5);
    }
  },
};

const GRAIN = 3;

/** Grains fall from the top and pile up, column by column, until the row is full. */
const sand: Effect<{ pile: Float32Array; gs: Grain[] }> = {
  init: (w) => ({ pile: new Float32Array(Math.ceil(w / GRAIN)), gs: [] }),
  draw(c, { w, h, p, dt, colors }, s) {
    const x = p * w;
    const cols = s.pile.length;
    for (let i = 0; i < cols && s.gs.length < MAX_PARTICLES; i++) {
      if (i * GRAIN < x + 6 && s.pile[i] < h && Math.random() < 0.35) s.gs.push({ c: i, y: -GRAIN, vy: rnd(20, 60) });
    }
    // Columns the fill has passed are topped up at the end, so a full row is full.
    if (p >= 1) s.pile.fill(h);
    const falling: Grain[] = [];
    for (const g of s.gs) {
      g.vy += 500 * dt;
      g.y += g.vy * dt;
      if (g.y >= h - s.pile[g.c] - GRAIN) s.pile[g.c] = Math.min(h, s.pile[g.c] + 2.4);
      else falling.push(g);
    }
    s.gs = falling;
    for (let i = 0; i < cols; i++) {
      const ph = s.pile[i];
      if (!ph) continue;
      c.fillStyle = rgba(colors.base, 0.24);
      c.fillRect(i * GRAIN, h - ph, GRAIN, ph);
      c.fillStyle = rgba(colors.glow, 0.55);
      c.fillRect(i * GRAIN, h - ph, GRAIN, 1);
    }
    c.fillStyle = rgba(colors.glow, 0.95);
    for (const g of s.gs) c.fillRect(g.c * GRAIN + 0.5, g.y, 2, 2);
  },
};

/** With Reduce motion: the fill alone, no particles. */
const plain: Effect<null> = {
  init: () => null,
  draw(c, { w, h, p, colors }) {
    c.fillStyle = rgba(colors.base, 0.2);
    c.fillRect(0, 0, p * w, h);
  },
};

/** One fill of a row: an effect with its particles. */
export interface FillRun {
  draw: (c: FillCanvas, f: Frame) => void;
}

function run<S>(e: Effect<S>, w: number, h: number): FillRun {
  const state = e.init(w, h);
  return { draw: (c, f) => e.draw(c, f, state) };
}

export function startFill(effect: ServerFillEffect | "plain", w: number, h: number): FillRun {
  switch (effect) {
    case "sparks": return run(sparks, w, h);
    case "liquid": return run(liquid, w, h);
    case "swarm": return run(swarm, w, h);
    case "sand": return run(sand, w, h);
    default: return run(plain, w, h);
  }
}

/** The effect one start uses: "random" picks one each time. Null for "off". */
export function pickEffect(choice: ServerFillChoice, random = Math.random): ServerFillEffect | null {
  if (choice === "off") return null;
  if (choice === "random") return SERVER_FILL_EFFECTS[Math.floor(random() * SERVER_FILL_EFFECTS.length)] ?? "swarm";
  return choice;
}

/**
 * How full a starting server's row is after `seconds`. Nothing says how far a start has got, so
 * it moves quickly at first and slows as it nears 90%, never reaching the end on its own: the
 * row only fills up when the server answers.
 */
export function startProgress(seconds: number, pace = 4): number {
  return 0.9 * (1 - Math.exp(-Math.max(0, seconds) / pace));
}

// The rows filling now, by server name: how to make each one fill up, and when that's done.
const finishers = new Map<string, () => Promise<void>>();

/** A row's fill says how to finish it; returns how to take that back. */
export function registerFill(name: string, finish: () => Promise<void>): () => void {
  finishers.set(name, finish);
  return () => {
    if (finishers.get(name) === finish) finishers.delete(name);
  };
}

/** The longest a server's page waits for its row to fill up. */
const FINISH_WAIT_MS = 1500;

/**
 * Fills a starting server's row up and resolves once it's full, so the page opens over a finished
 * fill instead of cutting it off halfway. At once when no fill runs for it (the setting is off,
 * the row isn't on screen), and never later than FINISH_WAIT_MS.
 */
export function finishFill(name: string): Promise<void> {
  const finish = finishers.get(name);
  if (!finish) return Promise.resolve();
  return Promise.race([finish(), new Promise<void>((r) => setTimeout(r, FINISH_WAIT_MS))]);
}

/** "#4a8fe4" or "rgb(74, 143, 228)" → [74, 143, 228]; null when it can't be read. */
export function parseColor(value: string): Rgb | null {
  const v = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

const FALLBACK_ACCENT: Rgb = [74, 143, 228];

/** The fill's colours from the theme: its accent, brightened for particles on a dark page and
 *  kept as it is on a light one, where a paler colour would vanish. */
export function fillColors(accent: string, page: string): FillColors {
  const base = parseColor(accent) ?? FALLBACK_ACCENT;
  const bg = parseColor(page);
  const dark = !bg || bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 < 128;
  const lift = (v: number) => Math.round(v + (255 - v) * 0.45);
  return { base, glow: dark ? [lift(base[0]), lift(base[1]), lift(base[2])] : base };
}
