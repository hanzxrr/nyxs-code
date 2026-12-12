import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { onFrame } from "@/lib/frameClock";

// The composer while dictating: a mound of dots rises from the box's bottom edge, its height
// following the microphone, and each word the dictation adds flies out of it as a stream of dots
// and lands in the text, from blurred to sharp. While the words are coming, a copy of the text
// over the textarea (`DictationWords`) shows them, since a textarea can't fade one word at a time.

type VoiceState = "idle" | "recording" | "transcribing";

/** Tallest the mound gets, in px: it stays under the text line of a one-line box. */
const MOUND_HEIGHT = 24;
const PITCH = 4.8;
const ROWS = 6;
/** A word's dots take this long to reach it; it then turns sharp over RESOLVE. */
const FLIGHT = 0.62;
const RESOLVE = 0.5;
/** Words that arrive together leave the mound one after another, this far apart. */
const WORD_STAGGER = 0.08;
/** The mound sinks to this share of its height while the words are being transcribed. */
const TRANSCRIBING_ENV = 0.24;
/** The text copy stays a little after dictation ends, until its last words turn sharp. */
const WORDS_LINGER_MS = 1300;

interface Particle {
  born: number;
  dur: number;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  size: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};
/** Stable noise in [0, 1) for each dot's flicker. */
const hn = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

const centre = (t: number, rw: number) => rw * (0.52 + 0.035 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3 + 1));

/** The colours the mound runs through, left to right, drifting slowly sideways. */
const PALETTE = [
  [79, 139, 255],
  [139, 92, 246],
  [236, 72, 153],
  [249, 115, 22],
  [250, 204, 21],
  [52, 211, 153],
  [34, 211, 238],
];
/** Colours read paler than the gray ink at the same alpha, so they get a little more. */
const COLOUR_BOOST = 1.4;

/** "r,g,b" at `k` along the palette (wrapping), shifted by time. */
function hue(k: number, t: number): string {
  const v = (((k + t * 0.04) % 1) + 1) % 1;
  const p = v * PALETTE.length;
  const i = Math.floor(p);
  const f = p - i;
  const a = PALETTE[i % PALETTE.length];
  const b = PALETTE[(i + 1) % PALETTE.length];
  return `${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)}`;
}

/** Height of the mound at `u` (px from the text area's left), before the envelope: a sand-pile
 *  with humps that wander over it, scaled by how loud the voice is. */
function shape(u: number, t: number, rw: number, loud: number, still: boolean): number {
  const c = still ? rw * 0.52 : centre(t, rw);
  const dx = Math.abs(u - c) / (rw * 0.33);
  const tri = dx < 1 ? (1 - dx) ** 1.15 : 0;
  const gau = Math.exp(-(((u - c) / (rw * 0.15)) ** 2));
  const so = still ? rw * 0.08 : rw * 0.1 * Math.sin(t * 1.3 + 1);
  const sec = 0.3 * Math.exp(-(((u - c - so) / (rw * 0.06)) ** 2));
  const so2 = still ? -rw * 0.12 : -rw * 0.14 * Math.sin(t * 0.7 + 2);
  const third = still ? 0 : 0.22 * Math.max(0, Math.sin(t * 1.9)) * Math.exp(-(((u - c - so2) / (rw * 0.05)) ** 2));
  const l = still ? 1 : loud + 0.08 * Math.sin(t * 11.3 + u * 0.035);
  return ((0.6 * tri + 0.4 * gau + sec + third) / 1.05) * l;
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** The mound, the flying words and the text copy, for one composer. Put `boxRef` on the box (a
 *  stacking context: the canvas goes under its text), `regionRef` on the text area, the canvas in
 *  the box and `DictationWords` over the textarea while `showWords` is true. */
export function useDictationDots(voiceState: VoiceState, getLevel: () => number, text: string) {
  const boxRef = useRef<HTMLDivElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [lingering, setLingering] = useState(false);
  const [prevState, setPrevState] = useState(voiceState);
  if (prevState !== voiceState) {
    setPrevState(voiceState);
    setLingering(voiceState === "idle");
  }
  const showWords = voiceState !== "idle" || lingering;
  const getLevelRef = useRef(getLevel);
  useEffect(() => {
    getLevelRef.current = getLevel;
  });

  const eng = useRef({
    off: null as (() => void) | null,
    phase: "idle" as VoiceState,
    phaseAt: 0,
    env: 0,
    envAtPhase: 0,
    level: 0,
    particles: [] as Particle[],
    words: [] as string[],
    born: [] as number[],
    dark: true,
    frame: 0,
    start: () => {},
  });

  useEffect(() => {
    const e = eng.current;
    const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const readInk = (region: HTMLElement) => {
      const m = /(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/.exec(getComputedStyle(region).color);
      if (!m) return;
      const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
      // Light text means a dark theme: there the dots glow additively.
      e.dark = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    };

    const tick = () => {
      const box = boxRef.current;
      const canvas = canvasRef.current;
      const region = regionRef.current;
      const ctx = canvas?.getContext("2d");
      if (!box || !canvas || !region || !ctx) return;
      const t = performance.now() / 1000;
      const still = reduced();
      if (e.frame++ % 30 === 0) readInk(region);

      const w = box.offsetWidth;
      const h = box.offsetHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const br = box.getBoundingClientRect();
      const rr = region.getBoundingClientRect();
      const s = br.width / (w || 1) || 1;
      const rx0 = (rr.left - br.left) / s;
      const rw = rr.width / s;
      const base = h - 4;

      const since = t - e.phaseAt;
      const e0 = e.envAtPhase;
      if (e.phase === "recording") e.env = e0 + (1 - e0) * smooth((since - 0.05) / 1.0);
      else if (e.phase === "transcribing") e.env = e0 + (TRANSCRIBING_ENV - e0) * smooth(since / 1.1);
      else e.env = e0 * (1 - smooth(since / 0.6));
      const env = e.env;

      // The voice lifts the mound: quick to rise, slower to fall, like a level meter.
      const heard = e.phase === "recording" ? getLevelRef.current() : 0;
      e.level += (heard - e.level) * (heard > e.level ? 0.5 : 0.15);
      const loud = e.phase === "recording" ? 0.55 + 0.6 * Math.min(1, e.level * 1.8) : 0.85 + 0.1 * Math.sin(t * 2.9);

      // The words: each one turns from blurred to sharp once its dots land.
      let animating = false;
      const spans = overlayRef.current?.querySelectorAll<HTMLElement>("[data-w]") ?? [];
      for (const el of spans) {
        const born = e.born[Number(el.dataset.w)] ?? -Infinity;
        const land = born + (still ? 0 : FLIGHT);
        const p = clamp01((t - land + 0.1) / RESOLVE);
        if (p >= 1) {
          if (el.style.opacity) {
            el.style.opacity = "";
            el.style.filter = "";
          }
          continue;
        }
        animating = true;
        const op = still ? smooth(p * 2) : p <= 0 ? 0 : 0.3 + 0.7 * smooth(p);
        const blur = still ? 0 : 7 * (1 - smooth(p));
        el.style.opacity = op.toFixed(3);
        el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const strength = (e.dark ? 0.6 : 0.55) * COLOUR_BOOST;
      const c = still ? rw * 0.52 : centre(t, rw);
      // A dot's colour comes from where it sits across the mound (u: px from the text area's left).
      const colourAt = (u: number) => hue((u - c) / (rw * 0.66) + 0.5, still ? 0 : t);

      if (env > 0.005 && rw > 0) {
        const cols = Math.floor(rw / PITCH);
        const pad = (rw - cols * PITCH) / 2;
        for (let ci = 0; ci < cols; ci++) {
          const u = pad + (ci + 0.5) * PITCH;
          const x = rx0 + u;
          const ink = colourAt(u);
          const hp = env * MOUND_HEIGHT * shape(u, t, rw, loud, still);
          const floor = env * Math.exp(-(((u - c) / (rw * 0.33)) ** 8));
          for (let r = 0; r < ROWS; r++) {
            const yc = r * PITCH + PITCH / 2;
            const d = hp - yc;
            let lv = d > 0 ? clamp01(d / (12 * Math.max(0.45, env)) + 0.12) : -1;
            if (r === 0 && floor > 0.2) lv = Math.max(lv, 0.1 + 0.35 * floor * (0.6 + 0.4 * Math.sin(ci * 1.7 + t * 6)));
            let rad: number;
            let alpha: number;
            if (lv < 0) {
              // A few loose dots float just above the surface.
              if (d < -8 || still || Math.abs(u - c) > rw * 0.34) continue;
              const seed = Math.sin((ci * ROWS + r) * 12.9898 + Math.floor(t * 9) * 78.233) * 43758.5453;
              if (seed - Math.floor(seed) > 0.12 * env) continue;
              rad = 0.5;
              alpha = 0.35 * env;
            } else {
              const n = still ? 0.7 : hn(ci, r, Math.floor(t * 12));
              if (r > 0 && n < 0.34 * (1 - lv)) continue;
              const q = clamp01(lv * (0.3 + 0.95 * n));
              rad = 0.45 + 1.75 * q ** 1.25;
              alpha = (0.3 + 0.7 * q) * Math.min(1, env * 3);
            }
            ctx.fillStyle = `rgba(${ink},${(alpha * strength).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(x, base - yc + 2, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      if (!still && e.particles.length) {
        const at = (p: Particle, u: number) => {
          const q = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
          const a = 1 - q;
          return [a * a * p.x0 + 2 * a * q * p.cx + q * q * p.x1, a * a * p.y0 + 2 * a * q * p.cy + q * q * p.y1];
        };
        const keep: Particle[] = [];
        for (const p of e.particles) {
          const age = t - p.born;
          if (age < 0) {
            keep.push(p);
            continue;
          }
          const u = age / p.dur;
          if (u > 1.45) continue;
          keep.push(p);
          const ink = colourAt(p.x0 - rx0);
          // After landing, the dots linger over the word as a fading speck cloud.
          const fade = u <= 1 ? 1 : 1 - (u - 1) / 0.45;
          const [x, y] = at(p, Math.min(1, u));
          const jx = u > 1 ? (Math.random() - 0.5) * 1.6 : 0;
          const jy = u > 1 ? (Math.random() - 0.5) * 1.6 : 0;
          if (u > 0.04 && u < 1) {
            const [bx, by] = at(p, Math.max(0, u - 0.07));
            const g = ctx.createLinearGradient(bx, by, x, y);
            g.addColorStop(0, `rgba(${ink},0)`);
            g.addColorStop(1, `rgba(${ink},${(0.4 * fade).toFixed(3)})`);
            ctx.strokeStyle = g;
            ctx.lineWidth = p.size * 0.7;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
          ctx.fillStyle = `rgba(${ink},${(0.9 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x + jx, y + jy, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        e.particles = keep;
      } else if (still) {
        e.particles = [];
      }

      // Glow: one blurred copy of the frame on top.
      if ("filter" in ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = e.dark ? "lighter" : "source-over";
        ctx.globalAlpha = e.dark ? 0.5 : 0.35;
        ctx.filter = `blur(${(3 * dpr).toFixed(1)}px)`;
        ctx.drawImage(canvas, 0, 0);
        ctx.restore();
      }

      if (e.phase !== "idle" || env > 0.005 || e.particles.length || animating) return;
      ctx.clearRect(0, 0, w, h);
      stop();
    };
    const stop = () => {
      e.off?.();
      e.off = null;
    };

    e.start = () => {
      e.off ??= onFrame(60, tick);
    };
    return () => {
      stop();
      e.start = () => {};
    };
  }, []);

  useEffect(() => {
    const e = eng.current;
    e.envAtPhase = e.env;
    e.phase = voiceState;
    e.phaseAt = performance.now() / 1000;
    if (voiceState === "idle") e.level = 0;
    e.start();
  }, [voiceState]);

  useEffect(() => {
    if (!lingering) return;
    const id = setTimeout(() => setLingering(false), WORDS_LINGER_MS);
    return () => clearTimeout(id);
  }, [lingering]);

  // Words the dictation adds: each gets its time, and dots fly from the mound to it. A word it
  // revises keeps its time, so a correction doesn't send it flying again.
  useLayoutEffect(() => {
    const e = eng.current;
    const words = wordsOf(text);
    const before = e.words.length;
    e.words = words;
    if (!showWords) {
      e.born = words.map(() => -Infinity);
      return;
    }
    const now = performance.now() / 1000;
    e.born = words.map((_, i) => (i < before ? (e.born[i] ?? -Infinity) : now + (i - before) * WORD_STAGGER));
    if (words.length <= before) return;
    const box = boxRef.current;
    const region = regionRef.current;
    const spans = overlayRef.current?.querySelectorAll<HTMLElement>("[data-w]");
    if (!box || !region || !spans) return;
    const br = box.getBoundingClientRect();
    const s = br.width / (box.offsetWidth || 1) || 1;
    const rr = region.getBoundingClientRect();
    const rx0 = (rr.left - br.left) / s;
    const rw = rr.width / s;
    const base = box.offsetHeight - 4;
    const t = now;
    for (let i = before; i < words.length; i++) {
      const el = spans[i];
      if (!el) continue;
      // Hidden until its dots arrive, already before this frame is painted.
      el.style.opacity = "0";
      const r = el.getBoundingClientRect();
      const ww = r.width / s;
      const wh = r.height / s;
      const tx = (r.left - br.left) / s;
      const ty = (r.top - br.top) / s + wh / 2;
      const n = Math.min(24, 10 + Math.round(words[i].length * 1.6));
      const c = centre(t, rw);
      for (let k = 0; k < n; k++) {
        const su = c + (Math.random() - 0.5) * rw * 0.13;
        const sx = rx0 + su;
        const sy = base - e.env * MOUND_HEIGHT * shape(su, t, rw, 0.85, false) + 3;
        const x1 = tx + Math.random() * ww;
        const y1 = ty + (Math.random() - 0.5) * wh * 0.7;
        e.particles.push({
          born: e.born[i] + Math.random() * 0.3,
          dur: 0.42 + Math.random() * 0.22,
          x0: sx,
          y0: sy,
          cx: (sx + x1) / 2 + (Math.random() - 0.3) * 40,
          cy: Math.min(sy, y1) - 4 - Math.random() * 14,
          x1,
          y1,
          size: 0.9 + Math.random() * 0.8,
        });
      }
    }
    e.start();
  }, [text, showWords]);

  return { boxRef, regionRef, canvasRef, overlayRef, showWords };
}
