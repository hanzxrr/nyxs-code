import type { CSSProperties } from "react";
import type { CaptionActiveStyle, CaptionAnimation, CaptionsClip, Composition, TextStyle, Transform } from "./timelineSchema";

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
  | "minimal"
  | "hormozi"
  | "mrbeast"
  | "pill-purple"
  | "pill-green"
  | "reveal"
  | "focus"
  | "gradient"
  | "comic"
  | "marker"
  | "film"
  | "retro"
  | "glow";

export interface CaptionStyleDef {
  id: CaptionStyleId;
  /** Google Fonts family, loaded by the player and the render alike. */
  font: string;
  /** Font size as a share of the composition's short side. */
  size: number;
  weight: number;
  color: string;
  stroke?: string;
  /** Outline width as a share of the font size (about 0.07 when unset). */
  strokeWidth?: number;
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
  /** The word being said (word-highlight mode). */
  active?: CaptionActiveStyle;
  /** Opacity of the words not being said. */
  dim?: number;
  /** Words show up as they're said. */
  reveal?: boolean;
  /** The whole caption slanted, degrees. */
  tilt?: number;
  /** A CSS gradient the words are painted with. */
  gradient?: string;
  /** Where the block sits: 0 = top, 1 = bottom of the frame. */
  y: number;
  /** Share of the width the words may use. */
  maxWidth?: number;
}

const SOFT_SHADOW = "0 6px 22px rgba(0,0,0,0.5)";
const WHITE = "#FFFFFF";
const BLACK = "#000000";
/** The thick, punchy look of short-form captions: heavy face, wide black outline, soft shadow. */
const PUNCH = { color: WHITE, stroke: BLACK, strokeWidth: 0.09, shadow: SOFT_SHADOW } as const;

export const CAPTION_STYLES: CaptionStyleDef[] = [
  // The first twelve: the original looks, rebuilt.
  { id: "classic", font: "Montserrat", size: 0.054, weight: 800, color: WHITE, stroke: BLACK, strokeWidth: 0.075, shadow: SOFT_SHADOW, mode: "line", animation: "none", y: 0.82 },
  { id: "yellow", font: "Montserrat", size: 0.062, weight: 900, ...PUNCH, uppercase: true, mode: "word-highlight", highlight: "#FFE600", active: { scale: 1.12 }, maxWords: 3, animation: "pop", y: 0.78 },
  { id: "karaoke", font: "Poppins", size: 0.054, weight: 800, color: WHITE, stroke: BLACK, strokeWidth: 0.075, shadow: SOFT_SHADOW, mode: "karaoke", highlight: "#FFE600", dim: 0.7, animation: "none", y: 0.82 },
  { id: "one-word", font: "Anton", size: 0.11, weight: 400, ...PUNCH, strokeWidth: 0.06, uppercase: true, mode: "line", maxWords: 1, animation: "bounce", y: 0.76, lineHeight: 1.05, maxWidth: 0.9 },
  { id: "box", font: "Inter", size: 0.05, weight: 700, color: WHITE, background: "rgba(0,0,0,0.72)", padding: 0.016, radius: 8, mode: "line", animation: "fade", y: 0.82, maxWidth: 0.8 },
  { id: "podcast", font: "Poppins", size: 0.05, weight: 700, color: WHITE, background: "#14121F", padding: 0.016, radius: 8, mode: "word-highlight", highlight: WHITE, active: { background: "#7C3AED", radius: 0.22, padding: 0.18 }, maxWords: 5, animation: "fade", y: 0.82, maxWidth: 0.84 },
  { id: "shorts", font: "Anton", size: 0.095, weight: 400, ...PUNCH, strokeWidth: 0.065, uppercase: true, mode: "word-highlight", highlight: "#4ADE80", active: { scale: 1.08 }, maxWords: 2, animation: "pop", y: 0.78, lineHeight: 1.05, maxWidth: 0.9 },
  { id: "serif", font: "Playfair Display", size: 0.06, weight: 600, color: "#F7F0E3", shadow: "0 3px 16px rgba(0,0,0,0.6)", mode: "line", animation: "fade", y: 0.82 },
  { id: "neon", font: "Bebas Neue", size: 0.09, weight: 400, color: WHITE, shadow: "0 0 8px #FF3FA4, 0 0 26px #FF3FA4, 0 0 60px rgba(255,63,164,0.7)", letterSpacing: 0.004, uppercase: true, mode: "word-highlight", highlight: "#FFD1EA", maxWords: 3, animation: "fade", y: 0.78, lineHeight: 1.05 },
  { id: "typewriter", font: "Space Mono", size: 0.046, weight: 700, color: "#F2F2F2", background: "rgba(0,0,0,0.7)", padding: 0.014, radius: 4, mode: "line", maxWords: 5, animation: "typewriter", y: 0.8, maxWidth: 0.84 },
  { id: "outline", font: "Montserrat", size: 0.064, weight: 900, color: "transparent", stroke: WHITE, strokeWidth: 0.05, uppercase: true, mode: "word-highlight", highlight: WHITE, maxWords: 3, animation: "pop", y: 0.78 },
  { id: "minimal", font: "Inter", size: 0.046, weight: 600, color: WHITE, shadow: "0 2px 10px rgba(0,0,0,0.7)", mode: "word-highlight", highlight: WHITE, dim: 0.55, maxWords: 6, animation: "fade", y: 0.86 },
  // Twelve more.
  { id: "hormozi", font: "Montserrat", size: 0.07, weight: 900, ...PUNCH, uppercase: true, mode: "word-highlight", highlight: "#FFE600", active: { scale: 1.15 }, maxWords: 3, animation: "pop", y: 0.78 },
  { id: "mrbeast", font: "Luckiest Guy", size: 0.075, weight: 400, color: WHITE, stroke: BLACK, strokeWidth: 0.1, shadow: "0 8px 0 #000000", letterSpacing: 0.004, uppercase: true, mode: "word-highlight", highlight: "#FFE600", active: { scale: 1.2 }, maxWords: 3, tilt: -3, animation: "pop", y: 0.78, lineHeight: 1.1 },
  { id: "pill-purple", font: "Poppins", size: 0.058, weight: 800, color: WHITE, stroke: BLACK, strokeWidth: 0.05, shadow: SOFT_SHADOW, uppercase: true, mode: "word-highlight", highlight: WHITE, active: { background: "#7C3AED", radius: 0.22, padding: 0.2, scale: 1.05 }, maxWords: 3, animation: "pop", y: 0.78 },
  { id: "pill-green", font: "Poppins", size: 0.058, weight: 800, color: WHITE, stroke: BLACK, strokeWidth: 0.05, shadow: SOFT_SHADOW, uppercase: true, mode: "word-highlight", highlight: WHITE, active: { background: "#16A34A", radius: 0.22, padding: 0.2, scale: 1.05 }, maxWords: 3, animation: "pop", y: 0.78 },
  { id: "reveal", font: "Inter", size: 0.064, weight: 800, ...PUNCH, strokeWidth: 0.075, mode: "word-highlight", highlight: WHITE, reveal: true, maxWords: 3, animation: "pop", y: 0.78 },
  { id: "focus", font: "Inter", size: 0.054, weight: 700, color: WHITE, shadow: "0 2px 12px rgba(0,0,0,0.6)", mode: "word-highlight", highlight: WHITE, active: { scale: 1.06 }, dim: 0.4, maxWords: 5, animation: "fade", y: 0.8 },
  { id: "gradient", font: "Poppins", size: 0.068, weight: 900, color: WHITE, gradient: "linear-gradient(90deg, #FF5CA8, #FFB347)", uppercase: true, mode: "line", maxWords: 3, animation: "pop", y: 0.78 },
  { id: "comic", font: "Bangers", size: 0.085, weight: 400, color: "#FFE14D", stroke: BLACK, strokeWidth: 0.09, shadow: "0 7px 0 #000000", letterSpacing: 0.003, uppercase: true, mode: "line", maxWords: 3, tilt: -4, animation: "bounce", y: 0.78 },
  { id: "marker", font: "Inter", size: 0.058, weight: 800, ...PUNCH, strokeWidth: 0.06, mode: "word-highlight", highlight: "#111111", active: { background: "#FFE600", radius: 0.06, padding: 0.12, skew: -6 }, maxWords: 4, animation: "none", y: 0.8 },
  { id: "film", font: "Inter", size: 0.04, weight: 500, color: WHITE, stroke: BLACK, strokeWidth: 0.04, shadow: "0 2px 4px rgba(0,0,0,0.8)", mode: "line", animation: "none", y: 0.9, maxWidth: 0.86 },
  { id: "retro", font: "Anton", size: 0.09, weight: 400, color: "#FFE600", shadow: "4px 4px 0 #FF3B30, 8px 8px 0 #000000", uppercase: true, mode: "line", maxWords: 2, animation: "pop", y: 0.78, lineHeight: 1.05 },
  { id: "glow", font: "Montserrat", size: 0.062, weight: 800, color: WHITE, stroke: BLACK, strokeWidth: 0.06, shadow: SOFT_SHADOW, mode: "word-highlight", highlight: WHITE, active: { glow: "#22D3EE", scale: 1.08 }, maxWords: 3, animation: "pop", y: 0.78 },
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
  hormozi: "hormozi",
  mrbeast: "mrbeast",
  "pill-purple": "pillPurple",
  "pill-green": "pillGreen",
  reveal: "reveal",
  focus: "focus",
  gradient: "gradient",
  comic: "comic",
  marker: "marker",
  film: "film",
  retro: "retro",
  glow: "glow",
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
  active?: CaptionActiveStyle;
  dim?: number;
  reveal?: boolean;
  tilt?: number;
  transform: Transform;
}

export function captionStyleFields(def: CaptionStyleDef, comp: Pick<Composition, "width" | "height">): CaptionStyleFields {
  const short = Math.min(comp.width, comp.height);
  const fontSize = Math.max(12, Math.round(short * def.size));
  const style: TextStyle = {
    fontFamily: def.font,
    fontSize,
    fontWeight: def.weight,
    color: def.color,
    align: "center",
    lineHeight: def.lineHeight ?? 1.15,
    ...(def.stroke ? { stroke: def.stroke } : {}),
    ...(def.stroke && def.strokeWidth ? { strokeWidth: Math.max(1, Math.round(fontSize * def.strokeWidth)) } : {}),
    ...(def.gradient ? { gradient: def.gradient } : {}),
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
    ...(def.active ? { active: { ...def.active } } : {}),
    ...(def.dim !== undefined ? { dim: def.dim } : {}),
    ...(def.reveal ? { reveal: true } : {}),
    ...(def.tilt ? { tilt: def.tilt } : {}),
    transform: { x: Math.round(comp.width / 2), y: Math.round(comp.height * def.y), scale: 1, rotation: 0 },
  };
}

/** The style the panel applies to a captions clip: what the style sets, everything else kept. */
export function withCaptionStyle(clip: CaptionsClip, def: CaptionStyleDef, comp: Pick<Composition, "width" | "height">): CaptionsClip {
  const f = captionStyleFields(def, comp);
  // Everything a style doesn't set goes away, so a box never keeps the previous style's highlight.
  const { highlightColor: _highlight, maxWords: _words, uppercase: _caps, active: _active, dim: _dim, reveal: _reveal, tilt: _tilt, ...kept } = clip;
  return {
    ...kept,
    style: f.style,
    mode: f.mode,
    animation: f.animation,
    ...(f.highlightColor ? { highlightColor: f.highlightColor } : {}),
    ...(f.maxWords ? { maxWords: f.maxWords } : {}),
    ...(f.uppercase ? { uppercase: true } : {}),
    ...(f.active ? { active: f.active } : {}),
    ...(f.dim !== undefined ? { dim: f.dim } : {}),
    ...(f.reveal ? { reveal: true } : {}),
    ...(f.tilt ? { tilt: f.tilt } : {}),
    transform: f.transform,
  };
}

/** Card scale: the preview shows the style at 300 px per composition short side. */
const CARD_PER_SHORT = 300;
const CARD_OF_1080 = CARD_PER_SHORT / 1080;

/** A CSS length list (a shadow) at the card's scale. */
function cardPx(css: string): string {
  return css.replace(/(-?\d+(?:\.\d+)?)px/g, (_, n: string) => `${Math.round(Number(n) * CARD_OF_1080 * 10) / 10}px`);
}

/** CSS for a card's sample block, derived from the real sizes so the card tells the truth. The
 *  words inside are drawn by `captionWords`, as on the video. */
export function captionCardLook(def: CaptionStyleDef): CSSProperties {
  const font = Math.round(def.size * CARD_PER_SHORT * 10) / 10;
  const realFont = Math.round(def.size * 1080);
  const stroke = def.stroke ? Math.max(0.6, Math.round(realFont * (def.strokeWidth ?? 0.074) * CARD_OF_1080 * 10) / 10) : 0;
  return {
    fontFamily: `"${def.font}", Inter, system-ui, sans-serif`,
    fontSize: `${font}px`,
    fontWeight: def.weight,
    color: def.color,
    lineHeight: def.lineHeight ?? 1.15,
    letterSpacing: def.letterSpacing ? `${Math.round(def.letterSpacing * CARD_PER_SHORT * 10) / 10}px` : undefined,
    textShadow: def.shadow ? cardPx(def.shadow) : undefined,
    background: def.background,
    padding: def.padding ? `${Math.max(2, Math.round(def.padding * CARD_PER_SHORT))}px ${Math.max(3, Math.round(def.padding * CARD_PER_SHORT * 1.6))}px` : undefined,
    borderRadius: def.radius ? `${Math.max(2, Math.round(def.radius * CARD_OF_1080 * 2))}px` : undefined,
    WebkitTextStroke: stroke ? `${stroke}px ${def.stroke}` : undefined,
    paintOrder: stroke ? "stroke fill" : undefined,
    textTransform: def.uppercase ? "uppercase" : undefined,
    transform: def.tilt ? `rotate(${def.tilt}deg)` : undefined,
    boxSizing: "border-box",
  };
}

/** Where the card shows the sample: near the bottom, centered, or very low. */
export function captionCardPosition(def: CaptionStyleDef): "mid" | "low" | "base" {
  if (def.y <= 0.55) return "mid";
  if (def.y >= 0.88) return "low";
  return "base";
}
