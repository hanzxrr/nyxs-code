// Hand-painted looking textures, drawn in code and tileable. Each is made once per colour and size.
import * as THREE from "three";
import { lerp, rnd, rnd1 } from "./math";
import { shade } from "./puppet";

/** `tiles` are glazed floor and wall tiles (a kitchen, a bathroom); `roof` is a roof's clay tiles. */
export type Paint = "grass" | "dirt" | "sand" | "snow" | "cobble" | "brick" | "stone" | "planks" | "plaster" | "tiles" | "roof" | "water" | "carpet" | "wood" | "asphalt" | "leaves";

const SIZE = 512;
type Ctx = CanvasRenderingContext2D;

/** Draws a blob and its copies over the edges, so the texture repeats without a seam. */
function wrap(c: Ctx, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
  for (const dx of [-SIZE, 0, SIZE]) {
    for (const dy of [-SIZE, 0, SIZE]) {
      if (x + dx > -r && x + dx < SIZE + r && y + dy > -r && y + dy < SIZE + r) draw(x + dx, y + dy);
    }
  }
}

/** Cloudy patches with soft edges: what makes a flat colour look painted. */
function blotches(c: Ctx, seed: string, n: number, size: [number, number], color: string, alpha: number) {
  for (let i = 0; i < n; i++) {
    const r = lerp(size[0], size[1], rnd(seed, "r", i));
    const soft = r > 12;
    const strength = alpha * (0.4 + 0.6 * rnd(seed, "a", i));
    wrap(c, rnd(seed, "x", i) * SIZE, rnd(seed, "y", i) * SIZE, r * 1.7, (x, y) => {
      c.save();
      c.translate(x, y);
      c.rotate(rnd(seed, "t", i) * 3);
      c.scale(0.9 + 0.7 * rnd(seed, "e", i), 0.75);
      c.globalAlpha = strength;
      if (soft) {
        const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, color);
        g.addColorStop(0.5, `${color}b0`);
        g.addColorStop(1, `${color}00`);
        c.fillStyle = g;
      } else c.fillStyle = color;
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.fill();
      c.restore();
    });
  }
  c.globalAlpha = 1;
}

/** Short brush strokes that follow one direction. */
function strokes(c: Ctx, seed: string, n: number, len: number, width: number, color: string, alpha: number, angle: number, spread: number) {
  c.strokeStyle = color;
  c.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const a = angle + rnd1(seed, "a", i) * spread;
    const l = len * (0.5 + rnd(seed, "l", i));
    c.globalAlpha = alpha * (0.35 + 0.65 * rnd(seed, "o", i));
    c.lineWidth = width * (0.6 + 0.8 * rnd(seed, "w", i));
    wrap(c, rnd(seed, "x", i) * SIZE, rnd(seed, "y", i) * SIZE, l * 1.2, (x, y) => {
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rnd1(seed, "b", i) * width, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
    });
  }
  c.globalAlpha = 1;
}

/** Rows of blocks with soft uneven edges: bricks, stones, tiles. */
function courses(c: Ctx, seed: string, rows: number, cols: number, color: string, gap: string, o: { shift?: number; jitter?: number; round?: number; vary?: number }) {
  const { shift = 0.5, jitter = 0, round = 4, vary = 0.16 } = o;
  c.fillStyle = gap;
  c.fillRect(0, 0, SIZE, SIZE);
  const h = SIZE / rows;
  const w = SIZE / cols;
  for (let r = 0; r < rows; r++) {
    for (let k = -1; k <= cols; k++) {
      const kk = ((k % cols) + cols) % cols;
      const off = (r % 2) * shift * w;
      const v = rnd1(seed, r, kk) * vary;
      const x = k * w + off + 2.5 + rnd1(seed, "x", r, kk) * jitter;
      const y = r * h + 2.5 + rnd1(seed, "y", r, kk) * jitter * 0.5;
      const bw = w - 5 - Math.abs(rnd1(seed, "w", r, kk)) * jitter;
      const bh = h - 5 - Math.abs(rnd1(seed, "h", r, kk)) * jitter * 0.6;
      c.fillStyle = shade(color, v);
      c.beginPath();
      c.roundRect(x, y, bw, bh, round);
      c.fill();
      c.save();
      c.clip();
      c.fillStyle = shade(color, v + 0.16);
      c.fillRect(x, y, bw, bh * 0.16);
      c.fillStyle = shade(color, v - 0.18);
      c.fillRect(x, y + bh * 0.84, bw, bh * 0.16);
      c.restore();
    }
  }
}

/** The colour each texture is painted in when none is asked; a photographed twin keeps its photo at this colour. */
export const DEFAULT_COLOR: Record<Paint, string> = {
  grass: "#6fb04a", dirt: "#b98a58", sand: "#ecd29a", snow: "#eef3fb", cobble: "#9c98a4", brick: "#c0583e", stone: "#a39c98", planks: "#b07a45",
  plaster: "#f0dcb4", tiles: "#e6e1d6", roof: "#c2523c", water: "#2f8fc4", carpet: "#b3424a", wood: "#8f5b34", asphalt: "#5c5a66", leaves: "#5fa048",
};

function draw(c: Ctx, kind: Paint, color: string) {
  c.fillStyle = color;
  c.fillRect(0, 0, SIZE, SIZE);
  switch (kind) {
    case "grass":
      blotches(c, "g1", 26, [30, 80], shade(color, -0.16), 0.5);
      blotches(c, "g2", 22, [24, 60], shade(color, 0.16), 0.45);
      strokes(c, "g3", 420, 20, 3.4, shade(color, -0.26), 0.6, -Math.PI / 2, 0.5);
      strokes(c, "g4", 260, 17, 3, shade(color, 0.28), 0.65, -Math.PI / 2, 0.6);
      return;
    case "leaves": {
      blotches(c, "l1", 20, [40, 90], shade(color, -0.2), 0.6);
      blotches(c, "l2", 18, [30, 80], shade(color, 0.2), 0.55);
      // Scalloped clumps: a dark curve under, a light one over.
      for (let i = 0; i < 70; i++) {
        const r = 12 + 16 * rnd("lr", i);
        const a = rnd1("la", i) * 0.5;
        const dark = i % 2 === 0;
        c.strokeStyle = shade(color, dark ? -0.3 : 0.32);
        c.globalAlpha = 0.55;
        c.lineCap = "round";
        c.lineWidth = 4 + 2 * rnd("lw", i);
        wrap(c, rnd("lx", i) * SIZE, rnd("ly", i) * SIZE, r * 2, (x, y) => {
          c.beginPath();
          c.arc(x, y, r, a + (dark ? 0.2 : Math.PI + 0.3), a + (dark ? Math.PI - 0.2 : Math.PI * 2 - 0.3));
          c.stroke();
        });
      }
      c.globalAlpha = 1;
      return;
    }
    case "dirt":
    case "sand":
      blotches(c, "d1", 30, [20, 70], shade(color, -0.12), 0.5);
      blotches(c, "d2", 24, [16, 50], shade(color, 0.16), 0.45);
      blotches(c, "d3", 70, [2, 6], shade(color, -0.35), 0.6);
      return;
    case "snow":
      blotches(c, "s1", 26, [30, 90], shade(color, -0.12), 0.4);
      blotches(c, "s2", 20, [10, 40], "#ffffff", 0.7);
      return;
    case "asphalt":
      blotches(c, "a1", 24, [20, 70], shade(color, -0.14), 0.45);
      blotches(c, "a2", 130, [1.5, 4], shade(color, 0.3), 0.5);
      return;
    case "cobble":
      courses(c, "c", 7, 6, color, shade(color, -0.5), { jitter: 8, round: 22, vary: 0.14 });
      return;
    case "brick":
      courses(c, "b", 12, 5, color, shade(color, 0.42), { jitter: 3, round: 4, vary: 0.2 });
      strokes(c, "b2", 60, 40, 5, shade(color, -0.35), 0.2, 0, 0.2);
      return;
    case "stone":
      courses(c, "st", 6, 4, color, shade(color, -0.42), { jitter: 10, round: 12, vary: 0.14 });
      return;
    case "tiles": {
      // Square glazed tiles in a grid, a light joint between them and a shine across each.
      const n = 4;
      const t = SIZE / n;
      c.fillStyle = shade(color, -0.22);
      c.fillRect(0, 0, SIZE, SIZE);
      for (let r = 0; r < n; r++)
        for (let k = 0; k < n; k++) {
          c.fillStyle = shade(color, rnd1("ft", r, k) * 0.06);
          c.fillRect(k * t + 3, r * t + 3, t - 6, t - 6);
          c.fillStyle = shade(color, 0.2);
          c.globalAlpha = 0.5;
          c.fillRect(k * t + 10, r * t + 10, t * 0.5, 6);
          c.globalAlpha = 1;
        }
      return;
    }
    case "roof": {
      c.fillStyle = shade(color, -0.45);
      c.fillRect(0, 0, SIZE, SIZE);
      const rows = 8;
      const cols = 8;
      for (let r = rows; r >= -1; r--) {
        for (let k = -1; k <= cols; k++) {
          const w = SIZE / cols;
          const h = SIZE / rows;
          const v = rnd1("t", ((r % rows) + rows) % rows, ((k % cols) + cols) % cols) * 0.16;
          const x = k * w + (Math.abs(r) % 2) * w * 0.5;
          const y = r * h;
          c.fillStyle = shade(color, v);
          c.beginPath();
          c.moveTo(x + 2, y - h * 0.1);
          c.lineTo(x + 2, y + h * 0.7);
          c.quadraticCurveTo(x + w / 2, y + h * 1.22, x + w - 2, y + h * 0.7);
          c.lineTo(x + w - 2, y - h * 0.1);
          c.fill();
          c.fillStyle = shade(color, v + 0.18);
          c.fillRect(x + w * 0.24, y + h * 0.12, w * 0.1, h * 0.5);
        }
      }
      return;
    }
    case "planks":
    case "wood": {
      const n = kind === "planks" ? 6 : 3;
      const h = SIZE / n;
      for (let i = 0; i < n; i++) {
        const base = shade(color, rnd1("p", i) * 0.14);
        c.fillStyle = base;
        c.fillRect(0, i * h, SIZE, h);
        c.save();
        c.beginPath();
        c.rect(0, i * h, SIZE, h);
        c.clip();
        c.strokeStyle = shade(base, -0.22);
        c.globalAlpha = 0.55;
        for (let k = 0; k < 5; k++) {
          const y = i * h + (0.15 + 0.17 * k) * h;
          const amp = 5 * rnd("pa", i, k);
          c.lineWidth = 2 + 2.5 * rnd("pw", i, k);
          c.beginPath();
          for (let x = 0; x <= SIZE; x += 16) c.lineTo(x, y + Math.sin((x / SIZE) * Math.PI * 2 * (1 + Math.floor(rnd("pf", i, k) * 2)) + k) * amp);
          c.stroke();
        }
        c.globalAlpha = 1;
        c.fillStyle = shade(base, 0.2);
        c.fillRect(0, i * h + 4, SIZE, 6);
        c.restore();
        c.fillStyle = shade(color, -0.62);
        c.fillRect(0, i * h, SIZE, 5);
        if (kind === "planks") {
          const x = rnd("pj", i) * SIZE;
          c.fillRect(x, i * h, 5, h);
          for (const dx of [-14, 18]) {
            c.beginPath();
            c.arc(x + dx, i * h + h * 0.28, 4, 0, 7);
            c.arc(x + dx, i * h + h * 0.76, 4, 0, 7);
            c.fill();
          }
        }
      }
      return;
    }
    case "plaster":
      blotches(c, "pl1", 22, [60, 130], shade(color, -0.14), 0.5);
      blotches(c, "pl2", 18, [50, 120], shade(color, 0.3), 0.5);
      strokes(c, "pl3", 26, 34, 3, shade(color, -0.22), 0.3, 0.1, 0.4);
      strokes(c, "pl4", 18, 26, 3, shade(color, 0.4), 0.35, 0.1, 0.4);
      return;
    case "carpet":
      strokes(c, "ca1", 400, 14, 3, shade(color, -0.2), 0.4, 0, 3);
      strokes(c, "ca2", 300, 12, 3, shade(color, 0.16), 0.4, 0, 3);
      return;
    case "water":
      blotches(c, "w1", 22, [40, 110], shade(color, -0.2), 0.45);
      strokes(c, "w2", 70, 80, 6, shade(color, 0.3), 0.5, 0, 0.12);
      strokes(c, "w3", 30, 50, 5, "#ffffff", 0.45, 0, 0.1);
  }
}

const cache = new Map<string, THREE.CanvasTexture>();

/** A painted texture; `repeat` is how many times it covers the surface across and up. */
export function paint(kind: Paint, color: string = DEFAULT_COLOR[kind], repeat: readonly [number, number] = [1, 1], upright = false): THREE.CanvasTexture {
  const key = `${kind}|${color}|${repeat[0].toFixed(3)}|${repeat[1].toFixed(3)}|${upright}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const base = cache.get(`${kind}|${color}`) ?? make(kind, color);
  const t = base.clone();
  t.repeat.set(repeat[0], repeat[1]);
  if (upright) t.rotation = Math.PI / 2;
  t.needsUpdate = true;
  cache.set(key, t);
  return t;
}

function make(kind: Paint, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  draw(canvas.getContext("2d")!, kind, color);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  cache.set(`${kind}|${color}`, t);
  return t;
}
