const AT_TOKEN_CHARS = String.raw`[\p{L}\p{N}\p{M}_\-./\\()[\]~:]`;
const HAS_AT_SYMBOL_RE = new RegExp(`(^|\\s)@(${AT_TOKEN_CHARS}*|"[^"]*"?)$`, "u");
const QUOTED_AT_RE = /@"([^"]*)"?$/;

export interface AtToken {
  query: string;
  startPos: number;
  quoted: boolean;
}

export function getAtToken(text: string, cursor: number): AtToken | null {
  const before = text.slice(0, cursor);

  const quoted = QUOTED_AT_RE.exec(before);
  if (quoted && (quoted.index === 0 || /\s/.test(before[quoted.index - 1] ?? ""))) {
    return { query: quoted[1] ?? "", startPos: quoted.index, quoted: true };
  }

  const m = HAS_AT_SYMBOL_RE.exec(before);
  if (!m) return null;
  const startPos = m.index + (m[1]?.length ?? 0);
  return { query: before.slice(startPos + 1), startPos, quoted: false };
}

export function applyAtSuggestion(
  text: string,
  cursor: number,
  token: AtToken,
  filePath: string,
): { value: string; cursor: number } {
  const needsQuotes = /\s/.test(filePath);
  const replacement = (needsQuotes ? `@"${filePath}"` : `@${filePath}`) + " ";
  const value = text.slice(0, token.startPos) + replacement + text.slice(cursor);
  return { value, cursor: token.startPos + replacement.length };
}

/** A file the `@` search found, with the characters of its path that matched (by position in
 *  the path's characters, as `Array.from` splits it). */
export interface FileMatch {
  path: string;
  positions: number[];
}

/** How many files the `@` menu lists. */
export const MAX_FILE_SUGGESTIONS = 50;

/** The path cut into runs that matched the query and runs that didn't, for highlighting. */
export function matchSegments(path: string, positions: readonly number[]): { text: string; hit: boolean }[] {
  const hits = new Set(positions);
  const out: { text: string; hit: boolean }[] = [];
  Array.from(path).forEach((ch, i) => {
    const hit = hits.has(i);
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += ch;
    else out.push({ text: ch, hit });
  });
  return out;
}
