import type { EngineTrack, YoutubeResult } from "./protocol";

// Reads YouTube Music's raw API answers. They are walked as plain JSON rather than through
// youtubei.js' parser: its classes lag behind the site and break on every new kind of node, while
// the few fields read here have stayed put for years.

type Json = Record<string, unknown>;

interface Run {
  text?: string;
  navigationEndpoint?: { browseEndpoint?: { browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } } }; watchEndpoint?: { videoId?: string } };
}

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** Every object under `root` that has `key`, in document order. */
function* findAll(root: unknown, key: string): Generator<Json> {
  const stack: unknown[] = [root];
  while (stack.length) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else if (isObject(node)) {
      const hit = node[key];
      if (isObject(hit)) yield hit;
      const values = Object.values(node);
      for (let i = values.length - 1; i >= 0; i--) if (values[i] !== hit) stack.push(values[i]);
    }
  }
}

function runsOf(text: unknown): Run[] {
  return isObject(text) && Array.isArray(text.runs) ? (text.runs as Run[]) : [];
}

const join = (runs: Run[]) => runs.map((r) => r.text ?? "").join("");

/** Artists are the runs that link to an artist's page (or, for a video, to its channel). */
function artistsOf(runs: Run[]): string | null {
  const names = runs
    .filter((r) => {
      const page = r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
      return page === "MUSIC_PAGE_TYPE_ARTIST" || page === "MUSIC_PAGE_TYPE_USER_CHANNEL";
    })
    .map((r) => r.text ?? "")
    .filter(Boolean);
  return names.length ? names.join(", ") : null;
}

/** "3:12" or "1:02:05" in seconds; 0 for anything else. */
export function parseDuration(text: string | null | undefined): number {
  if (!text || !/^\d+(:\d{1,2})+$/.test(text.trim())) return 0;
  return text.trim().split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

const durationIn = (runs: Run[]) => parseDuration(runs.map((r) => r.text ?? "").find((t) => parseDuration(t) > 0));

type Thumb = { url?: string; width?: number };

/** The pictures of a row, smallest first, from its own `thumbnail` (never a menu's). */
function thumbnailsOf(node: Json): Thumb[] {
  const queue: unknown[] = [node.thumbnail];
  while (queue.length) {
    const n = queue.shift();
    if (Array.isArray(n)) queue.push(...n);
    else if (isObject(n)) {
      if (Array.isArray(n.thumbnails) && n.thumbnails.length) return n.thumbnails as Thumb[];
      queue.push(...Object.values(n));
    }
  }
  return [];
}

/** A cover big enough for the player: the site's song art takes its size from the address. */
export function largeCover(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/=w\d+-h\d+(-[\w-]+)?$/, "=w544-h544-l90-rj");
}

const smallest = (list: Thumb[]) => list[0]?.url ?? null;
const largest = (list: Thumb[]) => list[list.length - 1]?.url ?? null;

export interface FoundSong {
  result: YoutubeResult;
  track: EngineTrack;
}

/** The songs and videos of a search, skipping artists, albums and playlists, which have no
 *  video of their own. */
export function searchResults(data: unknown, max: number): FoundSong[] {
  const out: FoundSong[] = [];
  const seen = new Set<string>();
  for (const row of findAll(data, "musicResponsiveListItemRenderer")) {
    if (out.length >= max) break;
    const columns = (Array.isArray(row.flexColumns) ? row.flexColumns : []) as { musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } }[];
    const column = (i: number) => runsOf(columns[i]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const first = column(0)[0];
    const id = (row.playlistItemData as { videoId?: string } | undefined)?.videoId ?? first?.navigationEndpoint?.watchEndpoint?.videoId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const thumbs = thumbnailsOf(row);
    const title = join(column(0));
    const details = column(1);
    out.push({
      result: { id, title, subtitle: join(details), cover: smallest(thumbs) },
      track: { id, title, artist: artistsOf(details), cover: largeCover(largest(thumbs)), duration: durationIn(details) },
    });
  }
  return out;
}

/** The songs YouTube Music lines up after one ("up next"), the one itself left out. */
export function upNextTracks(data: unknown, after: string): EngineTrack[] {
  const out: EngineTrack[] = [];
  const seen = new Set<string>([after]);
  for (const video of findAll(data, "playlistPanelVideoRenderer")) {
    const id = typeof video.videoId === "string" ? video.videoId : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const thumbs = thumbnailsOf(video);
    out.push({
      id,
      title: join(runsOf(video.title)),
      artist: artistsOf(runsOf(video.longBylineText)) ?? (join(runsOf(video.shortBylineText)) || null),
      cover: largeCover(largest(thumbs)),
      duration: parseDuration(join(runsOf(video.lengthText))),
    });
  }
  return out;
}
