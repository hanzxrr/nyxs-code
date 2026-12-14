/** Where a message holds LaTeX. Models write it as `$…$`, `$$…$$`, `\(…\)` or `\[…\]`, and a lone
 *  dollar is far more often money or a shell variable than a formula. */

/** The inline forms, as alternatives for the message's inline regex. Groups: `$$…$$`, `\(…\)`,
 *  `\[…\]`, `$…$`. The last one only opens and closes against non-space, never inside a word. */
export const INLINE_MATH = String.raw`\$\$([^$]+?)\$\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|(?<![\w$\\])\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<!\s)\$(?![\w$])`;

const WORD = /\p{L}{3,}/u;
/** HOME, MY_VAR: not C_0, PV or NPV, which are quantities. */
const ENV_NAME = /^\{?(?:[A-Z]{4,}|[A-Z]{2,}_[A-Z]{2,})/;

/** Whether what sits between two single dollars reads as a formula: "x^2" and "n" do, "5 en
 *  bolsa y 10" and "HOME/bin:" don't. */
export function looksLikeMath(s: string): boolean {
  if (s.includes("\\")) return true;
  if (ENV_NAME.test(s)) return false;
  if (/[\^_{}]/.test(s)) return true;
  return !WORD.test(s);
}

const OPENING = /^\s*(\$\$|\\\[)/;

/** A line that starts a formula of its own. */
export const opensMathBlock = (line: string): boolean => OPENING.test(line);

export interface MathBlock {
  tex: string;
  /** The line after the formula. */
  next: number;
  /** False when its closing mark hasn't been written. */
  closed: boolean;
}

/** The formula that starts at line `i`, or null when something other than a full stop follows it
 *  on its last line: that is a formula inside a sentence, which the inline forms cover. */
export function readMathBlock(lines: string[], i: number): MathBlock | null {
  const open = OPENING.exec(lines[i]);
  if (!open) return null;
  const close = open[1] === "$$" ? "$$" : "\\]";
  const tex: string[] = [];
  for (let j = i; j < lines.length; j++) {
    const line = j === i ? lines[j].slice(open[0].length) : lines[j];
    const end = line.indexOf(close);
    if (end < 0) {
      tex.push(line);
      continue;
    }
    const after = line.slice(end + 2).trim();
    if (after && !/^[.,;:]$/.test(after)) return null;
    tex.push(line.slice(0, end));
    return { tex: tex.join("\n").trim() + after, next: j + 1, closed: true };
  }
  return { tex: tex.join("\n").trim(), next: lines.length, closed: false };
}

/** Whether `line`, read inside a block opened with `open` (or outside any, with null), leaves one
 *  open: the closing mark it waits for, or null. */
export function mathBlockAfter(line: string, open: string | null): string | null {
  if (open) return line.includes(open) ? null : open;
  const m = OPENING.exec(line);
  if (!m) return null;
  const close = m[1] === "$$" ? "$$" : "\\]";
  return line.slice(m[0].length).includes(close) ? null : close;
}
