import type { Transition, TransitionKind } from "./timelineSchema";

// The Transitions tab's cards: each a transition kind, some with their direction set. The tab,
// set_transition {preset} and the library tool read this one list, so a card id means the same
// transition everywhere.

export const TRANSITION_CATEGORIES = ["basic", "push", "wipes", "shapes", "zoom", "effects", "3d"] as const;
export type TransitionCategory = (typeof TRANSITION_CATEGORIES)[number];

type Card = { id: string; kind: Exclude<TransitionKind, "none">; direction?: Transition["direction"]; category: TransitionCategory };

export const TRANSITION_PRESETS = [
  { id: "fade", kind: "fade", category: "basic" },
  { id: "dip-black", kind: "dip-black", category: "basic" },
  { id: "dip-white", kind: "dip-white", category: "basic" },
  { id: "flash", kind: "flash", category: "basic" },
  { id: "light-leak", kind: "light-leak", category: "basic" },
  { id: "push-right", kind: "slide", direction: "from-left", category: "push" },
  { id: "push-left", kind: "slide", direction: "from-right", category: "push" },
  { id: "push-up", kind: "slide", direction: "from-bottom", category: "push" },
  { id: "push-down", kind: "slide", direction: "from-top", category: "push" },
  { id: "whip", kind: "whip", category: "push" },
  { id: "bounce", kind: "bounce", category: "push" },
  { id: "wipe-right", kind: "wipe", direction: "from-left", category: "wipes" },
  { id: "wipe-up", kind: "wipe", direction: "from-bottom", category: "wipes" },
  { id: "diagonal-wipe", kind: "diagonal-wipe", category: "wipes" },
  { id: "clock-wipe", kind: "clock-wipe", category: "wipes" },
  { id: "blinds", kind: "blinds", category: "wipes" },
  { id: "bars", kind: "bars", category: "wipes" },
  { id: "checker", kind: "checker", category: "wipes" },
  { id: "iris", kind: "iris", category: "shapes" },
  { id: "circle", kind: "circle", category: "shapes" },
  { id: "heart", kind: "heart", category: "shapes" },
  { id: "star", kind: "star", category: "shapes" },
  { id: "zoom", kind: "zoom", category: "zoom" },
  { id: "zoom-out", kind: "zoom-out", category: "zoom" },
  { id: "spin", kind: "spin", category: "zoom" },
  { id: "zoom-spin", kind: "zoom-spin", category: "zoom" },
  { id: "blur", kind: "blur", category: "effects" },
  { id: "glitch", kind: "glitch", category: "effects" },
  { id: "rgb-split", kind: "rgb-split", category: "effects" },
  { id: "flip", kind: "flip", category: "3d" },
  { id: "cube", kind: "cube", category: "3d" },
  { id: "page-turn", kind: "page-turn", category: "3d" },
] as const satisfies readonly Card[];

export type TransitionPreset = (typeof TRANSITION_PRESETS)[number];
export type TransitionPresetId = TransitionPreset["id"];

export const TRANSITION_PRESET_IDS = TRANSITION_PRESETS.map((p) => p.id) as TransitionPresetId[];

/** The cards the editor had before this version; every other one carries a "new" badge. */
export const OLD_TRANSITION_PRESETS: readonly TransitionPresetId[] = ["fade", "push-right", "wipe-right", "flip", "clock-wipe", "iris"];

export function transitionPreset(id: unknown): TransitionPreset | undefined {
  return TRANSITION_PRESETS.find((p) => p.id === id);
}

/** set_transition's input for a card: its kind and direction. */
export function presetTransition(p: TransitionPreset): { kind: TransitionKind; direction?: Transition["direction"] } {
  return { kind: p.kind, ...("direction" in p ? { direction: p.direction } : {}) };
}
