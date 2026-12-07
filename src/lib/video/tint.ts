// The tint effect: a colour mixed into a clip with a blend mode, as an SVG filter so it follows the
// clip's own transparency (a CSS layer would colour the empty parts too). engine/effects.tsx draws
// it (player and render alike) and the media bin's Color tab draws its cards with it. Two
// byte-identical copies: this one in the runtime and src/lib/video/tint.ts in the app (a vitest
// test keeps them equal). No imports.

export type TintBlend = "color" | "soft-light" | "overlay" | "multiply" | "screen" | "lighten" | "darken";
export const TINT_BLENDS: readonly TintBlend[] = ["color", "soft-light", "overlay", "multiply", "screen", "lighten", "darken"];
export const DEFAULT_TINT_BLEND: TintBlend = "soft-light";

/** A tint's filter: the same colour, blend and amount always give the same id. */
export function tintFilter(color: string, blend: TintBlend | undefined, amount: number): { id: string; color: string; blend: TintBlend; amount: number } {
  const a = Math.round(Math.max(0, Math.min(1, amount)) * 1000) / 1000;
  const b = blend ?? DEFAULT_TINT_BLEND;
  let h = 5381;
  for (const ch of `${color}|${b}|${a}`) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return { id: `nyxs-tint-${h.toString(36)}`, color, blend: b, amount: a };
}
