import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { getLanguage } from "@/lib/i18n";
import { locate } from "./geocode";
import { pageInfo } from "./pageInfo";
import type { LngLat, Place } from "./places";

const TIMEOUT_MS = 8000;
/** Wikipedia turns away several questions at once: they go one by one, and wait when told to. */
const GAP_MS = 120;
const RETRY_MS = [1500, 4000];
const THUMB_PX = 640;
/** An article about the place itself is this close to it. */
const NEAR_KM = 1.5;

interface Article {
  title: string;
  thumbnail?: { source?: string };
  coordinates?: { lat: number; lon: number }[];
}

function km(a: LngLat, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return Math.hypot(x, (b.lat - a.lat) * rad) * 6371;
}

const words = (s: string) => new Set(s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/** Whether an article is about the place: near it, and with most of its name in the title. */
export function isAbout(article: Article, name: string, at: LngLat): boolean {
  const where = article.coordinates?.[0];
  if (!where || km(at, where) > NEAR_KM) return false;
  const wanted = words(name);
  const title = words(article.title);
  return [...wanted].filter((w) => title.has(w)).length >= wanted.size * 0.6;
}

let turn: Promise<unknown> = Promise.resolve();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const mine = turn.then(job);
  turn = mine.catch(() => undefined).then(() => pause(GAP_MS));
  return mine;
}

async function ask(url: string): Promise<Response | null> {
  for (const wait of [...RETRY_MS, 0]) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      const res = await tauriFetch(url, { signal: stop.signal, headers: { "user-agent": "Nyxs (https://nyxs.dev)" } });
      if (res.status !== 429) return res.ok ? res : null;
    } finally {
      clearTimeout(timer);
    }
    if (wait) await pause(wait);
  }
  return null;
}

async function fromWikipedia(name: string, at: LngLat, language: string): Promise<string | null> {
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: name,
    gsrlimit: "4",
    prop: "pageimages|coordinates",
    piprop: "thumbnail",
    pithumbsize: String(THUMB_PX),
  });
  try {
    const res = await inTurn(() => ask(`https://${language}.wikipedia.org/w/api.php?${query}`));
    if (!res) return null;
    const { query: found } = (await res.json()) as { query?: { pages?: (Article & { index?: number })[] } };
    const pages = [...(found?.pages ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return pages.find((p) => p.thumbnail?.source && isAbout(p, name, at))?.thumbnail?.source ?? null;
  } catch {
    return null;
  }
}

const known = new Map<string, Promise<string | null>>();

/** A photo of a place: Wikipedia's when it has an article about it, else the one its own page
 *  shows. Null when there is none. */
export function placePhoto(place: Place): Promise<string | null> {
  const key = `${place.name}|${place.address ?? ""}|${place.url ?? ""}`;
  let photo = known.get(key);
  if (!photo) {
    photo = find(place);
    known.set(key, photo);
  }
  return photo;
}

async function find(place: Place): Promise<string | null> {
  const at = await locate(place);
  if (at) {
    const own = getLanguage().split("-")[0];
    for (const language of new Set([own, "en"])) {
      const photo = await fromWikipedia(place.name, at, language);
      if (photo) return photo;
    }
  }
  return place.url ? ((await pageInfo(place.url)).image ?? null) : null;
}
