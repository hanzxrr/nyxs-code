/** One shadow of a box-shadow or text-shadow list, as Claude's Effects rows edit it. */
export interface Shadow {
  inset: boolean;
  x: number;
  y: number;
  blur: number;
  /** box-shadow only. */
  spread: number;
  color: string;
}

/** At most this many shadows per element, as Claude ("At most 8 per element"). */
export const MAX_SHADOWS = 8;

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

const LENGTH = /^-?[\d.]+(px)?$/i;

/** The shadows of a computed (or written) box-shadow / text-shadow; none for "none". */
export function parseShadows(css: string): Shadow[] {
  if (!css || css.trim() === "none") return [];
  return topLevel(css).flatMap((part) => {
    // Tokens split at spaces outside parentheses: lengths, "inset" and one color, in any order.
    const tokens = part.match(/[a-z-]+\([^)]*\)|\S+/gi) ?? [];
    let inset = false;
    let color = "rgba(0, 0, 0, 0.2)";
    const nums: number[] = [];
    for (const tok of tokens) {
      if (/^inset$/i.test(tok)) inset = true;
      else if (LENGTH.test(tok)) nums.push(parseFloat(tok));
      else color = tok;
    }
    if (nums.length < 2) return [];
    return [{ inset, x: nums[0], y: nums[1], blur: nums[2] ?? 0, spread: nums[3] ?? 0, color }];
  });
}

/** The CSS for a list of shadows: text shadows have no spread nor inset. Null when empty. */
export function shadowsCss(list: Shadow[], text = false): string | null {
  if (!list.length) return null;
  return list
    .map((s) => (text ? `${s.x}px ${s.y}px ${s.blur}px ${s.color}` : `${s.inset ? "inset " : ""}${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${s.color}`))
    .join(", ");
}

/** The chip's summary, as Claude's: "0, 2 · 8px". */
export function shadowSummary(s: Shadow): string {
  return `${s.x}, ${s.y} · ${s.blur}px`;
}
