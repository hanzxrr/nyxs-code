import type { CSSProperties } from "react";
import type { CaptionAnimation, CaptionsClip, Composition, TextStyle, Transform } from "./timelineSchema";

/**
 * Ready-made caption looks, the ones the Subtitles tab shows as cards. One definition drives the
 * card, the clip the panel builds and the agent's `captions` tool, so all three agree.
 */

export type CaptionStyleId =
  | "classic"
  | "yellow"
  | "karaoke"
  | "one-word"
  | "box"
  | "podcast"
  | "shorts"
  | "serif"
  | "neon"
  | "typewriter"
  | "outline"
  | "minimal";

export interface CaptionStyleDef {
  id: CaptionStyleId;
  /** Google Fonts family, loaded by the player and the render alike. */
  font: string;
  /** Font size as a share of the composition's short side. */
  size: number;
  weight: number;
  color: string;
  stroke?: string;
  shadow?: string;
  background?: string;
  /** Padding as a share of the short side. */
  padding?: number;
  /** px, at most 8 (the app's corner rule). */
  radius?: number;
  /** Letter spacing as a share of the short side. */
  letterSpacing?: number;
  lineHeight?: number;
  uppercase?: boolean;
  mode: CaptionsClip["mode"];
  highlight?: string;
  maxWords?: number;
  animation: CaptionAnimation;
  /** Where the block sits: 0 = top, 1 = bottom of the frame. */
  y: number;
  /** Share of the width the words may use. */
  maxWidth?: number;
}

const SOFT_SHADOW = "0 4px 18px rgba(0,0,0,0.55)";
const POP_SHADOW = "0 6px 24px rgba(0,0,0,0.6)";
const WHITE = "#FFFFFF";

export const CAPTION_STYLES: CaptionStyleDef[] = [
  {
    id: "classic",
    font: "Inter",
    size: 0.058,
    weight: 800,
    color: WHITE,
    stroke: "#000000",
    shadow: SOFT_SHADOW,
    mode: "line",
    animation: "none",
    y: 0.84,
  },
  {
    id: "yellow",
    font: "Inter",
    size: 0.058,
    weight: 800,
    color: WHITE,
    stroke: "#000000",
    shadow: SOFT_SHADOW,
    mode: "word-highlight",
    highlight: "#FFD60A",
    animation: "none",
    y: 0.84,
  },
  {
    id: "karaoke",
    font: "Inter",
    size: 0.058,
    weight: 800,
    color: WHITE,
    stroke: "#000000",
    shadow: SOFT_SHADOW,
    mode: "karaoke",
    highlight: "#FFD60A",
    animation: "none",
    y: 0.84,
  },
  {
    id: "one-word",
    font: "Anton",
    size: 0.092,
    weight: 400,
    color: WHITE,
    stroke: "#000000",
    shadow: POP_SHADOW,
    uppercase: true,
    mode: "line",
    maxWords: 1,
    animation: "bounce",
    y: 0.5,
    lineHeight: 1.05,
    maxWidth: 0.9,
  },
  {
    id: "box",
    font: "Inter",
    size: 0.05,
    weight: 700,
    color: WHITE,
    background: "rgba(0,0,0,0.62)",
    padding: 0.012,
    radius: 8,
    mode: "line",
    animation: "none",
    y: 0.82,
    maxWidth: 0.8,
  },
  {
    id: "podcast",
    font: "Poppins",
    size: 0.046,
    weight: 700,
    color: WHITE,
    background: "#7C3AED",
    padding: 0.014,
    radius: 8,
    mode: "line",
    animation: "none",
    y: 0.82,
    maxWidth: 0.8,
  },
  {
    id: "shorts",
    font: "Anton",
    size: 0.079,
    weight: 400,
    color: WHITE,
    stroke: "#000000",
    shadow: POP_SHADOW,
    uppercase: true,
    mode: "line",
    maxWords: 2,
    animation: "pop",
    y: 0.6,
    lineHeight: 1.05,
    maxWidth: 0.9,
  },
  {
    id: "serif",
    font: "Playfair Display",
    size: 0.058,
    weight: 600,
    color: "#F5EFE4",
    shadow: "0 2px 10px rgba(0,0,0,0.55)",
    mode: "line",
    animation: "none",
    y: 0.82,
  },
  {
    id: "neon",
    font: "Bebas Neue",
    size: 0.072,
    weight: 400,
    color: "#FF3FA4",
    shadow: "0 0 12px #FF3FA4, 0 0 32px #FF3FA4, 0 0 60px rgba(255,63,164,0.55)",
    letterSpacing: 0.0025,
    uppercase: true,
    mode: "line",
    animation: "none",
    y: 0.5,
    lineHeight: 1.05,
  },
  {
    id: "typewriter",
    font: "Space Mono",
    size: 0.044,
    weight: 400,
    color: "#E9E9E9",
    shadow: "0 1px 6px rgba(0,0,0,0.6)",
    mode: "line",
    animation: "typewriter",
    y: 0.5,
  },
  {
    id: "outline",
    font: "Montserrat",
    size: 0.055,
    weight: 800,
    color: WHITE,
    stroke: "#7C5CFF",
    mode: "line",
    animation: "none",
    y: 0.82,
  },
  {
    id: "minimal",
    font: "Inter",
    size: 0.043,
    weight: 500,
    color: "rgba(255,255,255,0.92)",
    shadow: "0 2px 8px rgba(0,0,0,0.65)",
    mode: "line",
    animation: "none",
    y: 0.9,
  },
];

export const CAPTION_STYLE_IDS = CAPTION_STYLES.map((s) => s.id);

/** The key of each style's name in the locales' `videoLibrary.captionStyles`. */
export const CAPTION_STYLE_LABEL_KEY: Record<CaptionStyleId, string> = {
  classic: "classic",
  yellow: "yellow",
  karaoke: "karaoke",
  "one-word": "oneWord",
  box: "box",
  podcast: "podcast",
  shorts: "shorts",
  serif: "serif",
  neon: "neon",
  typewriter: "typewriter",
  outline: "outline",
  minimal: "minimal",
};

export function captionStyleById(id: string): CaptionStyleDef | undefined {
  return CAPTION_STYLES.find((s) => s.id === id);
}

/** The clip fields a style sets: its text look, mode, words per page and way on screen. */
export interface CaptionStyleFields {
  style: TextStyle;
  mode: CaptionsClip["mode"];
  highlightColor?: string;
  maxWords?: number;
  animation: CaptionAnimation;
  uppercase?: boolean;
  transform: Transform;
}

export function captionStyleFields(def: CaptionStyleDef, comp: Pick<Composition, "width" | "height">): CaptionStyleFields {
  const short = Math.min(comp.width, comp.height);
  const style: TextStyle = {
    fontFamily: def.font,
    fontSize: Math.max(12, Math.round(short * def.size)),
    fontWeight: def.weight,
    color: def.color,
    align: "center",
    lineHeight: def.lineHeight ?? 1.15,
    ...(def.stroke ? { stroke: def.stroke } : {}),
    ...(def.shadow ? { shadow: def.shadow } : {}),
    ...(def.background ? { background: def.background } : {}),
    ...(def.padding ? { padding: Math.round(short * def.padding) } : {}),
    ...(def.radius ? { radius: def.radius } : {}),
    ...(def.letterSpacing ? { letterSpacing: Math.round(short * def.letterSpacing) } : {}),
    maxWidth: Math.round(comp.width * (def.maxWidth ?? 0.84)),
  };
  return {
    style,
    mode: def.mode,
    ...(def.highlight ? { highlightColor: def.highlight } : {}),
    ...(def.maxWords ? { maxWords: def.maxWords } : {}),
    animation: def.animation,
    ...(def.uppercase ? { uppercase: true } : {}),
    transform: { x: Math.round(comp.width / 2), y: Math.round(comp.height * def.y), scale: 1, rotation: 0 },
  };
}

/** The style the panel applies to a captions clip: what the style sets, everything else kept. */
export function withCaptionStyle(clip: CaptionsClip, def: CaptionStyleDef, comp: Pick<Composition, "width" | "height">): CaptionsClip {
  const f = captionStyleFields(def, comp);
  // Everything a style doesn't set goes away, so a box never keeps the previous style's highlight.
  const { highlightColor: _highlight, maxWords: _words, uppercase: _caps, ...kept } = clip;
  return {
    ...kept,
    style: f.style,
    mode: f.mode,
    animation: f.animation,
    ...(f.highlightColor ? { highlightColor: f.highlightColor } : {}),
    ...(f.maxWords ? { maxWords: f.maxWords } : {}),
    ...(f.uppercase ? { uppercase: true } : {}),
    transform: f.transform,
  };
}

/** Card scale: the preview shows the style at 300 px per composition short side. */
const CARD_PER_SHORT = 300;
const CARD_OF_1080 = CARD_PER_SHORT / 1080;

/** CSS for a card's sample, derived from the real size so the card tells the truth. */
export function captionCardLook(def: CaptionStyleDef): CSSProperties {
  const font = Math.round(def.size * CARD_PER_SHORT);
  const realFont = Math.round(def.size * 1080);
  const stroke = def.stroke ? Math.max(0.8, Math.round(Math.max(1, Math.round(realFont / 28)) * 2 * CARD_OF_1080 * 10) / 10) : 0;
  return {
    fontFamily: `"${def.font}", Inter, system-ui, sans-serif`,
    fontSize: `${font}px`,
    fontWeight: def.weight,
    color: def.color,
    lineHeight: def.lineHeight ?? 1.15,
    letterSpacing: def.letterSpacing ? `${Math.round(def.letterSpacing * CARD_PER_SHORT * 10) / 10}px` : undefined,
    textShadow: def.shadow,
    background: def.background,
    padding: def.padding ? `${Math.max(2, Math.round(def.padding * CARD_PER_SHORT))}px ${Math.max(3, Math.round(def.padding * CARD_PER_SHORT * 1.6))}px` : undefined,
    borderRadius: def.radius ? `${Math.max(3, Math.round(def.radius * 0.5))}px` : undefined,
    WebkitTextStroke: stroke ? `${stroke}px ${def.stroke}` : undefined,
    paintOrder: stroke ? "stroke fill" : undefined,
    textTransform: def.uppercase ? "uppercase" : undefined,
    boxSizing: "border-box",
  };
}

/** Where the card shows the sample: near the bottom, centered, or very low. */
export function captionCardPosition(def: CaptionStyleDef): "mid" | "low" | "base" {
  if (def.y <= 0.55) return "mid";
  if (def.y >= 0.88) return "low";
  return "base";
}
