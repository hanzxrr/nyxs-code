import { publicPage, webAddress } from "@/lib/rich/links";

/** A page a web search found. */
export interface SearchLink {
  title: string;
  url: string;
}

const MAX_RESULTS = 20;
const LISTED = /^\s*\d+\.\s+\[(.+)\]\((\S+)\)\s*$/gm;
/** Claude Code's line: `Links: [{"title":"…","url":"…"}]`, one per search it made. */
const LINKS_LINE = /^Links: (\[.*\])$/gm;

function fromJson(line: string): unknown[] {
  try {
    const found: unknown = JSON.parse(line);
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}

/** The pages in a web search's answer, as Nyxs' own tool or Claude Code's writes them. */
export function searchLinks(answer: string): SearchLink[] {
  const found: { title?: unknown; url?: unknown }[] = [
    ...[...answer.matchAll(LISTED)].map((m) => ({ title: m[1], url: m[2] })),
    ...[...answer.matchAll(LINKS_LINE)].flatMap((m) => fromJson(m[1]) as { title?: unknown; url?: unknown }[]),
  ];
  const seen = new Set<string>();
  const links: SearchLink[] = [];
  for (const f of found) {
    const url = webAddress(f?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ url, title: typeof f.title === "string" && f.title.trim() ? f.title.trim().slice(0, 200) : url });
    if (links.length === MAX_RESULTS) break;
  }
  return links;
}

/** Where a site keeps its icon; none for an address of this computer or the home network. */
export function siteIcon(url: string): string | undefined {
  const page = publicPage(url);
  return page ? `${page.origin}/favicon.ico` : undefined;
}
