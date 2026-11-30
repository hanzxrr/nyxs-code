import { describe, expect, it } from "vitest";
import { largeCover, parseDuration, searchResults, upNextTracks } from "../youtubeEngine/parse";

const artist = (text: string) => ({
  text,
  navigationEndpoint: { browseEndpoint: { browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: "MUSIC_PAGE_TYPE_ARTIST" } } } },
});

/** A row of YouTube Music's search results, as its API sends it. */
const row = (id: string | null, title: string, kind: string, by: string, length?: string, url?: string) => ({
  musicResponsiveListItemRenderer: {
    ...(id ? { playlistItemData: { videoId: id } } : {}),
    thumbnail: url ? { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: `${url}=w60-h60-l90-rj` }, { url: `${url}=w120-h120-l90-rj` }] } } } : undefined,
    menu: { menuRenderer: { thumbnail: { thumbnails: [{ url: "https://menu" }] } } },
    flexColumns: [
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
      {
        musicResponsiveListItemFlexColumnRenderer: {
          text: { runs: [{ text: kind }, { text: " • " }, artist(by), ...(length ? [{ text: " • " }, { text: length }] : [])] },
        },
      },
    ],
  },
});

describe("search results", () => {
  it("keeps songs and videos, each once, with who sings them", () => {
    const data = {
      contents: [
        row("a1", "CARITA FELIZ", "Canción", "Myke Towers", "3:14", "https://lh3/a"),
        row(null, "Myke Towers", "Artista", "Nadie"),
        [row("a1", "CARITA FELIZ", "Canción", "Myke Towers")],
        { deep: row("b2", "Otra", "Vídeo", "Alguien") },
      ],
    };
    const found = searchResults(data, 8);
    expect(found.map((f) => f.result)).toEqual([
      { id: "a1", title: "CARITA FELIZ", subtitle: "Canción • Myke Towers • 3:14", cover: "https://lh3/a=w60-h60-l90-rj" },
      { id: "b2", title: "Otra", subtitle: "Vídeo • Alguien", cover: null },
    ]);
    expect(found[0].track).toEqual({ id: "a1", title: "CARITA FELIZ", artist: "Myke Towers", cover: "https://lh3/a=w544-h544-l90-rj", duration: 194 });
  });

  it("takes the id from the title's link when the row has none of its own", () => {
    const r = row(null, "Sin id", "Canción", "X");
    (r.musicResponsiveListItemRenderer.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text.runs[0] as Record<string, unknown>).navigationEndpoint = { watchEndpoint: { videoId: "z9" } };
    expect(searchResults({ contents: [r] }, 8)[0].result.id).toBe("z9");
  });

  it("keeps the list short", () => {
    const data = { contents: Array.from({ length: 20 }, (_, i) => row(`id${i}`, `T${i}`, "Canción", "X")) };
    expect(searchResults(data, 8)).toHaveLength(8);
  });

  it("finds nothing in an answer without rows", () => {
    expect(searchResults({ contents: [{ musicCardShelfRenderer: {} }] }, 8)).toEqual([]);
    expect(searchResults(null, 8)).toEqual([]);
  });
});

describe("what plays next", () => {
  const video = (id: string, title: string, by: string, length: string) => ({
    playlistPanelVideoRenderer: {
      videoId: id,
      title: { runs: [{ text: title }] },
      longBylineText: { runs: [artist(by), { text: " • " }, { text: "Un álbum" }] },
      lengthText: { runs: [{ text: length }] },
      thumbnail: { thumbnails: [{ url: "https://lh3/s=w60-h60" }, { url: "https://lh3/s=w226-h226" }] },
    },
  });

  it("lists the songs after this one, without it", () => {
    const data = { contents: { tabs: [{ panel: [video("a1", "Esta", "Yo", "3:00"), video("b2", "LA FALDA", "Myke Towers", "2:54"), { playlistPanelVideoWrapperRenderer: { primaryRenderer: video("c3", "ADIVINO", "Myke Towers", "4:39") } }] }] } };
    expect(upNextTracks(data, "a1")).toEqual([
      { id: "b2", title: "LA FALDA", artist: "Myke Towers", cover: "https://lh3/s=w544-h544-l90-rj", duration: 174 },
      { id: "c3", title: "ADIVINO", artist: "Myke Towers", cover: "https://lh3/s=w544-h544-l90-rj", duration: 279 },
    ]);
  });
});

describe("small readings", () => {
  it("reads durations", () => {
    expect(parseDuration("3:12")).toBe(192);
    expect(parseDuration("1:02:05")).toBe(3725);
    expect(parseDuration("Canción")).toBe(0);
    expect(parseDuration(null)).toBe(0);
  });

  it("asks for a large cover only where the address sets the size", () => {
    expect(largeCover("https://lh3.googleusercontent.com/x=w120-h120-l90-rj")).toBe("https://lh3.googleusercontent.com/x=w544-h544-l90-rj");
    expect(largeCover("https://i.ytimg.com/vi/x/hqdefault.jpg?sqp=1")).toBe("https://i.ytimg.com/vi/x/hqdefault.jpg?sqp=1");
    expect(largeCover(undefined)).toBeNull();
  });
});
