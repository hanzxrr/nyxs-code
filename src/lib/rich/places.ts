import { isObj, num, readObject, text } from "./json";
import { publicPage, webAddress } from "./links";

export interface Place {
  name: string;
  text?: string;
  type?: string;
  rating?: number;
  reviews?: number;
  address?: string;
  phone?: string;
  /** Its page: opened from the card, and where its photo comes from when it has none. */
  url?: string;
  image?: string;
  tips: string[];
  at?: LngLat;
}

export interface LngLat {
  lat: number;
  lng: number;
}

export interface Places {
  title?: string;
  places: Place[];
}

const MAX_PLACES = 20;

function position(p: Record<string, unknown>): LngLat | undefined {
  const lat = num(p.lat) ?? num(p.latitude);
  const lng = num(p.lng) ?? num(p.lon) ?? num(p.longitude);
  return lat === null || lng === null || Math.abs(lat) > 85 || Math.abs(lng) > 180 ? undefined : { lat, lng };
}

/** A ```places block: sites to see on a map and as cards. */
export function parsePlaces(source: string): Places | null {
  const raw = readObject(source);
  if (!raw || !Array.isArray(raw.places)) return null;
  const places = raw.places.flatMap((p): Place[] => {
    if (!isObj(p)) return [];
    const name = text(p.name);
    if (!name) return [];
    const rating = num(p.rating);
    return [
      {
        name,
        text: text(p.text) ?? text(p.description),
        type: text(p.type),
        rating: rating !== null && rating > 0 && rating <= 5 ? rating : undefined,
        reviews: num(p.reviews) ?? undefined,
        address: text(p.address),
        phone: text(p.phone),
        url: webAddress(p.url) ?? undefined,
        image: publicPage(p.image)?.href,
        tips: Array.isArray(p.tips) ? p.tips.flatMap((t) => text(t) ?? []).slice(0, 3) : [],
        at: position(p),
      },
    ];
  });
  return places.length ? { title: text(raw.title), places: places.slice(0, MAX_PLACES) } : null;
}

/** The address that opens the way to a place in the user's maps. */
export function directionsUrl(p: Place): string {
  const where = p.address ? `${p.name}, ${p.address}` : p.at ? `${p.at.lat},${p.at.lng}` : p.name;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(where)}`;
}
