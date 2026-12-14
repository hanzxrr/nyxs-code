import { isObj, readObject, text } from "./json";

export interface LinkCard {
  url: string;
  title?: string;
  text?: string;
}

/** The address when it is a page of the web anyone can open: https, a real domain name, no port,
 *  no user. A name of the home network or an IP address isn't. */
export function publicPage(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/\.$/, "");
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  if (/\.(local|localhost|internal|lan|home|arpa|test|invalid)$/i.test(host)) return null;
  return url;
}

const MAX_LINKS = 8;

/** Any address a click can open, the project's dev server too. */
export function webAddress(value: unknown): string | null {
  try {
    const url = new URL(String(value).trim());
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** A ```links block: `{"links": [{"url", "title"?, "text"?}]}`. Null when none can be opened. */
export function parseLinks(source: string): LinkCard[] | null {
  const raw = readObject(source);
  if (!raw || !Array.isArray(raw.links)) return null;
  const links = raw.links.flatMap((l): LinkCard[] => {
    const url = webAddress(isObj(l) ? l.url : l);
    return url ? [{ url, title: isObj(l) ? text(l.title) : undefined, text: isObj(l) ? (text(l.text) ?? text(l.description)) : undefined }] : [];
  });
  return links.length ? links.slice(0, MAX_LINKS) : null;
}

export const siteName = (url: string): string => new URL(url).host.replace(/^www\./, "");

/** What a page says of itself for a preview. */
export interface PageInfo {
  title?: string;
  text?: string;
  image?: string;
  icon?: string;
  /** Where the page sends the reader at once (a `<meta http-equiv="refresh">`). */
  movedTo?: string;
}

/** Reads a page's head. The parsed document is inert: nothing in it runs or loads. */
export function readPageInfo(html: string, base: string): PageInfo {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const meta = (...names: string[]) => {
    for (const n of names) {
      const value = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.getAttribute("content")?.trim();
      if (value) return value;
    }
    return undefined;
  };
  const address = (value: string | null | undefined) => {
    if (!value) return undefined;
    try {
      return publicPage(new URL(value, base).href)?.href;
    } catch {
      return undefined;
    }
  };
  const refresh = /url\s*=\s*["']?([^"']+)/i.exec(doc.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content") ?? "");
  const icons = [...doc.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')];
  return {
    title: meta("og:title", "twitter:title") ?? (doc.title.trim() || undefined),
    text: meta("og:description", "twitter:description", "description"),
    image: address(meta("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src")),
    icon: address(icons[0]?.getAttribute("href")) ?? address("/favicon.ico"),
    movedTo: address(refresh?.[1].trim()),
  };
}
