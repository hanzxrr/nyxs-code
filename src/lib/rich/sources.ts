import type { SearchLink } from "@/lib/searchLinks";
import type { GalleryImage } from "./gallery";
import { siteName, webAddress } from "./links";

/** What replies call the list of pages they used, in the languages of the app. */
const LABEL = "(?:sources?|references?|fuentes?|referencias|références|quellen?|referenzen|fonti|riferimenti|fontes?|referências|sumber|referensi|出典|参考(?:文献|資料|リンク)?|ソース|情報源|출처|참고(?:\\s*자료)?|स्रोत|संदर्भ)";
const HEADING = new RegExp(`^\\s*(?:#{1,6}\\s*)?[*_]*\\s*${LABEL}\\s*[:：]?\\s*[*_]*\\s*[:：]?\\s*$`, "i");
const INLINE = new RegExp(`^\\s*[*_]*\\s*${LABEL}\\s*[:：]\\s*[*_]*\\s*(.+)$`, "i");
/** `[Title](url)`, whose title may have brackets of its own, or a bare address. */
const LINK = /\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?(https?:\/\/[^\s<>]+?)>?\s*\)|(https?:\/\/[^\s<>()[\]]+)/g;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** The links of a line that has nothing else, or null. */
function linksOf(line: string): SearchLink[] | null {
  const links: SearchLink[] = [];
  const rest = line.replace(LINK, (_, title: string | undefined, url: string | undefined, bare: string | undefined) => {
    const address = webAddress(url ?? bare);
    if (address) links.push({ url: address, title: title?.replace(/[*_`]/g, "").trim() || siteName(address) });
    return "";
  });
  return links.length > 0 && !/[\p{L}\p{N}]/u.test(rest) ? links : null;
}

/** The links of a list that has only links. The last line of one still being written doesn't count. */
function listOf(lines: string[], writing: boolean): SearchLink[] | null {
  const links: SearchLink[] = [];
  for (const [i, line] of lines.entries()) {
    const found = linksOf(line.replace(BULLET, ""));
    if (found) links.push(...found);
    else if (!writing || i < lines.length - 1) return null;
  }
  return links.length > 0 ? links : null;
}

export type ReplyPart = string | GalleryImage[] | { sources: SearchLink[] };

/** The stretches of a reply, with the "Sources" at its end as a list of pages. */
export function withSources(parts: (string | GalleryImage[])[], writing = false): ReplyPart[] {
  const last = parts.at(-1);
  if (typeof last !== "string") return parts;
  const unique = (links: SearchLink[]) => ({ sources: links.filter((l, i) => links.findIndex((o) => o.url === l.url) === i) });

  const lines = last.split("\n");
  const inline = lines.length === 1 ? INLINE.exec(last) : null;
  if (inline) {
    const links = linksOf(inline[1]);
    return links ? [...parts.slice(0, -1), unique(links)] : parts;
  }
  if (HEADING.test(lines[0])) {
    const links = listOf(lines.slice(1), writing);
    return links ? [...parts.slice(0, -1), unique(links)] : parts;
  }
  // The heading and its list, apart.
  const before = parts.at(-2);
  if (typeof before !== "string") return parts;
  const above = before.split("\n");
  if (!HEADING.test(above.at(-1)!)) return parts;
  const links = listOf(lines, writing);
  if (!links) return parts;
  const rest = above.slice(0, -1).join("\n");
  return [...parts.slice(0, -2), ...(rest.trim() ? [rest] : []), unique(links)];
}
