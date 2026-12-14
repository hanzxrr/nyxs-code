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
  pageprops?: { wikibase_item?: string };
}

interface Found {
  photo: string | null;
  /** What Wikidata calls the place, to ask Commons for more photos of it. */
  item?: string;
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

async function fromWikipedia(name: string, at: LngLat, language: string): Promise<Found | null> {
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: name,
    gsrlimit: "4",
    prop: "pageimages|coordinates|pageprops",
    ppprop: "wikibase_item",
    piprop: "thumbnail",
    pithumbsize: String(THUMB_PX),
  });
  try {
    const res = await inTurn(() => ask(`https://${language}.wikipedia.org/w/api.php?${query}`));
    if (!res) return null;
    const { query: found } = (await res.json()) as { query?: { pages?: (Article & { index?: number })[] } };
    const pages = [...(found?.pages ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const page = pages.find((p) => p.thumbnail?.source && isAbout(p, name, at));
    return page ? { photo: page.thumbnail!.source!, item: page.pageprops?.wikibase_item } : null;
  } catch {
    return null;
  }
}

const MORE = 4;

/** Photos people took of a place, as Commons files them: by what each one shows. */
async function fromCommons(item: string): Promise<string[]> {
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrnamespace: "6",
    gsrlimit: "10",
    gsrsearch: `haswbstatement:P180=${item} filetype:bitmap filemime:jpeg fileres:>1200`,
    prop: "imageinfo",
    iiprop: "url|size",
    iiurlwidth: String(THUMB_PX),
  });
  try {
    const res = await inTurn(() => ask(`https://commons.wikimedia.org/w/api.php?${query}`));
    if (!res) return [];
    const { query: found } = (await res.json()) as { query?: { pages?: { index?: number; imageinfo?: { thumburl?: string; width: number; height: number }[] }[] } };
    return [...(found?.pages ?? [])]
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .flatMap(({ imageinfo: [file] = [] }) => {
        // The card shows them wide: an upright one or a panorama would lose most of itself.
        const shape = file ? file.width / file.height : 0;
        return file?.thumburl && shape >= 1.2 && shape <= 2.2 ? [file.thumburl] : [];
      })
      .slice(0, MORE);
  } catch {
    return [];
  }
}

const known = new Map<string, Promise<Found>>();
const more = new Map<string, Promise<string[]>>();

const keyOf = (place: Place) => `${place.name}|${place.address ?? ""}|${place.url ?? ""}`;

function lookUp(place: Place): Promise<Found> {
  const key = keyOf(place);
  let found = known.get(key);
  if (!found) {
    found = find(place);
    known.set(key, found);
  }
  return found;
}

async function find(place: Place): Promise<Found> {
  const at = await locate(place);
  if (at) {
    const own = getLanguage().split("-")[0];
    for (const language of new Set([own, "en"])) {
      const found = await fromWikipedia(place.name, at, language);
      if (found) return found;
    }
  }
  return { photo: place.url ? ((await pageInfo(place.url)).image ?? null) : null };
}

/** A photo of a place: Wikipedia's when it has an article about it, else the one its own page
 *  shows. Null when there is none. */
export const placePhoto = async (place: Place): Promise<string | null> => (await lookUp(place)).photo;

/** More photos of a place Wikipedia knows, for when it is opened. */
export function morePhotos(place: Place): Promise<string[]> {
  const key = keyOf(place);
  let photos = more.get(key);
  if (!photos) {
    photos = lookUp(place).then(({ item }) => (item ? fromCommons(item) : []));
    more.set(key, photos);
  }
  return photos;
}
