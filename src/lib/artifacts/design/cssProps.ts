/** "backgroundColor" → "background-color". */
export function kebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`).replace(/^(webkit|moz|ms)-/, "-$1-");
}

/** "background-color" → "backgroundColor" (vendor prefixes as React writes them: "-webkit-x" → "WebkitX"). */
export function camel(prop: string): string {
  return prop.replace(/^-(webkit|moz|ms)-/, (_, v: string) => `${v[0].toUpperCase()}${v.slice(1)}-`).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** The declarations of a style attribute, in order ("color: red; margin: 0" → [["color","red"], …]). */
export function parseInline(inline: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0;
  let cur = "";
  const push = () => {
    const i = cur.indexOf(":");
    if (i > 0) out.push([cur.slice(0, i).trim().toLowerCase(), cur.slice(i + 1).trim()]);
    cur = "";
  };
  for (const ch of inline ?? "") {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === ";" && depth === 0) push();
    else cur += ch;
  }
  push();
  return out.filter(([, v]) => v !== "");
}

/** Properties the Advanced section always lists when the rest of the inspector doesn't. */
export const ADVANCED_PROPS = [
  "cursor", "pointerEvents", "objectFit", "overflowX", "overflowY", "whiteSpace", "textOverflow", "textDecorationColor", "boxSizing",
  "aspectRatio", "gridTemplateColumns", "gridTemplateRows", "transition", "animation", "top", "right", "bottom", "left",
] as const;

export interface Transform2D {
  x: number;
  y: number;
  /** Degrees. */
  rotate: number;
  scaleX: number;
  scaleY: number;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** A computed 2D transform ("matrix(a, b, c, d, e, f)" or "none") as move, rotate and scale. */
export function decomposeTransform(css: string): Transform2D {
  const m = /matrix\(([^)]+)\)/.exec(css ?? "");
  if (!m) return { x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 };
  const [a, b, c, d, e, f] = m[1].split(",").map(Number);
  const scaleX = Math.hypot(a, b);
  const scaleY = scaleX ? (a * d - b * c) / scaleX : 0;
  return { x: round(e), y: round(f), rotate: round((Math.atan2(b, a) * 180) / Math.PI, 1), scaleX: round(scaleX), scaleY: round(scaleY) };
}

/** The computed transform as move, rotate and scale, or null when it isn't only those (a skew,
 *  or a 3D transform): then it's edited as text. */
export function transform2D(css: string): Transform2D | null {
  if (!css || css === "none") return decomposeTransform("");
  const m = /^matrix\(([^)]+)\)$/.exec(css.trim());
  if (!m) return null;
  const [a, b, c, d] = m[1].split(",").map(Number);
  return Math.abs(a * c + b * d) < 1e-6 ? decomposeTransform(css) : null;
}

/** The transform's CSS, or null when it does nothing. */
export function transformCss(t: Transform2D): string | null {
  const parts: string[] = [];
  if (t.x || t.y) parts.push(`translate(${t.x}px, ${t.y}px)`);
  if (t.rotate) parts.push(`rotate(${t.rotate}deg)`);
  if (t.scaleX !== 1 || t.scaleY !== 1) parts.push(`scale(${t.scaleX}, ${t.scaleY})`);
  return parts.length ? parts.join(" ") : null;
}
