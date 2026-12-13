// When the scenes' previews are asked for, and what of them reaches the player.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScenePreviewRequest, ScenePreviewStatus } from "../scenePreview";
import { ASK_AFTER_MS, missingPreview, ScenePreviewFeed, scenePreviewText, setScenePreviewFeed } from "../scenePreviewFeed";
import type { Clip, Composition, Timeline } from "../timelineSchema";

const scene = (id: string, from: number, o: Partial<Clip> = {}): Clip =>
  ({ id, type: "scene", from, durationInFrames: 100, file: "A", exportName: "A", props: { n: 1 }, ...o }) as Clip;
const doc = (...clips: Clip[]): Timeline =>
  ({
    version: 1,
    assets: [],
    compositions: [{ id: "Main", name: "Main", width: 1080, height: 1920, fps: 30, durationInFrames: 900, background: "#000", markers: [], tracks: [{ id: "t", name: "", kind: "video", clips }] }],
  }) as unknown as Timeline;
const comp = (t: Timeline): Composition => t.compositions[0];

const answer = (clipId: string, o: Partial<ScenePreviewStatus> = {}): ScenePreviewStatus => ({
  workspace: "ws", slug: "v", compositionId: "Main", clipId, key: "k1", state: "ready", done: 100, total: 100,
  segments: [{ from: 0, durationInFrames: 100, url: `/${clipId}/0.mp4` }], transparent: false, ...o,
});

function setup(reply: (r: ScenePreviewRequest) => ScenePreviewStatus | Promise<ScenePreviewStatus> = (r) => answer(r.clipId)) {
  const asked: ScenePreviewRequest[] = [];
  const sent: string[][] = [];
  const o = { playhead: 0 };
  const save = vi.fn(async () => {});
  const feed = new ScenePreviewFeed({
    request: async (r) => {
      asked.push(r);
      return reply(r);
    },
    save,
    playhead: () => o.playhead,
    send: (p) => sent.push(Object.keys(p)),
    warn: () => {},
  });
  return { feed, asked, sent, save, o };
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  setScenePreviewFeed(null);
  vi.useRealTimers();
});

describe("asking for the previews", () => {
  it("waits for the edits to stop, saves, and starts near the playhead", async () => {
    const { feed, asked, save, o } = setup();
    o.playhead = 230;
    feed.setActive(true);
    feed.document(doc(scene("a", 0), scene("b", 200)), "Main");
    await wait(ASK_AFTER_MS - 100);
    feed.document(doc(scene("a", 0, { props: { n: 2 } } as Partial<Clip>), scene("b", 200)), "Main");
    await wait(ASK_AFTER_MS - 100);
    expect(asked).toEqual([]);
    await wait(200);
    expect(save).toHaveBeenCalledOnce();
    expect(asked).toEqual([{ compositionId: "Main", clipId: "b", nearFrame: 30 }, { compositionId: "Main", clipId: "a" }]);
  });

  it("never asks while it plays, nor out of sight", async () => {
    const { feed, asked } = setup();
    feed.document(doc(scene("a", 0)), "Main");
    await wait(ASK_AFTER_MS * 2);
    expect(asked).toEqual([]);
    feed.setActive(true);
    feed.setPlaying(true);
    await wait(ASK_AFTER_MS * 2);
    expect(asked).toEqual([]);
    feed.setPlaying(false);
    await wait(ASK_AFTER_MS + 10);
    expect(asked).toHaveLength(1);
  });

  it("asks again only for the scenes that draw something else", async () => {
    const { feed, asked } = setup();
    feed.setActive(true);
    const a = scene("a", 0);
    feed.document(doc(a, scene("b", 200)), "Main");
    await wait(ASK_AFTER_MS + 10);
    asked.length = 0;
    // Moved, faded and renamed: it draws the same.
    feed.document(doc(a, scene("b", 300, { name: "B", opacity: 0.5 } as Partial<Clip>)), "Main");
    await wait(ASK_AFTER_MS + 10);
    expect(asked).toEqual([]);
    feed.document(doc(a, scene("b", 300, { props: { n: 9 } } as Partial<Clip>)), "Main");
    await wait(ASK_AFTER_MS + 10);
    expect(asked.map((r) => r.clipId)).toEqual(["b"]);
  });

  it("forces a scene that looked light and stuttered, once", async () => {
    const { feed, asked } = setup((r) => answer(r.clipId, r.force ? { state: "queued", done: 0, segments: [] } : { state: "notNeeded", done: 0, segments: [] }));
    feed.setActive(true);
    feed.document(doc(scene("a", 0)), "Main");
    await wait(ASK_AFTER_MS + 10);
    feed.setPlaying(true);
    feed.stutter("a");
    feed.setPlaying(false);
    await wait(ASK_AFTER_MS + 10);
    expect(asked.map((r) => r.force)).toEqual([undefined, true]);
  });
});

describe("what reaches the player", () => {
  it("is taken back the moment the scene changes", async () => {
    const { feed, sent } = setup();
    feed.setActive(true);
    feed.document(doc(scene("a", 0)), "Main");
    await wait(ASK_AFTER_MS + 10);
    expect(sent.at(-1)).toEqual(["a"]);
    feed.document(doc(scene("a", 0, { props: { n: 2 } } as Partial<Clip>)), "Main");
    expect(sent.at(-1)).toEqual([]);
    await wait(ASK_AFTER_MS + 10);
    expect(sent.at(-1)).toEqual(["a"]);
    feed.rebuilt();
    expect(sent.at(-1)).toEqual([]);
  });

  it("leaves out what failed or can't be replaced", async () => {
    const { feed, sent } = setup((r) => answer(r.clipId, { state: r.clipId === "a" ? "error" : "unsupported" }));
    feed.setActive(true);
    feed.document(doc(scene("a", 0), scene("b", 200)), "Main");
    await wait(ASK_AFTER_MS + 10);
    expect(sent.flat()).toEqual([]);
  });

  it("grows with the news, also one that came before the answer, and ignores another version's", async () => {
    let reply: (s: ScenePreviewStatus) => void = () => {};
    const { feed } = setup(() => new Promise((r) => (reply = r)));
    feed.setActive(true);
    feed.document(doc(scene("a", 0)), "Main");
    await wait(ASK_AFTER_MS + 10);
    feed.heard(answer("a", { state: "drawing", done: 40 }));
    reply(answer("a", { state: "queued", done: 0, segments: [] }));
    await wait(1);
    expect(feed.status("a")?.done).toBe(40);
    feed.heard(answer("a", { state: "drawing", done: 60 }));
    expect(feed.status("a")?.done).toBe(60);
    feed.heard(answer("a", { key: "old", state: "ready" }));
    expect(feed.status("a")?.done).toBe(60);
  });

  it("is nothing while the agent looks at a frame", async () => {
    const { feed, sent } = setup();
    feed.setActive(true);
    feed.document(doc(scene("a", 0)), "Main");
    await wait(ASK_AFTER_MS + 10);
    await feed.without(async () => expect(sent.at(-1)).toEqual([]));
    expect(sent.at(-1)).toEqual(["a"]);
  });
});

describe("what is said about it", () => {
  const t = doc(scene("a", 0));
  const drawing = answer("a", { state: "drawing", done: 45, segments: [{ from: 0, durationInFrames: 45, url: "/0.mp4" }] });

  it("only where the frame on screen misses it", () => {
    expect(missingPreview(comp(t), 10, () => drawing)).toBeNull();
    expect(missingPreview(comp(t), 50, () => drawing)).toBe(45);
    expect(missingPreview(comp(t), 200, () => drawing)).toBeNull();
    expect(missingPreview(comp(t), 50, () => answer("a", { state: "notNeeded", segments: [] }))).toBeNull();
    expect(missingPreview(comp(t), 50, () => null)).toBeNull();
  });

  it("to the agent, in one line", async () => {
    const { feed } = setup(() => drawing);
    feed.setActive(true);
    feed.document(t, "Main");
    setScenePreviewFeed(feed);
    expect(scenePreviewText(comp(t))).toContain("a not asked for yet");
    await wait(ASK_AFTER_MS + 10);
    expect(scenePreviewText(comp(t))).toContain("a being prepared, 45% ready");
    expect(scenePreviewText(comp(doc()))).toBeNull();
  });
});
