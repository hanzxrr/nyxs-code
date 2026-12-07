// How each word of a caption page looks at a moment: the word being said (its colour, a pill
// behind it, a pop in size, a glow, a slant), the words around it (dimmed, or not shown yet when
// words appear as they're said), a karaoke fill and a gradient. engine/captions.tsx draws the
// video's captions with it (player and render alike) and the Subtitles tab draws its cards with
// it, so a card shows what the clip will. Two byte-identical copies: this one in the runtime and
// src/lib/video/captionLook.ts in the app (a vitest test keeps them equal). No imports.

type Css = Record<string, string | number>;

/** The look of the word being said. Sizes are in em, so they follow the caption's font size. */
export interface CaptionActiveLook {
  color?: string;
  /** A pill behind the word. */
  background?: string;
  /** 1 = the size of the other words. */
  scale?: number;
  /** Pill corners, em. */
  radius?: number;
  /** Pill padding left and right, em. */
  padding?: number;
  /** A coloured glow around the word. */
  glow?: string;
  /** Slant, degrees (a marker stroke). */
  skew?: number;
}

export interface CaptionLookInput {
  mode: "line" | "word-highlight" | "karaoke";
  highlightColor?: string;
  active?: CaptionActiveLook;
  /** Opacity of the words not being said (karaoke: the ones not sung yet). */
  dim?: number;
  /** Words show up as they're said. */
  reveal?: boolean;
  /** A CSS gradient the words are painted with. */
  gradient?: string;
}

export interface CaptionToken {
  text: string;
  fromMs: number;
  toMs: number;
}

export interface CaptionWord {
  /** The word without its leading space: words are inline blocks (to scale or carry a pill), and
   *  a line can only wrap at the plain spaces drawn between them. */
  text: string;
  /** A space goes before it. */
  space: boolean;
  css: Css;
  /** Karaoke: how much of the word is filled, 0 to 1, drawn as a clipped copy in `fillColor`. */
  fill?: number;
  fillColor?: string;
}

const DEFAULT_HIGHLIGHT = "#FFD60A";

/** Whether the look needs each word on its own (any per-word change), or the page can be one run of text. */
export function captionNeedsWords(look: CaptionLookInput): boolean {
  return look.mode !== "line" || !!look.reveal || !!look.gradient || look.dim !== undefined;
}

/** The words of a page at `ms`: each with its CSS, and the karaoke fill when there is one. */
export function captionWords(look: CaptionLookInput, tokens: CaptionToken[], ms: number): CaptionWord[] {
  const highlight = look.active?.color ?? look.highlightColor ?? DEFAULT_HIGHLIGHT;
  return tokens.map((token, i) => {
    const text = token.text.trimStart();
    const space = i > 0;
    const said = ms >= token.toMs;
    const saying = ms >= token.fromMs && ms < token.toMs;
    const css: Css = { display: "inline-block" };
    if (look.gradient) {
      css.backgroundImage = look.gradient;
      css.WebkitBackgroundClip = "text";
      css.backgroundClip = "text";
      css.color = "transparent";
    }
    if (look.reveal && !said && !saying) css.visibility = "hidden";
    if (look.mode === "karaoke") {
      const fill = said ? 1 : saying ? (ms - token.fromMs) / Math.max(1, token.toMs - token.fromMs) : 0;
      if (look.dim !== undefined && fill === 0) css.opacity = look.dim;
      return { text, space, css, fill: Math.round(fill * 1000) / 1000, fillColor: highlight };
    }
    if (look.mode === "word-highlight" && saying) {
      Object.assign(css, activeCss(look.active, highlight));
    } else if (look.dim !== undefined && !saying) {
      css.opacity = look.dim;
    }
    return { text, space, css };
  });
}

/** The CSS of the word being said. */
function activeCss(active: CaptionActiveLook | undefined, highlight: string): Css {
  const css: Css = { color: highlight };
  if (!active) return css;
  const transforms: string[] = [];
  if (active.scale && active.scale !== 1) transforms.push(`scale(${active.scale})`);
  if (active.skew) transforms.push(`skewX(${active.skew}deg)`);
  if (transforms.length) {
    css.transform = transforms.join(" ");
    css.transformOrigin = "50% 60%";
  }
  // A transform doesn't move the words around it: a bigger word would cover the spaces beside
  // it. Its growth, for a word of about two and a half em, goes to its sides as margin.
  if (active.scale && active.scale > 1) css.margin = `0 ${Math.round((active.scale - 1) * 1.25 * 1000) / 1000}em`;
  if (active.background) {
    css.backgroundColor = active.background;
    css.borderRadius = `${active.radius ?? 0.18}em`;
    css.padding = `0.04em ${active.padding ?? 0.16}em`;
    // The outline is for words over the picture: on a pill it only thickens the letters.
    css.WebkitTextStroke = "0";
    css.textShadow = "none";
  }
  if (active.glow) css.textShadow = `0 0 0.22em ${active.glow}, 0 0 0.6em ${active.glow}`;
  return css;
}
