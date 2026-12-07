import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToPlayerMessage } from "@/lib/video/playerProtocol";
import type { Timeline } from "@/lib/video/timelineSchema";
import { LOAD_COALESCE_MS, createLoadSender, playerDocument } from "../playerSync";

function doc(tag: string, comps = ["Main", "Extra"]): Timeline {
  return {
    version: 1,
    assets: [],
    compositions: comps.map((id) => ({ id, name: id, width: 1920, height: 1080, fps: 30, durationInFrames: 300, background: "#000", markers: [], tracks: [], tag })) as unknown as Timeline["compositions"],
  };
}

const ids = (msgs: ToPlayerMessage[]) => msgs.map((m) => (m.type === "load" ? m.timeline.compositions[0].id + ":" + (m.timeline.compositions[0] as unknown as { tag: string }).tag : m.type));

describe("playerDocument", () => {
  it("keeps only the composition on screen", () => {
    const tl = doc("a");
    const one = playerDocument(tl, "Extra");
    expect(one.compositions.map((c) => c.id)).toEqual(["Extra"]);
    expect(one.assets).toBe(tl.assets);
  });

  it("returns the document itself when there is nothing to drop", () => {
    const tl = doc("a", ["Main"]);
    expect(playerDocument(tl, "Main")).toBe(tl);
  });
});

describe("load sender", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends the first edit at once", () => {
    const sent: ToPlayerMessage[] = [];
    const sender = createLoadSender((m) => sent.push(m));
    sender.send(doc("a"), "Main");
    expect(ids(sent)).toEqual(["Main:a"]);
  });

  it("turns a burst into one load with the last document", () => {
    const sent: ToPlayerMessage[] = [];
    const sender = createLoadSender((m) => sent.push(m));
    sender.send(doc("a"), "Main");
    vi.advanceTimersByTime(10);
    sender.send(doc("b"), "Main");
    vi.advanceTimersByTime(10);
    sender.send(doc("c"), "Main");
    vi.advanceTimersByTime(LOAD_COALESCE_MS);
    expect(ids(sent)).toEqual(["Main:a", "Main:c"]);
  });

  it("ends a burst with the state it ends in, also an undo", () => {
    const sent: ToPlayerMessage[] = [];
    const sender = createLoadSender((m) => sent.push(m));
    sender.send(doc("before"), "Main");
    vi.advanceTimersByTime(LOAD_COALESCE_MS);
    sender.send(doc("edit-1"), "Main");
    sender.send(doc("edit-2"), "Main");
    vi.advanceTimersByTime(5);
    sender.send(doc("before"), "Main"); // undone back to where it was
    vi.advanceTimersByTime(LOAD_COALESCE_MS);
    const last = sent.at(-1);
    expect(ids(sent).slice(0, 1)).toEqual(["Main:before"]);
    expect(last?.type === "load" && (last.timeline.compositions[0] as unknown as { tag: string }).tag).toBe("before");
  });

  it("sends once per frame while dragging", () => {
    const sent: ToPlayerMessage[] = [];
    let dragging = true;
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const sender = createLoadSender((m) => sent.push(m), { draggin: () => dragging });
    for (let i = 0; i < 10; i++) sender.send(doc(`d${i}`), "Main");
    expect(sent).toHaveLength(0);
    frames.shift()!(0);
    expect(ids(sent)).toEqual(["Main:d9"]);
    vi.unstubAllGlobals();
    dragging = false;
  });

  it("keeps waiting for the window, not for each edit", () => {
    const sent: ToPlayerMessage[] = [];
    const sender = createLoadSender((m) => sent.push(m));
    sender.send(doc("a"), "Main");
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(30);
      sender.send(doc(`e${i}`), "Main");
    }
    vi.advanceTimersByTime(LOAD_COALESCE_MS);
    expect(sent.length).toBeLessThanOrEqual(4);
    expect(ids(sent).at(-1)).toBe("Main:e9");
  });

  it("a forced send flushes what is pending and cancels it", () => {
    const sent: ToPlayerMessage[] = [];
    const sender = createLoadSender((m) => sent.push(m));
    sender.send(doc("a"), "Main");
    sender.send(doc("b"), "Main", { now: true });
    expect(ids(sent)).toEqual(["Main:a", "Main:b"]);
    sender.send(doc("c"), "Main"); // inside the window: waits
    sender.cancel();
    vi.advanceTimersByTime(LOAD_COALESCE_MS);
    expect(ids(sent)).toEqual(["Main:a", "Main:b"]);
  });
});