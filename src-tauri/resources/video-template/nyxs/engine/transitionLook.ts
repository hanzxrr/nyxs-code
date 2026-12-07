// How a transition looks at a moment, as CSS for the clip leaving and the one coming in. The
// engine draws the six newer kinds with it (player and render alike) and the media bin's
// Transitions tab draws all twelve on its cards. Two byte-identical copies: this one in the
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
  | "dip-black";

/** The kinds the engine draws with `transitionLook` rather than a @remotion/transitions presentation. */
export const LOOK_KINDS: readonly LookKind[] = ["zoom", "spin", "blur", "glitch", "dip-white", "dip-black"];

export interface Look {
  opacity?: number;
  transform?: string;
  filter?: string;
  clipPath?: string;
  maskImage?: string;
  /** A layer over the entering side: the colour of a dip, the glitch's coloured band. */
  overlay?: { background: string; opacity: number };
}

/** Sizes in px on the approved cards, 99 px wide: scaled to the picture's width. */
const CARD_WIDTH = 99;
const SPIN_BLUR = 6;
const BLUR = 14;
const GLITCH_SPLIT = 4;

/** The glitch's fixed sequence: the same frame gives the same numbers. */
export function glitchRandom(frame: number, i: number): number {
  let s = (((frame * 31 + i * 17 + 7) % 233280) + 233280) % 233280;
  s = (s * 9301 + 49297) % 233280;
  return s / 233280;
}

const px = (v: number, width: number) => `${((v * width) / CARD_WIDTH).toFixed(3)}px`;

/**
 * The look of `side` at eased progress `p` (0 to 1) of a `kind` transition, on frame `frame` of it
 * (0 at its start), for a picture `width` px wide. Directional kinds go "from-left" here; the
 * engine draws those with their own presentations and directions.
 */
export function transitionLook(kind: LookKind, side: "entering" | "exiting", p: number, frame: number, width: number): Look {
  const entering = side === "entering";
  switch (kind) {
    case "fade":
      return entering ? { opacity: p } : {};
    case "slide":
      return { transform: `translateX(${(entering ? (p - 1) * 100 : p * 100).toFixed(3)}%)` };
    case "wipe":
      return entering ? { clipPath: `inset(0 ${((1 - p) * 100).toFixed(3)}% 0 0)` } : {};
    case "flip":
      return { transform: `rotateY(${(entering ? -180 + p * 180 : p * 180).toFixed(3)}deg)` };
    case "clock-wipe":
      return entering ? { maskImage: `conic-gradient(#000 ${(p * 360).toFixed(3)}deg, transparent 0)` } : {};
    case "iris":
      return entering ? { clipPath: `circle(${(p * 71).toFixed(3)}% at 50% 50%)` } : {};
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
      const k = 1 - Math.abs(2 * p - 1);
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
      return entering ? { opacity: p < 0.5 ? 0 : 1, overlay: { background: kind === "dip-white" ? "#fff" : "#000", opacity: 1 - Math.abs(2 * p - 1) } } : {};
  }
}
