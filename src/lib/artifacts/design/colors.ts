// Colors as the inspector and the selection strip show them: CSS colors to #rrggbb (with alpha),
// and contrast between text and its ground (WCAG).

/** `rgb(…)`, `rgba(…)` or a hex as `#rrggbb`, plus its alpha (0–1); null for anything else. */
export function parseColor(css: string): { hex: string; alpha: number } | null {
  const s = css.trim().toLowerCase();
  const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    const hex = `#${[m[1], m[2], m[3]].map((n) => Math.round(Number(n)).toString(16).padStart(2, "0")).join("")}`;
    return { hex, alpha: a };
  }
  const h = /^#([0-9a-f]{3,8})$/.exec(s);
  if (h) {
    let v = h[1];
    if (v.length === 3 || v.length === 4) v = [...v].map((c) => c + c).join("");
    return { hex: `#${v.slice(0, 6)}`, alpha: v.length === 8 ? parseInt(v.slice(6, 8), 16) / 255 : 1 };
  }
  if (s === "transparent") return { hex: "#000000", alpha: 0 };
  return null;
}

export const toHex = (css: string) => parseColor(css)?.hex ?? "#000000";

/** A hex with an alpha as CSS (`#rrggbb` when opaque). */
export function withAlpha(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${a}`;
}

function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

/** The contrast ratio of two colors (1–21). */
export function contrast(a: string, b: string): number {
  const la = luminance(toHex(a));
  const lb = luminance(toHex(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The contrast a text needs: 3:1 when large (24px, or 18.66px bold), else 4.5:1. */
export function minContrast(fontSize: number, fontWeight: number): number {
  return fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700) ? 3 : 4.5;
}

/** A readable shade of `color` on `ground` (`min`:1), darker or lighter, as "Use a readable shade". */
export function readableShade(color: string, ground: string, min = 4.5): string {
  const base = toHex(color);
  const dark = luminance(toHex(ground)) > 0.4;
  for (let k = 0; k <= 1.0001; k += 0.05) {
    const c = [1, 3, 5].map((i) => {
      const n = parseInt(base.slice(i, i + 2), 16);
      const v = dark ? n * (1 - k) : n + (255 - n) * k;
      return Math.round(v).toString(16).padStart(2, "0");
    });
    const hex = `#${c.join("")}`;
    if (contrast(hex, ground) >= min) return hex;
  }
  return dark ? "#000000" : "#ffffff";
}

export interface Gradient {
  kind: "linear" | "radial";
  /** Degrees, for a linear one (0 is upward, 90 to the right). */
  angle: number;
  stops: { color: string; at: number }[];
}

/** Splits at the commas that aren't inside parentheses. */
function topLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const SIDES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270, "top right": 45, "right top": 45, "bottom right": 135, "right bottom": 135, "bottom left": 225, "left bottom": 225, "top left": 315, "left top": 315 };

/** A fill's gradient (the first in a background-image), as the color editor shows it. */
export function parseGradient(css: string): Gradient | null {
  const m = /(linear|radial)-gradient\((.*)\)/i.exec(css ?? "");
  if (!m) return null;
  const parts = topLevel(m[2]);
  let angle = 180;
  if (m[1].toLowerCase() === "linear" && parts.length) {
    const head = parts[0].trim().toLowerCase();
    const deg = /^(-?[\d.]+)deg$/.exec(head);
    if (deg) {
      angle = Number(deg[1]);
      parts.shift();
    } else if (head.startsWith("to ")) {
      angle = SIDES[head.slice(3)] ?? 180;
      parts.shift();
    }
  } else if (parts.length && !parseColor(parts[0].replace(/\s+[\d.]+%$/, ""))) parts.shift();
  const stops = parts
    .map((p, i, all) => {
      const at = /\s(-?[\d.]+)%$/.exec(p);
      const color = at ? p.slice(0, at.index).trim() : p.trim();
      return { color, at: at ? Number(at[1]) : all.length > 1 ? Math.round((i / (all.length - 1)) * 100) : 0 };
    })
    .filter((st) => parseColor(st.color));
  if (stops.length < 2) return null;
  return { kind: m[1].toLowerCase() as Gradient["kind"], angle, stops };
}

/** The CSS of a gradient. */
export function gradientCss(g: Gradient): string {
  const stops = g.stops.map((st) => `${st.color} ${Math.round(st.at)}%`).join(", ");
  return g.kind === "radial" ? `radial-gradient(circle, ${stops})` : `linear-gradient(${Math.round(g.angle)}deg, ${stops})`;
}

/** A color's hue (0–360), saturation and value (0–1), as the color editor's area and slider. */
export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const n = parseInt(hex.replace("#", "").slice(0, 6).padEnd(6, "0"), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: Math.round(((h * 60) + 360) % 360), s: max ? d / max : 0, v: max };
}

/** The hex of a hue (0–360), saturation and value (0–1). */
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (k: number) => {
    const x = (k + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(x, 4 - x, 1));
  };
  return `#${[f(5), f(3), f(1)].map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}
