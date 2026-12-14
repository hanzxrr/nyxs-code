import { isObj, readObject, text } from "./json";

export interface Stop {
  time?: string;
  name: string;
  text?: string;
}

export interface Itinerary {
  title?: string;
  days: { label: string; stops: Stop[] }[];
}

/** An ```itinerary block: `{"title"?, "days": [{"label", "stops": [{"time"?, "name", "text"?}]}]}`. */
export function parseItinerary(source: string): Itinerary | null {
  const raw = readObject(source);
  if (!raw || !Array.isArray(raw.days)) return null;
  const days = raw.days.flatMap((d, i) => {
    if (!isObj(d) || !Array.isArray(d.stops)) return [];
    const stops = d.stops.flatMap((s): Stop[] => {
      const name = isObj(s) ? text(s.name) : text(s);
      return name ? [{ name, time: isObj(s) ? text(s.time) : undefined, text: isObj(s) ? text(s.text) : undefined }] : [];
    });
    return stops.length ? [{ label: text(d.label) ?? text(d.day) ?? String(i + 1), stops }] : [];
  });
  return days.length ? { title: text(raw.title), days } : null;
}
