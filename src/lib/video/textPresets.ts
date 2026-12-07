import { newId, type Composition, type TextAnimationKind, type TextClip, type TextStyle, type Transform } from "./timelineSchema";

// Ready-made animated titles: each is one ordinary text clip, so its words change in the
// inspector like any other. The media bin's Text tab and the agent's add_clip {template} both
// call `textTemplateClip`, so the same template on the same composition gives the same clip.
// Sizes are a share of the composition's short side, so a title fits 9:16, 16:9 and 1:1 alike.

export const TEXT_CATEGORIES = ["titles", "labels", "social", "numbers", "quotes", "effects"] as const;
export type TextCategory = (typeof TEXT_CATEGORIES)[number];

export const TEXT_TEMPLATE_LIST = [
  { id: "big-title", category: "titles" },
  { id: "neon", category: "titles" },
  { id: "gradient-title", category: "titles" },
  { id: "ribbon-title", category: "titles" },
  { id: "underline-title", category: "titles" },
  { id: "glitch-title", category: "titles" },
  { id: "lower-third", category: "labels" },
  { id: "name-role", category: "labels" },
  { id: "headline", category: "labels" },
  { id: "tag", category: "labels" },
  { id: "word-by-word", category: "social" },
  { id: "call-to-action", category: "social" },
  { id: "link-in-bio", category: "social" },
  { id: "question", category: "social" },
  { id: "speech-bubble", category: "social" },
  { id: "highlight", category: "social" },
  { id: "spoiler", category: "social" },
  { id: "big-number", category: "numbers" },
  { id: "count-up", category: "numbers" },
  { id: "countdown", category: "numbers" },
  { id: "price-tag", category: "numbers" },
  { id: "quote", category: "quotes" },
  { id: "big-quote", category: "quotes" },
  { id: "list-3", category: "quotes" },
  { id: "before-after", category: "quotes" },
  { id: "arrow-text", category: "quotes" },
  { id: "typewriter", category: "effects" },
  { id: "type-erase", category: "effects" },
  { id: "pop-title", category: "effects" },
  { id: "fade-up", category: "effects" },
] as const satisfies readonly { id: string; category: TextCategory }[];

export const TEXT_TEMPLATES = TEXT_TEMPLATE_LIST.map((t) => t.id);
export type TextTemplate = (typeof TEXT_TEMPLATE_LIST)[number]["id"];

/** The templates the editor had before this version; the others carry a "new" badge. */
export const OLD_TEXT_TEMPLATES: readonly TextTemplate[] = ["big-title", "lower-third", "typewriter", "word-by-word", "quote", "tag", "big-number", "call-to-action"];

export const isTextTemplate = (v: unknown): v is TextTemplate => typeof v === "string" && (TEXT_TEMPLATES as readonly string[]).includes(v);

/** The words a template shows until changed, for the agent (the tab uses the user's language). */
export const TEMPLATE_SAMPLES: Record<TextTemplate, string> = {
  "big-title": "Big title",
  neon: "Open late",
  "gradient-title": "Summer sale",
  "ribbon-title": "Chapter one",
  "underline-title": "The key idea",
  "glitch-title": "System error",
  "lower-third": "Ana López · Designer",
  "name-role": "Ana López\nProduct designer",
  headline: "BREAKING · Prices fall",
  tag: "NEW",
  "word-by-word": "This changes everything",
  "call-to-action": "Subscribe",
  "link-in-bio": "Link in bio ↓",
  question: "What would you do?",
  "speech-bubble": "Hi there!",
  highlight: "The most important part",
  spoiler: "The ending is…",
  "big-number": "+250%",
  "count-up": "+250%",
  countdown: "3",
  "price-tag": "$19.99",
  quote: "“Less, but better”",
  "big-quote": "“Less, but better”",
  "list-3": "• One\n• Two\n• Three",
  "before-after": "Before → After",
  "arrow-text": "Look at this →",
  typewriter: "Hello, world",
  "type-erase": "Hello, world",
  "pop-title": "Wow!",
  "fade-up": "A quiet subtitle",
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
  /** The out-animation (a fade by default) and its length at 30 fps. */
  out?: TextAnimationKind;
  outFrames?: number;
  /** Clip length in seconds, 3 by default. */
  seconds?: number;
  place: "center" | "lower-left" | "top-left" | "lower-center" | "lower-middle";
  align?: "left" | "center";
  /** Letter spacing in em. */
  tracking?: number;
  /** A soft drop shadow (true), or this CSS text-shadow. */
  shadow?: true | string;
  stroke?: string;
  background?: string;
  upper?: boolean;
  gradient?: string;
  box?: "ribbon" | "bubble";
  /** Degrees. */
  rotate?: number;
  lineHeight?: number;
};

const SPECS: Record<TextTemplate, Spec> = {
  "big-title": { font: "Inter", weight: 900, size: 0.11, color: "#ffffff", in: "scale", inFrames: 12, place: "center", tracking: -0.03, shadow: true },
  neon: { font: "Inter", weight: 700, size: 0.1, color: "#E8FFFF", in: "fade", inFrames: 15, place: "center", shadow: "0 0 0.1em #00E5FF, 0 0 0.3em #00E5FF, 0 0 0.6em #00B3FF" },
  "gradient-title": { font: "Inter", weight: 900, size: 0.11, color: "#ffffff", in: "scale", inFrames: 12, place: "center", tracking: -0.03, gradient: "linear-gradient(90deg, #FF6A00, #EE0979)" },
  "ribbon-title": { font: "Inter", weight: 800, size: 0.06, color: "#ffffff", in: "slide-right", inFrames: 12, place: "center", background: "#E63946", box: "ribbon" },
  "underline-title": { font: "Inter", weight: 800, size: 0.08, color: "#ffffff", in: "underline", inFrames: 18, place: "center", shadow: true },
  "glitch-title": { font: "Inter", weight: 900, size: 0.1, color: "#ffffff", in: "fade", inFrames: 6, place: "center", shadow: "0.04em 0 #ff2d55, -0.04em 0 #00e5ff" },
  "lower-third": { font: "Inter", weight: 600, size: 0.045, color: "#ffffff", in: "slide-right", inFrames: 12, place: "lower-left", background: "rgba(0,0,0,0.6)" },
  "name-role": { font: "Inter", weight: 600, size: 0.045, color: "#ffffff", in: "slide-right", inFrames: 12, place: "lower-left", background: "rgba(0,0,0,0.6)", lineHeight: 1.3 },
  headline: { font: "Inter", weight: 800, size: 0.045, color: "#ffffff", in: "slide-right", inFrames: 10, place: "lower-left", background: "#D7263D", upper: true },
  tag: { font: "Inter", weight: 700, size: 0.035, color: "#ffffff", in: "slide-up", inFrames: 10, place: "top-left", tracking: 0.13, background: "#2a78d6", upper: true },
  "word-by-word": { font: "Inter", weight: 800, size: 0.085, color: "#FFD60A", in: "words", inFrames: 18, place: "center", stroke: "#000000" },
  "call-to-action": { font: "Inter", weight: 700, size: 0.055, color: "#ffffff", in: "slide-up", inFrames: 12, place: "lower-center", background: "#ff0033" },
  "link-in-bio": { font: "Inter", weight: 700, size: 0.05, color: "#111111", in: "slide-up", inFrames: 12, place: "lower-center", background: "#ffffff" },
  question: { font: "Inter", weight: 800, size: 0.06, color: "#111111", in: "scale", inFrames: 12, place: "center", background: "#ffffff" },
  "speech-bubble": { font: "Inter", weight: 700, size: 0.055, color: "#111111", in: "scale", inFrames: 10, place: "center", background: "#ffffff", box: "bubble" },
  highlight: { font: "Inter", weight: 800, size: 0.065, color: "#111111", in: "highlight", inFrames: 18, place: "center", background: "#FFE14D" },
  spoiler: { font: "Inter", weight: 700, size: 0.06, color: "#ffffff", in: "spoiler", inFrames: 45, place: "center" },
  "big-number": { font: "Inter", weight: 900, size: 0.16, color: "#22c55e", in: "scale", inFrames: 12, place: "center", tracking: -0.03 },
  "count-up": { font: "Inter", weight: 900, size: 0.14, color: "#ffffff", in: "count", inFrames: 36, place: "center", tracking: -0.03, shadow: true },
  countdown: { font: "Inter", weight: 900, size: 0.25, color: "#ffffff", in: "countdown", inFrames: 90, place: "center", shadow: true, seconds: 4 },
  "price-tag": { font: "Inter", weight: 800, size: 0.07, color: "#111111", in: "scale", inFrames: 10, place: "center", background: "#FFD60A", rotate: -4 },
  quote: { font: "Playfair Display", weight: 700, size: 0.06, color: "#ffffff", in: "blur", inFrames: 15, place: "center" },
  "big-quote": { font: "Playfair Display", weight: 700, size: 0.09, color: "#ffffff", in: "fade", inFrames: 15, place: "center", lineHeight: 1.1 },
  "list-3": { font: "Inter", weight: 700, size: 0.055, color: "#ffffff", in: "words", inFrames: 24, place: "center", align: "left", lineHeight: 1.4, shadow: true },
  "before-after": { font: "Inter", weight: 800, size: 0.065, color: "#ffffff", in: "slide-up", inFrames: 12, place: "center", shadow: true },
  "arrow-text": { font: "Inter", weight: 700, size: 0.055, color: "#FFD60A", in: "slide-left", inFrames: 12, place: "center", stroke: "#000000" },
  typewriter: { font: "JetBrains Mono", weight: 500, size: 0.05, color: "#ffffff", in: "typewriter", inFrames: 24, place: "center" },
  "type-erase": { font: "JetBrains Mono", weight: 500, size: 0.05, color: "#ffffff", in: "typewriter", inFrames: 24, out: "typewriter", outFrames: 18, place: "center" },
  "pop-title": { font: "Inter", weight: 900, size: 0.1, color: "#ffffff", in: "scale", inFrames: 8, place: "center", stroke: "#000000" },
  "fade-up": { font: "Inter", weight: 500, size: 0.045, color: "#ffffff", in: "slide-up", inFrames: 15, place: "lower-middle", shadow: true },
};

export const textCategory = (t: TextTemplate): TextCategory => TEXT_TEMPLATE_LIST.find((x) => x.id === t)!.category;

/** The clip a template makes on `comp`, starting at `from`, with `text` (its sample by default). */
export function textTemplateClip(template: TextTemplate, comp: Pick<Composition, "width" | "height" | "fps">, opts: { text?: string; from?: number; id?: string } = {}): TextClip {
  const s = SPECS[template];
  const { width: W, height: H, fps } = comp;
  const short = Math.min(W, H);
  const fontSize = Math.round(short * s.size);
  const padding = s.background ? Math.round(fontSize * 0.5) : undefined;
  const line = s.lineHeight ?? LINE;
  const lines = (opts.text ?? TEMPLATE_SAMPLES[template]).split("\n").length;
  const boxHeight = fontSize * line * lines + 2 * (padding ?? 0);
  const frames = (n: number) => Math.max(1, Math.round((n * fps) / 30));
  const raw = opts.text ?? TEMPLATE_SAMPLES[template];
  const style: TextStyle = {
    fontFamily: s.font,
    fontSize,
    fontWeight: s.weight,
    color: s.color,
    align: s.align ?? (s.place === "lower-left" || s.place === "top-left" ? "left" : "center"),
    lineHeight: line,
    maxWidth: Math.round(W * 0.88),
    ...(s.tracking ? { letterSpacing: Math.round(fontSize * s.tracking * 10) / 10 } : {}),
    ...(s.shadow === true ? { shadow: `0 ${Math.round(fontSize * 0.125)}px ${Math.round(fontSize * 0.5)}px rgba(0,0,0,0.5)` } : s.shadow ? { shadow: s.shadow } : {}),
    ...(s.stroke ? { stroke: s.stroke } : {}),
    ...(s.background ? { background: s.background, padding, ...(s.box === "ribbon" ? {} : { radius: Math.round((8 * short) / 1080) }) } : {}),
    ...(s.gradient ? { gradient: s.gradient } : {}),
    ...(s.box ? { box: s.box } : {}),
  };
  const transform: Transform =
    s.place === "lower-left"
      ? { x: Math.round(W * 0.06), y: Math.round(H * 0.86 - boxHeight), scale: 1, rotation: 0, anchor: "top-left" }
      : s.place === "top-left"
        ? { x: Math.round(W * 0.07), y: Math.round(H * 0.12), scale: 1, rotation: 0, anchor: "top-left" }
        : s.place === "lower-center"
          ? { x: Math.round(W / 2), y: Math.round(H * 0.86 - boxHeight / 2), scale: 1, rotation: s.rotate ?? 0, anchor: "center" }
          : { x: Math.round(W / 2), y: Math.round(H * (s.place === "lower-middle" ? 0.68 : 0.5)), scale: 1, rotation: s.rotate ?? 0, anchor: "center" };
  return {
    id: opts.id ?? newId("clip"),
    type: "text",
    name: template,
    from: opts.from ?? 0,
    durationInFrames: frames((s.seconds ?? SECONDS) * 30),
    text: s.upper ? raw.toLocaleUpperCase() : raw,
    style,
    transform,
    animation: { in: { kind: s.in, durationInFrames: frames(s.inFrames) }, out: { kind: s.out ?? "fade", durationInFrames: frames(s.outFrames ?? OUT_FRAMES) } },
  };
}

/** A text gradient as the inspector edits it: two stops and the CSS angle. */
export interface TextGradient {
  /** Degrees, as in CSS `linear-gradient(<angle>deg, …)`. */
  angle: number;
  from: string;
  to: string;
}

export const DEFAULT_TEXT_GRADIENT: TextGradient = { angle: 90, from: "#FF6A00", to: "#EE0979" };

/** Reads a gradient back into its two stops and angle; null for anything else (radial, 3 stops…). */
export function parseTextGradient(css: string | undefined): TextGradient | null {
  const m = /^\s*linear-gradient\((.*)\)\s*$/i.exec(css ?? "");
  if (!m) return null;
  const parts = splitTopLevel(m[1]);
  const angle = parts.length === 3 ? /^(-?\d+(?:\.\d+)?)deg$/i.exec(parts[0].trim()) : null;
  return angle ? { angle: Number(angle[1]), from: parts[1].trim(), to: parts[2].trim() } : null;
}

/** Commas that separate the gradient's arguments, not the ones inside rgba(...). */
function splitTopLevel(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      out.push(args.slice(start, i));
      start = i + 1;
    }
  }
  out.push(args.slice(start));
  return out;
}

export function textGradientCss(g: TextGradient): string {
  return `linear-gradient(${g.angle}deg, ${g.from}, ${g.to})`;
}

/** The background a box shape gets when the text has none, so choosing it shows something. */
export const BOX_DEFAULT_BACKGROUND: Record<"ribbon" | "bubble", string> = { ribbon: "#E63946", bubble: "#ffffff" };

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
