import { newId, type Composition, type TextAnimationKind, type TextClip, type TextStyle, type Transform } from "./timelineSchema";

// Ready-made animated titles: each is one ordinary text clip, so its words change in the
// inspector like any other. The media bin's Text tab and the agent's add_clip {template} both
// call `textTemplateClip`, so the same template on the same composition gives the same clip.
// Sizes are a share of the composition's short side, so a title fits 9:16, 16:9 and 1:1 alike.

export const TEXT_TEMPLATES = ["big-title", "lower-third", "typewriter", "word-by-word", "quote", "tag", "big-number", "call-to-action"] as const;
export type TextTemplate = (typeof TEXT_TEMPLATES)[number];

export const isTextTemplate = (v: unknown): v is TextTemplate => typeof v === "string" && (TEXT_TEMPLATES as readonly string[]).includes(v);

/** The words a template shows until changed, for the agent (the tab uses the user's language). */
export const TEMPLATE_SAMPLES: Record<TextTemplate, string> = {
  "big-title": "Big title",
  "lower-third": "Ana López · Designer",
  typewriter: "Hello, world",
  "word-by-word": "This changes everything",
  quote: "“Less, but better”",
  tag: "NEW",
  "big-number": "+250%",
  "call-to-action": "Subscribe",
};

/** The fonts the templates use: all in the inspector's Google Fonts list, loaded alike by player and render. */
export const TEMPLATE_FONTS = ["Inter", "JetBrains Mono", "Playfair Display"] as const;

const SECONDS = 3;
const OUT_FRAMES = 8;
const LINE = 1.2;

type Spec = {
  font: (typeof TEMPLATE_FONTS)[number];
  weight: number;
  /** Font size as a share of the short side. */
  size: number;
  color: string;
  in: TextAnimationKind;
  /** In-animation length at 30 fps. */
  inFrames: number;
  place: "center" | "lower-left" | "top-left" | "lower-center";
  /** Letter spacing in em. */
  tracking?: number;
  shadow?: boolean;
  stroke?: string;
  background?: string;
  upper?: boolean;
};

const SPECS: Record<TextTemplate, Spec> = {
  "big-title": { font: "Inter", weight: 900, size: 0.11, color: "#ffffff", in: "scale", inFrames: 12, place: "center", tracking: -0.03, shadow: true },
  "lower-third": { font: "Inter", weight: 600, size: 0.045, color: "#ffffff", in: "slide-right", inFrames: 12, place: "lower-left", background: "rgba(0,0,0,0.6)" },
  typewriter: { font: "JetBrains Mono", weight: 500, size: 0.05, color: "#ffffff", in: "typewriter", inFrames: 24, place: "center" },
  "word-by-word": { font: "Inter", weight: 800, size: 0.085, color: "#FFD60A", in: "words", inFrames: 18, place: "center", stroke: "#000000" },
  quote: { font: "Playfair Display", weight: 700, size: 0.06, color: "#ffffff", in: "blur", inFrames: 15, place: "center" },
  tag: { font: "Inter", weight: 700, size: 0.035, color: "#ffffff", in: "slide-up", inFrames: 10, place: "top-left", tracking: 0.13, background: "#2a78d6", upper: true },
  "big-number": { font: "Inter", weight: 900, size: 0.16, color: "#22c55e", in: "scale", inFrames: 12, place: "center", tracking: -0.03 },
  "call-to-action": { font: "Inter", weight: 700, size: 0.055, color: "#ffffff", in: "slide-up", inFrames: 12, place: "lower-center", background: "#ff0033" },
};

/** The clip a template makes on `comp`, starting at `from`, with `text` (its sample by default). */
export function textTemplateClip(template: TextTemplate, comp: Pick<Composition, "width" | "height" | "fps">, opts: { text?: string; from?: number; id?: string } = {}): TextClip {
  const s = SPECS[template];
  const { width: W, height: H, fps } = comp;
  const short = Math.min(W, H);
  const fontSize = Math.round(short * s.size);
  const padding = s.background ? Math.round(fontSize * 0.5) : undefined;
  const boxHeight = fontSize * LINE + 2 * (padding ?? 0);
  const frames = (n: number) => Math.max(1, Math.round((n * fps) / 30));
  const raw = opts.text ?? TEMPLATE_SAMPLES[template];
  const style: TextStyle = {
    fontFamily: s.font,
    fontSize,
    fontWeight: s.weight,
    color: s.color,
    align: s.place === "lower-left" || s.place === "top-left" ? "left" : "center",
    lineHeight: LINE,
    maxWidth: Math.round(W * 0.88),
    ...(s.tracking ? { letterSpacing: Math.round(fontSize * s.tracking * 10) / 10 } : {}),
    ...(s.shadow ? { shadow: `0 ${Math.round(fontSize * 0.125)}px ${Math.round(fontSize * 0.5)}px rgba(0,0,0,0.5)` } : {}),
    ...(s.stroke ? { stroke: s.stroke } : {}),
    ...(s.background ? { background: s.background, padding, radius: Math.round((8 * short) / 1080) } : {}),
  };
  const transform: Transform =
    s.place === "lower-left"
      ? { x: Math.round(W * 0.06), y: Math.round(H * 0.86 - boxHeight), scale: 1, rotation: 0, anchor: "top-left" }
      : s.place === "top-left"
        ? { x: Math.round(W * 0.07), y: Math.round(H * 0.12), scale: 1, rotation: 0, anchor: "top-left" }
        : s.place === "lower-center"
          ? { x: Math.round(W / 2), y: Math.round(H * 0.86 - boxHeight / 2), scale: 1, rotation: 0, anchor: "center" }
          : { x: Math.round(W / 2), y: Math.round(H / 2), scale: 1, rotation: 0, anchor: "center" };
  return {
    id: opts.id ?? newId("clip"),
    type: "text",
    name: template,
    from: opts.from ?? 0,
    durationInFrames: frames(SECONDS * 30),
    text: s.upper ? raw.toLocaleUpperCase() : raw,
    style,
    transform,
    animation: { in: { kind: s.in, durationInFrames: frames(s.inFrames) }, out: { kind: "fade", durationInFrames: frames(OUT_FRAMES) } },
  };
}

/** add_clip's `clip` for a template: the template's clip under the agent's own fields (`text`,
 *  `from`, `durationInFrames`, and `style`, `transform` or `animation` merged a level down). */
export function templateClipInput(template: TextTemplate, comp: Pick<Composition, "width" | "height" | "fps">, given: Record<string, unknown>, playhead: number): Record<string, unknown> {
  const from = typeof given.from === "number" ? given.from : playhead;
  const text = typeof given.text === "string" ? given.text : undefined;
  const { id: _id, ...base } = textTemplateClip(template, comp, { text, from });
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(given)) {
    if (k === "type" || k === "text") continue;
    const was = out[k];
    out[k] = v && typeof v === "object" && !Array.isArray(v) && was && typeof was === "object" ? { ...(was as object), ...(v as object) } : v;
  }
  return out;
}
