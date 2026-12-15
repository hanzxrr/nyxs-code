/** A file or folder mention written in the composer (`@src/app.ts`, `@"My notes.md"`, `@docs/`). */
export interface MentionRange {
  /** Where its `@` is. */
  start: number;
  /** Right after its last character. */
  end: number;
  /** The path, without `@` or quotes. */
  path: string;
  dir: boolean;
}

const TOKEN_RE = /(^|\s)@("([^"\n]+)"|[^\s"]+)/g;
/** Punctuation a sentence puts after a mention: "look at @a.ts, then…". */
const TRAILING_RE = /[,;:!?)\]]+$|\.+$/;
/** Looks like a path, not a word or a handle (`@all`): a folder separator or a file extension. */
const PATH_LIKE_RE = /[\\/]|^[^.].*\.[A-Za-z0-9]{1,10}$|^\.[\w.-]+$/;

/** The mentions in the composer's text, in order. */
export function mentionRanges(text: string): MentionRange[] {
  const out: MentionRange[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const start = (m.index ?? 0) + m[1].length;
    if (m[3] !== undefined) {
      out.push({ start, end: start + 1 + m[2].length, path: m[3], dir: /[\\/]$/.test(m[3]) });
      continue;
    }
    const path = m[2].replace(TRAILING_RE, "");
    if (!path || !PATH_LIKE_RE.test(path)) continue;
    out.push({ start, end: start + 1 + path.length, path, dir: /[\\/]$/.test(path) });
  }
  return out;
}

/** The mention the caret is strictly inside of (not at its edges). */
export const mentionInside = (ranges: readonly MentionRange[], at: number) => ranges.find((r) => at > r.start && at < r.end);
