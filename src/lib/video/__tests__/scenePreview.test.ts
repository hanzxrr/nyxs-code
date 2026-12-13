// What the player shows of a scene: its preview's picture or the scene itself, and which picture.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMp4 } from "../../../../src-tauri/resources/video-template/nyxs/engine/mp4";
import { PreviewVideo, type DecodeEnv } from "../../../../src-tauri/resources/video-template/nyxs/engine/previewVideo";
import { ScenePreviews, scenePreviews } from "../../../../src-tauri/resources/video-template/nyxs/engine/scenePreview";
import { previewFits, showsBelow, STUTTER_AFTER_MS, StutterWatch, upcomingFrames, type PreviewClock, type PreviewSource } from "../../../../src-tauri/resources/video-template/nyxs/engine/scenePreviewRules";
import type { Clip, Composition } from "../timelineSchema";

/** Nine pictures of 36×64, a key one every four. */
const TINY = [
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAOgbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAASwAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAA",
  "AAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAApl0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAASwAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAA",
  "AAAAAAAAAAAAAABAAAAAACQAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAEsAAAAAAABAAAAAAIRbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAA8AAAAEgBVxAAAAAAALWhkbHIAAAAAAA",
  "AAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABvG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAXxzdGJsAAAA2HN0c2QA",
  "AAAAAAAAAQAAAMhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACQAQABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAO2F2Y0MBZAAK/+EAHWdkAA",
  "qsTCJk8/gLUBAQFAAAAwAEAAADAPA8SJhGAQAHaOhDAZSyLP34+AAAAAATY29scm5jbHgAAQABAAEAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAAFrUAABa1AAAAGHN0dHMAAAAAAAAAAQAA",
  "AAkAAAIAAAAAHHN0c3MAAAAAAAAAAwAAAAEAAAAFAAAACQAAABxzdHNjAAAAAAAAAAEAAAABAAAACQAAAAEAAAA4c3RzegAAAAAAAAAAAAAACQAAACUAAAANAAAAEQAAABEAAAAtAAAAEAAAABMAAA",
  "AVAAAAIQAAABRzdGNvAAAAAAAAAAEAAAPQAAAAk3VkdGEAAACLbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAABeaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExh",
  "dmY2MS43LjEwMAAAADKpY210AAAAKmRhdGEAAAABAAAAAE1hZGUgd2l0aCBSZW1vdGlvbiA0LjAuNTQxAAAACGZyZWUAAADibWRhdAAAACFliIJ/NT5Cek2FYUBai7wwnLQxtTYB4sWPMJJkyUeNk1",
  "0AAAAJQZodj//TVCAgAAAADUGaK/BBkymH/9NUD2kAAAANQZo5PBB5Mpgf01QPaAAAAClliIEfhDHhPwJ6NyJirHPBSdHAtde51obwpxFIU2/L9wv2vMqL+7MuwQAAAAxBmh2P/7SQMnwl6/EAAAAP",
  "QZor8EGTKYf/tJAUcNKBAAAAEUGaOTwQeTKYH8B4OX4FG6lhAAAAHWWIgn81PkJ6JSG7z/2MpQWzQ8/ygddMxzjtLIYT",
].join("");
const bytes = (): ArrayBuffer => Uint8Array.from(atob(TINY), (c) => c.charCodeAt(0)).buffer;

const clock = (o: Partial<PreviewClock> = {}): PreviewClock => ({ playing: true, rate: 1, durationInFrames: 100, loop: null, ...o });
const scene = (o: Partial<Clip> = {}): Clip => ({ id: "s", type: "scene", from: 10, durationInFrames: 60, file: "A", exportName: "A", ...o }) as Clip;
const shape = (o: Partial<Clip> = {}): Clip => ({ id: "x", type: "shape", from: 0, durationInFrames: 30, shape: "rect", fill: "#000", width: 1, height: 1, ...o }) as Clip;
const comp = (...tracks: Clip[][]): Composition =>
  ({ id: "Main", name: "Main", width: 1080, height: 1920, fps: 30, durationInFrames: 100, background: "#000", markers: [], tracks: tracks.map((clips, i) => ({ id: `t${i}`, name: "", kind: "video", clips })) }) as Composition;
const source = (o: Partial<PreviewSource> = {}): PreviewSource => ({ key: "k", transparent: false, segments: [{ from: 0, durationInFrames: 9, url: "/a" }, { from: 9, durationInFrames: 9, url: "/b" }], ...o });

describe("the frames that come next", () => {
  it("follows the clock: to the end, backwards, and back to the start of a loop", () => {
    expect(upcomingFrames(97, 6, clock())).toEqual([97, 98, 99]);
    expect(upcomingFrames(2, 6, clock({ rate: -1 }))).toEqual([2, 1, 0]);
    expect(upcomingFrames(97, 6, clock({ loop: { in: 0, last: 99 } }))).toEqual([97, 98, 99, 0, 1, 2]);
    expect(upcomingFrames(49, 5, clock({ loop: { in: 20, last: 50 } }))).toEqual([49, 50, 20, 21, 22]);
  });

  it("doesn't go round a short loop forever", () => {
    expect(upcomingFrames(20, 50, clock({ loop: { in: 20, last: 22 } }))).toEqual([20, 21, 22]);
  });

  it("takes no loop into account while paused", () => {
    expect(upcomingFrames(50, 3, clock({ playing: false, loop: { in: 20, last: 50 } }))).toEqual([50, 51, 52]);
  });
});

describe("when the preview can stand for the scene", () => {
  it("only where a stretch is ready", () => {
    const c = scene();
    const s = source({ segments: [{ from: 0, durationInFrames: 9, url: "/a" }, { from: 20, durationInFrames: 5, url: "/c" }] });
    const at = (f: number) => previewFits(s, comp([c]), c, f);
    expect([at(10), at(18), at(19), at(29), at(30), at(35)]).toEqual([true, true, false, false, true, false]);
    expect(previewFits(undefined, comp([c]), c, 10)).toBe(false);
  });

  it("not a see-through one with something visible under it", () => {
    const c = scene();
    const s = source({ transparent: true });
    expect(previewFits(s, comp([shape()], [c]), c, 12)).toBe(false);
    expect(previewFits(source(), comp([shape()], [c]), c, 12)).toBe(true);
    // Over it, over already, in a hidden track or sound: nothing under it.
    expect(previewFits(s, comp([c], [shape()]), c, 12)).toBe(true);
    expect(previewFits(s, comp([shape({ durationInFrames: 11 })], [c]), c, 12)).toBe(true);
    expect(previewFits(s, comp([shape({ type: "audio" } as Partial<Clip>)], [c]), c, 12)).toBe(true);
    const hidden = comp([shape()], [c]);
    hidden.tracks[0].hidden = true;
    expect(previewFits(s, hidden, c, 12)).toBe(true);
  });

  it("not a see-through one while the clip before leaves under it, or with effects", () => {
    const c = scene({ transitionIn: { kind: "fade", durationInFrames: 5 } } as Partial<Clip>);
    const both = comp([shape({ durationInFrames: 10 }), c]);
    expect(showsBelow(both, c, 14)).toBe(true);
    expect(showsBelow(both, c, 15)).toBe(false);
    const blurred = scene({ effects: [{ kind: "blur", amount: 4 }] } as Partial<Clip>);
    expect(previewFits(source({ transparent: true }), comp([blurred]), blurred, 12)).toBe(false);
    expect(previewFits(source(), comp([blurred]), blurred, 12)).toBe(true);
  });
});

describe("a scene that stutters live", () => {
  const play = (watch: StutterWatch, step: number, ms = STUTTER_AFTER_MS + 500) => {
    const said: string[] = [];
    for (let frame = 0; (frame * 1000) / 30 < ms; frame += step) {
      const id = watch.note({ clipId: "s", frame, fps: 30, now: (frame * 1000) / 30 });
      if (id) said.push(id);
    }
    return said;
  };

  it("is told once it has lost frames for a while", () => {
    expect(play(new StutterWatch(), 1)).toEqual([]);
    expect(play(new StutterWatch(), 3)).toEqual(["s"]);
    expect(play(new StutterWatch(), 3, 2000)).toEqual([]);
  });

  it("doesn't count a jump as lost frames", () => {
    const w = new StutterWatch();
    for (let i = 0; i < 60; i++) w.note({ clipId: "s", frame: i, fps: 30, now: i * 33 });
    for (let i = 0; i < 130; i++) expect(w.note({ clipId: "s", frame: 900 + i, fps: 30, now: 2000 + i * 33 })).toBeNull();
  });
});

describe("reading a preview's file", () => {
  it("finds each picture", () => {
    const v = parseMp4(bytes());
    expect([v.width, v.height, v.samples.length]).toEqual([36, 64, 9]);
    expect(v.codec).toMatch(/^avc1\.[0-9A-F]{6}$/);
    expect(v.samples.map((s) => s.key)).toEqual([true, false, false, false, true, false, false, false, true]);
    for (let i = 1; i < 9; i++) expect(v.samples[i].offset).toBeGreaterThanOrEqual(v.samples[i - 1].offset + v.samples[i - 1].size);
  });

  it("refuses what isn't whole or isn't a video", () => {
    expect(() => parseMp4(bytes().slice(0, TINY.length / 2))).toThrow();
    expect(() => parseMp4(new ArrayBuffer(40))).toThrow();
  });
});

/** A decoder that answers a moment later, keeps its last `held` pictures until asked, and insists on a key one first. */
function fakeDecoding(held = 0) {
  const open = new Set<number>();
  const decoded: number[] = [];
  const read: string[] = [];
  const env: DecodeEnv = {
    read: async (url) => {
      read.push(url);
      if (url === "/broken") throw new Error("HTTP 404");
      return bytes();
    },
    chunk: (init) => init as unknown as EncodedVideoChunk,
    decoder: ({ output }) => {
      let queue: number[] = [];
      let needsKey = true;
      const emit = (keep: number) => {
        while (queue.length > keep) {
          const timestamp = queue.shift() as number;
          open.add(timestamp);
          output({ timestamp, close: () => open.delete(timestamp) } as unknown as VideoFrame);
        }
      };
      const d = {
        state: "unconfigured",
        decodeQueueSize: 0,
        configure: () => {
          d.state = "configured";
          needsKey = true;
        },
        reset: () => {
          d.state = "unconfigured";
          queue = [];
        },
        close: () => {
          d.state = "closed";
          queue = [];
        },
        decode: (c: { type: string; timestamp: number }) => {
          if (needsKey && c.type !== "key") throw new Error("A key picture was needed.");
          needsKey = false;
          decoded.push(c.timestamp);
          queue.push(c.timestamp);
          setTimeout(() => d.state === "configured" && emit(held), 1);
        },
        flush: async () => {
          emit(0);
          needsKey = true;
        },
      };
      return d as unknown as VideoDecoder;
    },
  };
  return { env, open, decoded, read };
}
const soon = () => vi.advanceTimersByTimeAsync(20);

describe("the pictures of a preview", () => {
  afterEach(() => vi.useRealTimers());

  it("has the wanted ones, across two stretches, and lets go of the rest", async () => {
    vi.useFakeTimers();
    const f = fakeDecoding();
    const v = new PreviewVideo(f.env, source().segments, 1, () => {}, () => {});
    v.want([6, 7, 8, 9, 10]);
    await soon();
    for (const at of [6, 7, 8, 9, 10]) expect(v.picture(at)?.timestamp).toBe(at);
    expect(v.picture(5)).toBeNull();
    // Going on gives the decoder only the next one.
    f.decoded.length = 0;
    v.want([7, 8, 9, 10, 11]);
    await soon();
    expect(f.decoded).toEqual([11]);
    expect([...f.open].sort((a, b) => a - b)).toEqual([7, 8, 9, 10, 11]);
    v.release();
    expect(f.open.size).toBe(0);
  });

  it("starts from the key picture before after a jump", async () => {
    vi.useFakeTimers();
    const f = fakeDecoding();
    const v = new PreviewVideo(f.env, source().segments, 1, () => {}, () => {});
    v.want([16]);
    await soon();
    expect(f.decoded).toEqual([13, 14, 15, 16]);
    v.want([3, 2, 1]);
    await soon();
    for (const at of [1, 2, 3]) expect(v.picture(at)?.timestamp).toBe(at);
  });

  it("gets the last pictures out of a decoder that keeps them", async () => {
    vi.useFakeTimers();
    const f = fakeDecoding(2);
    const v = new PreviewVideo(f.env, source().segments, 1, () => {}, () => {});
    v.want([0, 1, 2]);
    await vi.advanceTimersByTimeAsync(300);
    expect(v.picture(2)?.timestamp).toBe(2);
    v.want([1, 2, 3]);
    await vi.advanceTimersByTimeAsync(300);
    expect(v.picture(3)?.timestamp).toBe(3);
  });

  it("has nothing in a gap", async () => {
    vi.useFakeTimers();
    const f = fakeDecoding();
    const v = new PreviewVideo(f.env, [{ from: 0, durationInFrames: 9, url: "/a" }, { from: 30, durationInFrames: 9, url: "/b" }], 1, () => {}, () => {});
    v.want([7, 8, 9, 10, 30]);
    await soon();
    expect(v.picture(8)?.timestamp).toBe(8);
    expect(v.picture(9)).toBeNull();
    expect(v.picture(30)?.timestamp).toBe(30);
  });

  it("drops the pictures of a stretch that changed and keeps the ones that didn't", async () => {
    vi.useFakeTimers();
    const f = fakeDecoding();
    const v = new PreviewVideo(f.env, source().segments, 1, () => {}, () => {});
    v.want([7, 8, 9, 10]);
    await soon();
    const kept = v.picture(8);
    v.setSegments([source().segments[0], { from: 9, durationInFrames: 9, url: "/new" }]);
    expect(v.picture(8)).toBe(kept);
    expect(v.picture(9)).toBeNull();
    await soon();
    expect(v.picture(9)?.timestamp).toBe(9);
    expect(f.read).toContain("/new");
  });

  it("shows each picture for two frames where the file has one of every two", async () => {
    vi.useFakeTimers();
    const f = fakeDecoding();
    const v = new PreviewVideo(f.env, [{ from: 0, durationInFrames: 18, url: "/a" }], 2, () => {}, () => {});
    v.want([4, 5, 6]);
    await soon();
    expect(v.picture(4)).toBe(v.picture(5));
    expect(v.picture(6)?.timestamp).toBe(6);
  });

  it("says when a file can't be read", async () => {
    vi.useFakeTimers();
    const fail = vi.fn();
    new PreviewVideo(fakeDecoding().env, [{ from: 0, durationInFrames: 9, url: "/broken" }], 1, () => {}, fail).want([0]);
    await soon();
    expect(fail).toHaveBeenCalledOnce();
  });
});

describe("the player's previews", () => {
  afterEach(() => vi.useRealTimers());
  const clip = scene({ from: 10, durationInFrames: 18 });
  const start = (sources: Record<string, PreviewSource>) => {
    const p = new ScenePreviews(fakeDecoding().env);
    p.setComposition(comp([clip]));
    p.setClock(clock());
    p.setSources(sources);
    return p;
  };

  it("has the first pictures of a clip ready before its cut", async () => {
    vi.useFakeTimers();
    const p = start({ s: source() });
    await soon();
    expect(p.picture("s", 0)?.timestamp).toBe(0);
  });

  it("has the start of the loop ready before its end", async () => {
    vi.useFakeTimers();
    const p = start({ s: source() });
    p.setClock(clock({ loop: { in: 12, last: 26 } }));
    p.at(25);
    await soon();
    expect(p.picture("s", 15)?.timestamp).toBe(15);
    expect(p.picture("s", 2)?.timestamp).toBe(2);
  });

  it("forgets a version the moment it isn't the one in force", async () => {
    vi.useFakeTimers();
    const p = start({ s: source() });
    await soon();
    expect(p.covers(clip, 0)).toBe(true);
    p.setSources({});
    expect(p.covers(clip, 0)).toBe(false);
    expect(p.picture("s", 0)).toBeNull();
  });

  it("draws live what it couldn't read, until there is another version", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = start({ s: source({ segments: [{ from: 0, durationInFrames: 18, url: "/broken" }] }) });
    await soon();
    expect(p.covers(clip, 0)).toBe(false);
    p.setSources({ s: source({ key: "k2" }) });
    expect(p.covers(clip, 0)).toBe(true);
  });

  it("says which frame plays live next, so the scene is drawn by then", () => {
    const p = start({ s: source({ segments: [source().segments[0]] }) });
    expect(p.liveSoon(clip, 2, 18)).toBe(9);
    p.setClock(clock({ playing: false }));
    expect(p.liveSoon(clip, 2, 18)).toBeNull();
  });
});

describe("a render", () => {
  it("has no previews: only the player turns them on", () => {
    expect(scenePreviews()).toBeNull();
    const template = join(process.cwd(), "src-tauri/resources/video-template");
    const starts = (readdirSync(template, { recursive: true }) as string[])
      .filter((f) => /\.(tsx?|mjs)$/.test(f) && !f.includes("node_modules"))
      .filter((f) => /startScenePreviews\(|setSources\(/.test(readFileSync(join(template, f), "utf8")))
      .map((f) => f.replace(/\\/g, "/"))
      .sort();
    expect(starts).toEqual(["nyxs/engine/scenePreview.ts", "nyxs/player.tsx"]);
    // And nothing a render bundles brings the player in.
    const users = (readdirSync(template, { recursive: true }) as string[])
      .filter((f) => /\.(tsx?|mjs)$/.test(f) && !f.includes("node_modules"))
      .filter((f) => /from "\.[^"]*\/player"/.test(readFileSync(join(template, f), "utf8")));
    expect(users).toEqual([]);
  });
});
