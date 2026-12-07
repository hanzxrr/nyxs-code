import { VideoToolError, requireClip, requireComp, type EditResult } from "./agentEdits";
import * as ops from "./timelineOps";
import type { Clip, ClipType, Effect, Timeline } from "./timelineSchema";
import { tintFilter, type TintBlend } from "./tint";

// Colour styles: ready lists of the effects clips already have. The media bin's Color tab and the
// agent's `effect` {action: "style"} both call `applyColorStyle`, so the same style on the same
// clip gives the same effects. A style replaces only the colour effects; blur, drop shadow and
// chroma key stay.

export const COLOR_STYLES = ["original", "vivid", "warm", "cinematic", "faded", "black-white", "noir", "vintage", "cold", "teal-orange", "sunset", "night"] as const;
export type ColorStyle = (typeof COLOR_STYLES)[number];

export const isColorStyle = (v: unknown): v is ColorStyle => typeof v === "string" && (COLOR_STYLES as readonly string[]).includes(v);

/** The effects a style takes the place of. */
export const COLOR_EFFECT_KINDS: readonly Effect["kind"][] = ["brightness", "contrast", "saturate", "grayscale", "sepia", "invert", "hue-rotate", "vignette", "tint"];

/** The styles the editor had before this version; the others carry a "new" badge. */
export const OLD_COLOR_STYLES: readonly ColorStyle[] = ["original", "vivid", "warm", "cinematic", "faded", "black-white", "noir", "vintage"];

/** Clip types a colour style goes on. */
export const COLOR_CLIP_TYPES: readonly ClipType[] = ["video", "image"];
export const takesColor = (clip: Clip) => COLOR_CLIP_TYPES.includes(clip.type);

const fx = (kind: "brightness" | "contrast" | "saturate" | "grayscale" | "sepia", amount: number): Effect => ({ kind, amount });
const vignette = (amount: number): Effect => ({ kind: "vignette", amount });
const tint = (color: string, blend: TintBlend, amount: number): Effect => ({ kind: "tint", color, blend, amount });

export const STYLE_EFFECTS: Record<ColorStyle, Effect[]> = {
  original: [],
  vivid: [fx("saturate", 1.35), fx("contrast", 1.1)],
  warm: [fx("sepia", 0.2), fx("saturate", 1.1), fx("brightness", 1.03)],
  cinematic: [fx("contrast", 1.15), fx("saturate", 0.85), vignette(0.35)],
  faded: [fx("contrast", 0.85), fx("brightness", 1.08), fx("saturate", 0.8)],
  "black-white": [fx("grayscale", 1), fx("contrast", 1.15)],
  noir: [fx("grayscale", 1), fx("contrast", 1.4), fx("brightness", 0.9), vignette(0.5)],
  vintage: [fx("sepia", 0.45), fx("contrast", 0.9), fx("brightness", 1.05), vignette(0.3)],
  cold: [tint("#2E6BD6", "soft-light", 0.6), fx("saturate", 0.95), fx("contrast", 1.05)],
  // Shadows lifted towards teal, highlights pulled towards orange.
  "teal-orange": [tint("#0B4F5C", "lighten", 0.7), tint("#FFB070", "darken", 0.6), fx("contrast", 1.1), fx("saturate", 1.15)],
  sunset: [tint("#FF7A3D", "soft-light", 0.55), fx("saturate", 1.15), fx("brightness", 1.02)],
  night: [tint("#1A2B6B", "multiply", 0.55), fx("brightness", 0.85), fx("saturate", 0.8), fx("contrast", 1.1), vignette(0.4)],
};

/** A clip's effects with `style` in place of its colour effects, the others kept first. */
export function withColorStyle(effects: Effect[] | undefined, style: ColorStyle): Effect[] {
  const kept = (effects ?? []).filter((e) => !COLOR_EFFECT_KINDS.includes(e.kind));
  return [...kept, ...STYLE_EFFECTS[style].map((e) => ({ ...e }))];
}

/** The style a clip's colour effects match, or null when they were changed by hand. */
export function colorStyleOf(effects: Effect[] | undefined): ColorStyle | null {
  const mine = JSON.stringify((effects ?? []).filter((e) => COLOR_EFFECT_KINDS.includes(e.kind)));
  return COLOR_STYLES.find((s) => JSON.stringify(STYLE_EFFECTS[s]) === mine) ?? null;
}

/** The look of a style as the engine draws it (effects.tsx's cssFilter, TintDefs and Vignette), for the cards. */
export function colorStyleCss(style: ColorStyle): { filter: string; vignette: string; tints: ReturnType<typeof tintFilter>[] } {
  const parts: string[] = [];
  const tints: ReturnType<typeof tintFilter>[] = [];
  let v = 0;
  for (const e of STYLE_EFFECTS[style]) {
    if (e.kind === "vignette") v = e.amount;
    else if (e.kind === "tint") {
      const f = tintFilter(e.color, e.blend, e.amount as number);
      tints.push(f);
      parts.push(`url(#${f.id})`);
    } else if ("amount" in e) parts.push(`${e.kind}(${e.amount as number})`);
  }
  const a = Math.min(1, v);
  return {
    filter: parts.join(" ") || "none",
    vignette: v > 0 ? `radial-gradient(ellipse at center, rgba(0,0,0,0) ${Math.round(65 - a * 35)}%, rgba(0,0,0,${0.35 + a * 0.6}) 100%)` : "none",
    tints,
  };
}

/** Puts a colour style on a clip, replacing its colour effects. */
export function applyColorStyle(tl: Timeline, compId: string, input: { clip_id?: unknown; style?: unknown }): EditResult {
  const comp = requireComp(tl, compId);
  const loc = requireClip(comp, input.clip_id);
  if (loc.track.locked) throw new VideoToolError(`Track "${loc.track.name}" (${loc.track.id}) is locked. Unlock it first, if the user wants it edited.`);
  if (!isColorStyle(input.style)) throw new VideoToolError(`style must be one of ${COLOR_STYLES.join(", ")}, got ${JSON.stringify(input.style)}.`);
  if (!takesColor(loc.clip)) throw new VideoToolError(`"${loc.clip.id}" is ${loc.clip.type}: colour styles go on ${COLOR_CLIP_TYPES.join(" and ")} clips.`);
  const effects = withColorStyle(loc.clip.effects, input.style);
  const timeline = ops.updateClip(tl, compId, loc.clip.id, { effects } as Partial<Clip>);
  return {
    timeline,
    clipIds: [loc.clip.id],
    message: `Colour style ${input.style} on "${loc.clip.id}": its effects are now ${effects.length ? effects.map((e) => ("amount" in e ? `${e.kind} ${e.amount as number}` : e.kind)).join(", ") : "none"}.`,
  };
}
