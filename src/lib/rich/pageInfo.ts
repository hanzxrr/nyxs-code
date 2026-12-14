import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { publicPage, readPageInfo, type PageInfo } from "./links";

/** What a head needs, even a long one: the rest of the page isn't read. */
const MAX_BYTES = 400_000;
const TIMEOUT_MS = 8000;
/** The address is asked for without the user clicking it, and it comes from a model that may have
 *  read a hostile page: one that could carry a piece of the conversation in it isn't opened. */
const MAX_QUERY = 120;

const known = new Map<string, Promise<PageInfo>>();

/** The picture, icon and words of a page, read once per address while the app runs. Empty when it
 *  can't be read. */
export function pageInfo(url: string): Promise<PageInfo> {
  let info = known.get(url);
  if (!info) {
    info = read(url).catch(() => ({}));
    known.set(url, info);
  }
  return info;
}

async function read(address: string, followed = false): Promise<PageInfo> {
  const url = publicPage(address);
  if (!url || url.search.length + url.hash.length > MAX_QUERY) return {};
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await tauriFetch(url.href, {
      signal: stop.signal,
      maxRedirections: 4,
      headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" },
    });
    const landed = publicPage(res.url || url.href);
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !landed || !/text\/html|application\/xhtml/i.test(type)) return {};
    const info = readPageInfo(await head(res, /charset=["']?([\w-]+)/i.exec(type)?.[1]), landed.href);
    return info.movedTo && !info.image && !followed ? await read(info.movedTo, true) : info;
  } finally {
    clearTimeout(timer);
  }
}

/** The page up to the end of its head. */
async function head(res: Response, charset = "utf-8"): Promise<string> {
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder();
  }
  const reader = res.body?.getReader();
  if (!reader) return (await res.text()).slice(0, MAX_BYTES);
  let html = "";
  for (let size = 0; size < MAX_BYTES; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    html += decoder.decode(value, { stream: true });
    if (/<\/head>/i.test(html.slice(-value.length - 8))) break;
  }
  void reader.cancel().catch(() => undefined);
  return html;
}
