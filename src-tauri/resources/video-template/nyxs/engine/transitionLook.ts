// How a transition looks at a moment, as CSS for the clip leaving and the one coming in. The
// engine draws the newer kinds with it (player and render alike) and the media bin's
// Transitions tab draws every card with it. Two byte-identical copies: this one in the
// runtime and src/lib/video/transitionLook.ts in the app (a vitest test keeps them equal). No
// imports and no randomness: the glitch depends only on the transition's frame.

export type LookKind =
  | "fade"
  | "slide"
  | "wipe"
  | "flip"
  | "clock-wipe"
  | "iris"
  | "zoom"
  | "spin"
  | "blur"
  | "glitch"
  | "dip-white"
  | "dip-black"
  | "flash"
  | "light-leak"
  | "whip"
  | "bounce"
  | "diagonal-wipe"
  | "blinds"
  | "bars"
  | "checker"
  | "circle"
  | "heart"
  | "star"
  | "zoom-out"
  | "zoom-spin"
  | "rgb-split"
  | "cube"
  | "page-turn";

export type LookDirection = "from-left" | "from-right" | "from-top" | "from-bottom";

/** The kinds the engine draws with `transitionLook` rather than a @remotion/transitions presentation. */
export const LOOK_KINDS: readonly LookKind[] = [
  "zoom",
  "spin",
  "blur",
  "glitch",
  "dip-white",
  "dip-black",
  "flash",
  "light-leak",
  "whip",
  "bounce",
  "diagonal-wipe",
  "blinds",
  "bars",
  "checker",
  "circle",
  "heart",
  "star",
  "zoom-out",
  "zoom-spin",
  "rgb-split",
  "cube",
  "page-turn",
];

export interface Look {
  opacity?: number;
  transform?: string;
  transformOrigin?: string;
  filter?: string;
  clipPath?: string;
  maskImage?: string;
  /** How two mask images combine: "intersect" keeps what both show. */
  maskComposite?: "intersect";
  /** A layer over the entering side: the colour of a dip, the glitch's band, a light leak. */
  overlay?: { background: string; opacity: number; blend?: "screen" };
}

/** Sizes in px on the approved cards, 99 px wide: scaled to the picture's width. */
const CARD_WIDTH = 99;
const SPIN_BLUR = 6;
const BLUR = 14;
const GLITCH_SPLIT = 4;
const WHIP_BLUR = 10;
const RGB_SPLIT = 8;

/** The glitch's fixed sequence: the same frame gives the same numbers. */
export function glitchRandom(frame: number, i: number): number {
  let s = (((frame * 31 + i * 17 + 7) % 233280) + 233280) % 233280;
  s = (s * 9301 + 49297) % 233280;
  return s / 233280;
}

/** The engine's `spring` easing (timelineSchema's applyEasing): ~10 % overshoot, settled at 1. */
function spring(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const zeta = 0.6;
  const decay = 6.5;
  const omega = (decay / zeta) * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-decay * t) * (Math.cos(omega * t) + (decay / omega) * Math.sin(omega * t));
}

const px = (v: number, width: number) => `${((v * width) / CARD_WIDTH).toFixed(3)}px`;
const pct = (v: number) => `${v.toFixed(3)}%`;

/** The heart's outline, unit size, centred: x in [-16, 16], y in [-17, 12]. */
const HEART = Array.from({ length: 48 }, (_, i) => {
  const t = (i / 48) * 2 * Math.PI;
  return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))] as const;
});

function shapeMask(points: readonly (readonly [number, number])[], scale: number): string {
  return `polygon(${points.map(([x, y]) => `${pct(50 + x * scale)} ${pct(50 + y * scale)}`).join(", ")})`;
}

function starPoints(outer: number, inner: number): [number, number][] {
  return Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
}

/** The axis and sign a direction moves along: where the entering side comes from. */
function axis(direction: LookDirection | undefined, fallback: LookDirection): { prop: "X" | "Y"; sign: number } {
  const d = direction ?? fallback;
  return { prop: d === "from-left" || d === "from-right" ? "X" : "Y", sign: d === "from-left" || d === "from-top" ? -1 : 1 };
}

/**
 * The look of `side` at eased progress `p` (0 to 1) of a `kind` transition, on frame `frame` of it
 * (0 at its start), for a picture `width` px wide. `t` is the linear progress (the bounce eases
 * itself) and `direction` the side the entering clip comes from, where the kind has one.
 */
export function transitionLook(
  kind: LookKind,
  side: "entering" | "exiting",
  p: number,
  frame: number,
  width: number,
  opts: { t?: number; direction?: LookDirection } = {},
): Look {
  const entering = side === "entering";
  const k = 1 - Math.abs(2 * p - 1);
  switch (kind) {
    case "fade":
      return entering ? { opacity: p } : {};
    case "slide": {
      const { prop, sign } = axis(opts.direction, "from-left");
      return { transform: `translate${prop}(${pct(entering ? sign * (1 - p) * 100 : -sign * p * 100)})` };
    }
    case "wipe": {
      if (!entering) return {};
      const hidden = pct((1 - p) * 100);
      const d = opts.direction ?? "from-left";
      const inset = d === "from-left" ? `0 ${hidden} 0 0` : d === "from-right" ? `0 0 0 ${hidden}` : d === "from-top" ? `0 0 ${hidden} 0` : `${hidden} 0 0 0`;
      return { clipPath: `inset(${inset})` };
    }
    case "flip":
      return { transform: `rotateY(${(entering ? -180 + p * 180 : p * 180).toFixed(3)}deg)` };
    case "clock-wipe":
      return entering ? { maskImage: `conic-gradient(#000 ${(p * 360).toFixed(3)}deg, transparent 0)` } : {};
    case "iris":
      return entering ? { clipPath: `circle(${pct(p * 71)} at 50% 50%)` } : {};
    case "zoom":
      return entering ? { transform: `scale(${0.85 + 0.15 * p})`, opacity: p } : { transform: `scale(${1 + 0.6 * p})`, opacity: 1 - p };
    case "spin":
      return entering
        ? { transform: `rotate(${((p - 1) * 120).toFixed(3)}deg) scale(${1.3 - 0.3 * p})`, filter: `blur(${px((1 - p) * SPIN_BLUR, width)})`, opacity: p }
        : { transform: `rotate(${(p * 120).toFixed(3)}deg) scale(${1 + 0.3 * p})`, filter: `blur(${px(p * SPIN_BLUR, width)})`, opacity: 1 - p };
    case "blur":
      return entering ? { filter: `blur(${px((1 - p) * BLUR, width)})`, opacity: p } : { filter: `blur(${px(p * BLUR, width)})`, opacity: 1 - p };
    case "glitch": {
      // The side on top flickers in bands: the leaving clip in the first half, the coming one after.
      const onTop = entering ? p >= 0.5 : p < 0.5;
      const look: Look = entering ? { opacity: p < 0.5 ? 0 : 1 } : {};
      if (k <= 0.05) return look;
      const y = Math.round(glitchRandom(frame, 2) * 70);
      if (onTop) {
        const x = (glitchRandom(frame, 1) - 0.5) * 30 * k;
        look.transform = `translateX(${x.toFixed(3)}%)`;
        look.clipPath = `inset(${y}% 0 ${Math.max(0, 90 - y - 20 * k).toFixed(3)}% 0)`;
        look.filter = `drop-shadow(${px(GLITCH_SPLIT * k, width)} 0 #ff2d55) drop-shadow(${px(-GLITCH_SPLIT * k, width)} 0 #00e5ff)`;
      }
      if (entering) {
        look.overlay = { background: `linear-gradient(transparent ${y}%, rgba(255,45,85,.35) ${y}%, rgba(0,229,255,.35) ${y + 8}%, transparent ${y + 8}%)`, opacity: k };
      }
      return look;
    }
    case "dip-white":
    case "dip-black":
      return entering ? { opacity: p < 0.5 ? 0 : 1, overlay: { background: kind === "dip-white" ? "#fff" : "#000", opacity: k } } : {};
    case "flash":
      // A short white burst: the cut falls on its brightest frame.
      return entering ? { opacity: p < 0.5 ? 0 : 1, overlay: { background: "#fff", opacity: k ** 3 } } : {};
    case "light-leak":
      return entering
        ? {
            opacity: p,
            overlay: { background: "radial-gradient(circle at 30% 40%, rgba(255,170,80,.95), rgba(255,80,40,.6) 40%, transparent 70%)", opacity: Math.round(Math.sin(Math.PI * p) * 1000) / 1000, blend: "screen" },
          }
        : {};
    case "whip": {
      const { prop, sign } = axis(opts.direction, "from-right");
      return entering
        ? { transform: `translate${prop}(${pct(sign * (1 - p) * 100)})`, filter: `blur(${px((1 - p) * WHIP_BLUR, width)})` }
        : { transform: `translate${prop}(${pct(-sign * p * 100)})`, filter: `blur(${px(p * WHIP_BLUR, width)})` };
    }
    case "bounce": {
      if (!entering) return {};
      const { prop, sign } = axis(opts.direction, "from-right");
      return { transform: `translate${prop}(${pct(sign * (1 - spring(opts.t ?? p)) * 100)})` };
    }
    case "diagonal-wipe":
      return entering && p < 1 ? { clipPath: `polygon(0 0, ${pct(p * 200)} 0, 0 ${pct(p * 200)})` } : {};
    case "blinds":
    case "bars": {
      if (!entering || p >= 1) return {};
      const angle = kind === "blinds" ? 180 : 90;
      return { maskImage: `repeating-linear-gradient(${angle}deg, #000 0 ${pct(p * 10)}, transparent ${pct(p * 10)} 10%)` };
    }
    case "checker": {
      if (!entering || p >= 1) return {};
      // Each square of an 8 × 8 grid grows from its centre.
      const a = pct((1 - p) * 6.25);
      const b = pct(12.5 - (1 - p) * 6.25);
      const band = (deg: number) => `repeating-linear-gradient(${deg}deg, transparent 0 ${a}, #000 ${a} ${b}, transparent ${b} 12.5%)`;
      return { maskImage: `${band(90)}, ${band(180)}`, maskComposite: "intersect" };
    }
    case "circle": {
      if (!entering) return {};
      const at = { "from-left": "0% 50%", "from-right": "100% 50%", "from-top": "50% 0%", "from-bottom": "50% 100%" }[opts.direction ?? "from-left"];
      return p >= 1 ? {} : { clipPath: `circle(${pct(p * 142)} at ${opts.direction ? at : "0% 100%"})` };
    }
    case "heart":
      return entering && p < 1 ? { clipPath: shapeMask(HEART, p * 12) } : {};
    case "star":
      return entering && p < 1 ? { clipPath: shapeMask(starPoints(190, 80), p) } : {};
    case "zoom-out":
      return entering ? { transform: `scale(${1.3 - 0.3 * p})`, opacity: p } : { transform: `scale(${1 - 0.3 * p})`, opacity: 1 - p };
    case "zoom-spin":
      return entering
        ? { transform: `rotate(${((p - 1) * 90).toFixed(3)}deg) scale(${0.5 + 0.5 * p})`, opacity: p }
        : { transform: `rotate(${(p * 90).toFixed(3)}deg) scale(${1 + p})`, opacity: 1 - p };
    case "rgb-split": {
      const split = k > 0 ? `drop-shadow(${px(RGB_SPLIT * k, width)} 0 #ff2d55) drop-shadow(${px(-RGB_SPLIT * k, width)} 0 #00e5ff)` : undefined;
      return entering ? { opacity: p, ...(split ? { filter: split } : {}) } : split ? { filter: split } : {};
    }
    case "cube": {
      const depth = `perspective(${Math.round(width * 2)}px)`;
      return entering
        ? { transformOrigin: "0% 50%", transform: `${depth} translateX(${pct((1 - p) * 100)}) rotateY(${(90 * (1 - p)).toFixed(3)}deg)` }
        : { transformOrigin: "100% 50%", transform: `${depth} translateX(${pct(-p * 100)}) rotateY(${(-90 * p).toFixed(3)}deg)` };
    }
    case "page-turn":
      // The new page turns in over the old one on its left edge, shaded while it is edge-on.
      return entering
        ? { transformOrigin: "0% 50%", transform: `perspective(${Math.round(width * 2)}px) rotateY(${(-90 * (1 - p)).toFixed(3)}deg)`, filter: `brightness(${(0.6 + 0.4 * p).toFixed(3)})` }
        : {};
  }
}
