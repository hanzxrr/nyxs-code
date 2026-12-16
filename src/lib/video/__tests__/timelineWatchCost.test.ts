import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Timeline } from "../timelineSchema";

// What following timeline.json costs the page while the project folder keeps changing (a render
// writing its output every second): the real watcher and store, with the backend faked as Tauri
// sends it, every answer through JSON like the IPC's.

type Handler = (e: { payload: unknown }) => void;
const handlers = new Map<string, Handler>();
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (event: string, cb: Handler) => {
    handlers.set(event, cb);
    return () => {};
  }),
}));

let disk = "";
let diskHash = "h0";
let hashes = 0;
const reads: { cmd: string; bytes: number }[] = [];
const viaIpc = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));
vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    if (cmd === "video_read_timeline" && !Array.isArray(args.known)) {
      reads.push({ cmd, bytes: disk.length });
      return viaIpc(disk);
    }
    if (cmd === "video_read_timeline") {
      // As `read_timeline_checked` in video/mod.rs answers when asked with `known`.
      const answer = (args.known as string[]).includes(diskHash) ? null : { text: disk, hash: diskHash };
      reads.push({ cmd, bytes: answer ? disk.length : 0 });
      return viaIpc(answer);
    }
    if (cmd === "video_write_timeline") {
      disk = args.json as string;
      diskHash = `h${++hashes}`;
      return viaIpc(diskHash);
    }
    return undefined;
  },
}));

const store = await import("../timelineStore");

function caption(i: number): Extract<Clip, { type: "text" }> {
  return {
    id: `c${i}`,
    type: "text",
    from: i * 10,
    durationInFrames: 10,
    text: `Line ${i} of what the narrator says`,
    style: { fontFamily: "Inter", fontSize: 48, fontWeight: 700, color: "#ffffff", align: "center" },
  };
}

/** About 1 MB pretty-printed, three times the biggest timeline of the shorts channel. */
function bigTimeline(): Timeline {
  const clips = Array.from({ length: 3000 }, (_, i) => caption(i));
  return {
    version: 1,
    assets: [],
    compositions: [
      {
        id: "Main",
        name: "Main",
        width: 1080,
        height: 1920,
        fps: 30,
        durationInFrames: 30_000,
        background: "#000000",
        tracks: [{ id: "t1", name: "Captions", kind: "text", clips }],
        markers: [],
      },
    ],
  };
}

const WS = "/ws";
const OUT = `${WS}/videos/big/out/render.mp4`;
const fire = (paths?: string[]) => handlers.get("fs-change")?.({ payload: { root: WS, ...(paths ? { paths } : {}) } });

async function run(events: number, paths: () => string[] | undefined): Promise<{ reads: number; bytes: number; ms: number }> {
  reads.length = 0;
  const start = performance.now();
  for (let i = 0; i < events; i++) {
    fire(paths());
    await vi.advanceTimersByTimeAsync(250);
  }
  const ms = performance.now() - start;
  return { reads: reads.length, bytes: reads.reduce((n, r) => n + r.bytes, 0), ms: Math.round(ms) };
}

describe("following timeline.json while the folder changes", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    disk = store.serializeTimeline(bigTimeline());
    diskHash = "h0";
    await store.openTimeline(WS, "big");
    await vi.advanceTimersByTimeAsync(250);
  });

  afterEach(() => {
    store.resetTimelineStoreForTests();
    vi.useRealTimers();
  });

  it("doesn't read the document for changes elsewhere in the folder", async () => {
    expect(store.getTimelineState().status).toBe("ready");
    const r = await run(50, () => [OUT]);
    console.info(`[cost] 50 unrelated changes, ${(disk.length / 1e6).toFixed(2)} MB timeline: ${r.reads} reads, ${(r.bytes / 1e6).toFixed(1)} MB over IPC, ${r.ms} ms`);
    expect(r.reads).toBe(0);
  });

  it("reads only a hash back for the echo of its own saves", async () => {
    let n = 0;
    const r = await run(20, () => {
      store.timelineActions.updateClip("c0", { text: `edit ${++n}` });
      return [`${WS}/videos/big/timeline.json`];
    });
    console.info(`[cost] 20 saves and their echoes: ${r.reads} reads, ${(r.bytes / 1e6).toFixed(1)} MB over IPC, ${r.ms} ms`);
    expect(r.bytes).toBe(0);
  });

  it("still reads when the event can't say what changed, and loads a real outside edit", async () => {
    const r = await run(10, () => undefined);
    console.info(`[cost] 10 changes without paths: ${r.reads} reads, ${(r.bytes / 1e6).toFixed(1)} MB over IPC, ${r.ms} ms`);
    expect(r.bytes).toBe(0);
    const edited = bigTimeline();
    edited.compositions[0].tracks[0].clips[0] = { ...caption(0), text: "the agent's" };
    disk = store.serializeTimeline(edited);
    diskHash = "outside";
    await run(1, () => [`${WS}/videos/big/timeline.json`]);
    const first = store.getTimelineState().timeline!.compositions[0].tracks[0].clips[0];
    expect(first.type === "text" && first.text).toBe("the agent's");
  });

  it("times one outside edit of the big document", async () => {
    const edited = bigTimeline();
    edited.compositions[0].tracks[0].clips[1] = { ...caption(1), text: "changed" };
    disk = JSON.stringify(edited);
    diskHash = "outside";
    const start = performance.now();
    await store.checkExternalChange();
    console.info(`[cost] checkExternalChange of a ${(disk.length / 1e6).toFixed(2)} MB outside edit: ${Math.round(performance.now() - start)} ms`);
    const second = store.getTimelineState().timeline!.compositions[0].tracks[0].clips[1];
    expect(second.type === "text" && second.text).toBe("changed");
  });
});
