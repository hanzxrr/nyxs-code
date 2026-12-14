import type { SearchLink } from "@/lib/searchLinks";
import { siteName, webAddress } from "./links";

/** What replies call the list of pages they used, in the languages of the app. */
const LABEL = "(?:sources?|references?|fuentes?|referencias|références|quellen?|referenzen|fonti|riferimenti|fontes?|referências|sumber|referensi|出典|参考(?:文献|資料|リンク)?|ソース|情報源|출처|참고(?:\\s*자료)?|स्रोत|संदर्भ)";
const HEADING = new RegExp(`^\\s*(?:#{1,6}\\s*)?[*_]*\\s*${LABEL}\\s*[:：]?\\s*[*_]*\\s*[:：]?\\s*$`, "i");
const INLINE = new RegExp(`^\\s*[*_]*\\s*${LABEL}\\s*[:：]\\s*[*_]*\\s*(.+)$`, "i");
/** `[Title](url)`, whose title may have brackets of its own, or a bare address. */
const LINK = /\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?(https?:\/\/[^\s<>]+?)>?\s*\)|(https?:\/\/[^\s<>()[\]]+)/g;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** How the agent marks the page a sentence comes from: `[cite](https://…)`, or a bare number. */
const MARK = "\\[(?:cite|\\d{1,2})\\]\\(<?(https?:\\/\\/[^)\\s>]+)>?\\)";
const isMark = /^(?:cite|\d{1,2})$/i;

/** The links of a line that has nothing else, or null. An untitled one has an empty title. */
function linksOf(line: string): SearchLink[] | null {
  const links: SearchLink[] = [];
  const rest = line.replace(LINK, (_, title: string | undefined, url: string | undefined, bare: string | undefined) => {
    const address = webAddress(url ?? bare);
    if (address) links.push({ url: address, title: !title || isMark.test(title) ? "" : title.replace(/[*_`]/g, "").trim() });
    return "";
  });
  return links.length > 0 && !/[\p{L}\p{N}]/u.test(rest) ? links : null;
}

/** A reply's text without the "Sources" at its end, and the pages that list has. Only a list of
 *  nothing but links is taken. The last line of one still being written doesn't count. */
export function takeSources(text: string, writing = false): { text: string; sources: SearchLink[] } {
  const lines = text.trimEnd().split("\n");
  const sources: SearchLink[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.trim()) continue;
    const inline = sources.length ? null : INLINE.exec(line);
    const found = inline ? linksOf(inline[1]) : null;
    if (found || HEADING.test(line)) {
      if (found) sources.push(...found);
      return sources.length || writing ? { text: lines.slice(0, i).join("\n"), sources } : { text, sources: [] };
    }
    const links = linksOf(line.replace(BULLET, ""));
    if (links) sources.unshift(...links);
    else if (!(writing && i === lines.length - 1)) break;
  }
  return { text, sources: [] };
}

/** Whether a link is a citation rather than one to read in the sentence. */
export const isCite = (label: string, url: string): boolean => isMark.test(label.trim()) && /^https?:\/\//i.test(url);

/** The citations that go on from `at`, one after another, and where they end. */
export function citesFrom(text: string, at: number): { urls: string[]; end: number } {
  const next = new RegExp(`[ \\t,;]*${MARK}`, "iy");
  const urls: string[] = [];
  let end = at;
  next.lastIndex = at;
  for (let m = next.exec(text); m; m = next.exec(text)) {
    urls.push(m[1]);
    end = next.lastIndex;
  }
  return { urls, end };
}

/** A citation whose address is still arriving, at the end of what is written so far. */
const HALF = /\s*\[(?:c|ci|cit|cite|\d{1,2})?(?:\](?:\([^)\s]*)?)?$/i;
export const withoutHalfCite = (text: string): string => text.replace(HALF, "");

/** The text to copy out of the app: a citation as a link named after its site. */
export const citesAsLinks = (text: string): string => text.replace(new RegExp(MARK, "gi"), (_, url: string) => `([${shortSite(url)}](${url}))`);

/** The text to read aloud: without citations. */
export const withoutCites = (text: string): string => text.replace(new RegExp(`[ \\t]*${MARK}`, "gi"), "");

/** The pages a reply used, once each: the ones it lists, then the ones it only cites. A title it
 *  doesn't give comes from the searches it made, or is empty. */
export function replySources(listed: SearchLink[], texts: string[], searched: SearchLink[] = []): SearchLink[] {
  const pages = new Map<string, string>();
  const add = (url: string, title?: string) => {
    if (!pages.get(url)) pages.set(url, title || searched.find((s) => s.url === url)?.title || "");
  };
  for (const s of listed) add(s.url, s.title);
  for (const text of texts) {
    for (const [, raw] of text.matchAll(new RegExp(MARK, "gi"))) {
      const url = webAddress(raw);
      if (url) add(url);
    }
  }
  return [...pages].map(([url, title]) => ({ url, title }));
}

/** Endings that are shared by many sites: what names one is the part before them. */
const SHARED = /^(?:(?:github|gitlab|readthedocs)\.io|(?:netlify|vercel|web)\.app|(?:pages|fly)\.dev|(?:blogspot|wordpress|substack|medium)\.com)$|^(?:co|com|org|net|gov|gob|edu|ac)\.[a-z]{2}$/;

/** A site by its name alone: "github" for docs.github.com, "bbc" for www.bbc.co.uk. */
export function shortSite(url: string): string {
  const parts = siteName(url).replace(/:\d+$/, "").split(".");
  if (parts.length < 2 || /^\d+$/.test(parts.at(-1)!)) return parts.join(".");
  return parts.length > 2 && SHARED.test(parts.slice(-2).join(".")) ? parts.at(-3)! : parts.at(-2)!;
}
