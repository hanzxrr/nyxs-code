import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type { LngLat, Place } from "./places";

/** OpenStreetMap's search takes one question a second and asks apps to say who they are. */
const GAP_MS = 1100;
const TIMEOUT_MS = 8000;

const known = new Map<string, Promise<LngLat | null>>();
let turn: Promise<unknown> = Promise.resolve();

/** Where a place is, looked up by its address when the agent gave no coordinates: a model's own
 *  guess can be streets away. Null when it isn't found. */
export function locate(place: Place): Promise<LngLat | null> {
  if (place.at) return Promise.resolve(place.at);
  if (!place.address) return Promise.resolve(null);
  const queries = [`${place.name}, ${place.address}`, place.address];
  const key = queries[0].toLowerCase();
  let found = known.get(key);
  if (!found) {
    found = ask(queries);
    known.set(key, found);
  }
  return found;
}

async function ask(queries: string[]): Promise<LngLat | null> {
  for (const q of queries) {
    const at = await queued(() => search(q)).catch(() => null);
    if (at) return at;
  }
  return null;
}

function queued<T>(job: () => Promise<T>): Promise<T> {
  const mine = turn.then(job);
  turn = mine.catch(() => undefined).then(() => new Promise((r) => setTimeout(r, GAP_MS)));
  return mine;
}

async function search(q: string): Promise<LngLat | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await tauriFetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q.slice(0, 200))}`, {
      signal: stop.signal,
      headers: { "user-agent": "Nyxs (https://nyxs.dev)" },
    });
    if (!res.ok) return null;
    const [hit] = (await res.json()) as { lat?: string; lon?: string }[];
    const at = { lat: Number(hit?.lat), lng: Number(hit?.lon) };
    return Number.isFinite(at.lat) && Number.isFinite(at.lng) ? at : null;
  } finally {
    clearTimeout(timer);
  }
}
