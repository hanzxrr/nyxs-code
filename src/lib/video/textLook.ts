// The newer text animations and boxes, as plain CSS values: an underline that draws itself, a
// marker sweeping behind the words, a number counting up or down, a spoiler bar pulled away, a
// ribbon or speech-bubble box. engine/text.tsx draws them (player and render alike) and the
// media bin's Text tab draws its cards with them. Two byte-identical copies: this one in the
// runtime and src/lib/video/textLook.ts in the app (a vitest test keeps them equal). No imports.

export type TextFx = "underline" | "highlight" | "count" | "countdown" | "spoiler";
export const TEXT_FX: readonly TextFx[] = ["underline", "highlight", "count", "countdown", "spoiler"];
export type TextBox = "ribbon" | "bubble";

type Css = Record<string, string | number>;

const NUMBER = /\d+(?:[.,]\d+)?/;

/** The text with its first number at `shown` (0 to 1) of its value, keeping its decimals and separator. */
export function countText(text: string, shown: number): string {
  const m = NUMBER.exec(text);
  if (!m) return text;
  const sep = /[.,]/.exec(m[0])?.[0];
  const decimals = sep ? m[0].split(sep)[1].length : 0;
  const value = Number(m[0].replace(",", "."));
  const scale = 10 ** decimals;
  const now = (Math.floor(value * Math.max(0, Math.min(1, shown)) * scale) / scale).toFixed(decimals);
  return text.slice(0, m.index) + (sep ? now.replace(".", sep) : now) + text.slice(m.index + m[0].length);
}

/** The text with its first whole number counted down to 0 as `p` goes from 0 to 1. */
export function countdownText(text: string, p: number): string {
  const m = /\d+/.exec(text);
  if (!m) return text;
  const n = Number(m[0]);
  const now = p >= 1 ? 0 : Math.min(n, Math.ceil(n * (1 - Math.max(0, p))));
  return text.slice(0, m.index) + String(now) + text.slice(m.index + m[0].length);
}

/** The layer an effect draws in the text's own box, at `shown` (0 hidden to 1 complete). */
export function fxLayer(fx: TextFx, shown: number, colors: { text: string; marker?: string }): { css: Css; behind: boolean } | null {
  const s = Math.max(0, Math.min(1, shown));
  switch (fx) {
    case "underline":
      return { behind: false, css: { position: "absolute", left: 0, bottom: "-0.08em", height: "0.09em", width: `${(s * 100).toFixed(3)}%`, background: colors.text, borderRadius: "0.05em" } };
    case "highlight":
      return {
        behind: true,
        css: {
          position: "absolute",
          left: "-0.15em",
          top: "0.18em",
          bottom: "0.02em",
          width: `calc(${(s * 100).toFixed(3)}% + ${(0.3 * s).toFixed(3)}em)`,
          background: colors.marker ?? "#FFE14D",
          borderRadius: "0.12em",
          transform: "skewX(-8deg)",
        },
      };
    case "spoiler":
      // A solid bar over the words, pulled away to the right.
      return { behind: false, css: { position: "absolute", inset: "-0.05em -0.1em", background: colors.text, borderRadius: "0.1em", clipPath: `inset(0 0 0 ${(s * 100).toFixed(3)}%)` } };
    default:
      return null;
  }
}

/** What a box shape adds to the text's box, and the bubble's tail. */
export function boxLook(box: TextBox | undefined, background: string | undefined): { box: Css; tail: Css | null } {
  if (box === "ribbon") return { box: { clipPath: "polygon(0 0, 100% 0, calc(100% - 0.45em) 50%, 100% 100%, 0 100%, 0.45em 50%)" }, tail: null };
  if (box === "bubble") {
    return {
      box: { position: "relative" },
      tail: { position: "absolute", left: "0.9em", bottom: "-0.55em", width: "0.9em", height: "0.6em", background: background ?? "#ffffff", clipPath: "polygon(0 0, 100% 0, 15% 100%)" },
    };
  }
  return { box: {}, tail: null };
}

/** The words painted with a gradient instead of a colour. */
export function gradientFill(gradient: string): Css {
  return { backgroundImage: gradient, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent" };
}
