import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { heavyTurn, inBackground, lockFile, takeHeavyLock, wantedBy } from "../../../../src-tauri/resources/video-template/nyxs/lib/heavyLock.mjs";
import { sharedRoot } from "../../../../src-tauri/resources/video-template/nyxs/lib/marks.mjs";
import { playerPriority, playingSince, PRIORITY, SLOW_STAGE, WAITING_STAGE, waitMs } from "../../../../src-tauri/resources/video-template/nyxs/lib/playerPriority.mjs";

const dirs: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A runtime folder whose shared root is a new empty one. */
function runtime() {
  const root = mkdtempSync(path.join(tmpdir(), "nyxs-playing-"));
  dirs.push(root);
  return { root, runtimeDir: path.join(root, "v1") };
}

/** What a window of the app writes (src-tauri/src/video/playing.rs). */
function play(root: string, window: string, { since = Date.now(), pid = process.pid, age = 0 } = {}) {
  const file = path.join(root, `playing-${pid}-${window}.json`);
  writeFileSync(file, JSON.stringify({ pid, since }));
  const at = new Date(Date.now() - age);
  utimesSync(file, at, at);
  return () => rmSync(file, { force: true });
}

/** `inBackground` with the waits of a test. */
const quick = { watchMs: 5, leaveMs: 10_000, memoryRetryMs: 10, pollMs: 5, player: { pollMs: 5 } };
type Turn = { between: () => Promise<void>; cancelSignal: (cb: () => void) => void };

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("the player's signal", () => {
  it("counts each window, and stops counting on pause, without news, or with its process gone", () => {
    const { root } = runtime();
    expect(playingSince(root)).toBeNull();
    const now = Date.now();
    const pauseFirst = play(root, "main", { since: now - 9000 });
    const pauseSecond = play(root, "other", { since: now - 3000 });
    expect(playingSince(root)).toBe(now - 9000);
    pauseFirst();
    expect(playingSince(root)).toBe(now - 3000);
    pauseSecond();
    expect(playingSince(root)).toBeNull();
    play(root, "hung", { age: PRIORITY.staleMs + 1000 });
    expect(playingSince(root)).toBeNull();
    play(root, "closed", { pid: 999_999 });
    expect(playingSince(root, { isAlive: (pid: number) => pid !== 999_999 })).toBeNull();
  });

  it("doesn't pile up what killed processes left", () => {
    const { root } = runtime();
    play(root, "old", { age: 2 * 60 * 60_000 });
    expect(playingSince(root)).toBeNull();
    expect(readdirSync(root)).toEqual([]);
  });

  it("is shared by a development build and the installed app", () => {
    expect(sharedRoot(path.join("h", ".nyxs", "video-runtime-dev", "v2"))).toBe(sharedRoot(path.join("h", ".nyxs", "video-runtime", "v1")));
  });
});

describe("waiting for the player between frames", () => {
  it("stops a review, lets one frame by now and then in a long playback, and never a patient job", () => {
    const now = 1_000_000;
    expect(waitMs({ now, since: null, lastPass: now })).toBe(0);
    expect(waitMs({ now, since: now - 1000, lastPass: 0 })).toBe(PRIORITY.pollMs);
    const long = now - PRIORITY.longMs;
    expect(waitMs({ now, since: long, lastPass: now - PRIORITY.trickleMs })).toBe(0);
    expect(waitMs({ now, since: long, lastPass: now - PRIORITY.trickleMs + 100 })).toBe(100);
    expect(waitMs({ now, since: long, lastPass: 0, patient: true })).toBe(PRIORITY.pollMs);
  });

  it("goes on at once when it pauses, having said why it waited", async () => {
    const { root } = runtime();
    const heard: string[] = [];
    const between = playerPriority({ root, onWait: (s: string) => heard.push(s), tuning: { pollMs: 5 } });
    await between();
    const pause = play(root, "main");
    let passed = false;
    const waiting = between().then(() => { passed = true; });
    await sleep(40);
    expect(passed).toBe(false);
    pause();
    await waiting;
    expect(heard).toEqual([WAITING_STAGE]);
    // The app restarts its time limit on these (`is_waiting` in src-tauri/src/video/tools.rs).
    for (const stage of [WAITING_STAGE, SLOW_STAGE]) expect(stage).toMatch(/^waiting/);
  });

  it("keeps saying it waits, so nothing takes it for hung", async () => {
    const { root } = runtime();
    const heard: string[] = [];
    const pause = play(root, "main");
    const waiting = playerPriority({ root, onWait: (s: string) => heard.push(s), tuning: { pollMs: 5, tellMs: 20 } })();
    await sleep(120);
    pause();
    await waiting;
    expect(heard.length).toBeGreaterThan(2);
  });

  it("lets one tab through at a time in a long playback", async () => {
    const { root } = runtime();
    play(root, "main", { since: Date.now() - 60_000 });
    const between = playerPriority({ root, tuning: { pollMs: 5, trickleMs: 60 } });
    await between();
    const at: number[] = [];
    const started = Date.now();
    await Promise.all([1, 2].map(() => between().then(() => at.push(Date.now() - started))));
    // The wait counts from the turn before, so a busy PC measures a little under the 60 ms.
    expect(at[0]).toBeGreaterThanOrEqual(40);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(40);
  });

  it("doesn't keep a render waiting behind a review that waits for the player", async () => {
    const { root, runtimeDir } = runtime();
    const review = await heavyTurn({ runtimeDir, task: "check", perTab: 1, emit: () => {} });
    play(root, "main");
    let passed = false;
    const frame = review.between().then(() => { passed = true; });
    await sleep(60);
    expect(passed).toBe(false);
    const render = takeHeavyLock(lockFile(runtimeDir), { task: "render", pollMs: 10 });
    await frame;
    review.release();
    (await render).release();
  });
});

describe("work in the background", () => {
  it("gives its turn up to a job that waits, after closing what it had open, and starts again after", async () => {
    const { root, runtimeDir } = runtime();
    const file = lockFile(runtimeDir);
    const done: number[] = [];
    let drawing = 0;
    let most = 0;
    let runs = 0;
    const work = inBackground({ runtimeDir, task: "scene previews", projectDir: "/v/agloe", perTab: 1, emit: () => {}, tuning: quick }, async (turn: Turn) => {
      runs++;
      drawing++;
      most = Math.max(most, drawing);
      try {
        for (let f = 0; f < 30; f++) {
          if (done.includes(f)) continue;
          await sleep(3);
          done.push(f);
          await turn.between();
        }
        return "made";
      } finally {
        // A browser takes a moment to close.
        await sleep(20);
        drawing--;
      }
    });
    await sleep(25);
    expect(JSON.parse(readFileSync(file, "utf8")).task).toBe("scene previews");
    const heard: string[] = [];
    const other = await takeHeavyLock(file, { task: "render", pollMs: 5, onWait: (s: string) => heard.push(s) });
    expect(heard[0]).toBe("waiting for scene previews of agloe to finish");
    drawing++;
    most = Math.max(most, drawing);
    const stoppedAt = done.length;
    await sleep(60);
    expect(done).toHaveLength(stoppedAt);
    drawing--;
    other.release();
    expect(await work).toBe("made");
    expect(most).toBe(1);
    expect(runs).toBe(2);
    expect(done).toEqual(Array.from({ length: 30 }, (_, i) => i));
    expect(existsSync(file)).toBe(false);
    expect(wantedBy(file)).toEqual([]);
    expect(readdirSync(root)).toEqual([]);
  });

  it("stops a long draw in the middle through Remotion's cancel signal", async () => {
    const { runtimeDir } = runtime();
    let runs = 0;
    const work = inBackground({ runtimeDir, task: "scene previews", perTab: 1, emit: () => {}, tuning: quick }, (turn: Turn) => {
      if (++runs > 1) return Promise.resolve(runs);
      return new Promise((_, reject) => turn.cancelSignal(() => reject(new Error("renderFrames() got cancelled"))));
    });
    await sleep(20);
    (await takeHeavyLock(lockFile(runtimeDir), { task: "check", pollMs: 5 })).release();
    expect(await work).toBe(2);
  });

  it("doesn't start while the user plays, and lets its turn and memory go in a long playback", async () => {
    const { root, runtimeDir } = runtime();
    let pause = play(root, "main");
    let runs = 0;
    let left = false;
    const work = inBackground({ runtimeDir, task: "scene previews", perTab: 1, emit: () => {}, tuning: { ...quick, leaveMs: 30 } }, async (turn: Turn) => {
      if (++runs > 1) return "made";
      pause = play(root, "main");
      try {
        await turn.between();
      } finally {
        left = true;
      }
    });
    await sleep(40);
    expect(runs).toBe(0);
    pause();
    await expect.poll(() => left).toBe(true);
    await sleep(10);
    expect(existsSync(lockFile(runtimeDir))).toBe(false);
    pause();
    expect(await work).toBe("made");
  });

  it("takes over the turn of a process that died with it", async () => {
    const { runtimeDir } = runtime();
    writeFileSync(lockFile(runtimeDir), JSON.stringify({ pid: 999_999, task: "render" }));
    const isAlive = (pid: number) => pid !== 999_999;
    expect(await inBackground({ runtimeDir, task: "scene previews", perTab: 1, emit: () => {}, isAlive, tuning: quick }, async () => "made")).toBe("made");
  });

  it("waits for memory without holding the turn, and lets a real fault out", async () => {
    const { runtimeDir } = runtime();
    let free = 0;
    const stages: string[] = [];
    const work = inBackground({ runtimeDir, task: "scene previews", perTab: 10, freeMem: () => free, emit: (e: { stage: string }) => stages.push(e.stage), tuning: quick }, async () => {
      throw new Error("The scene is broken");
    });
    const failed = expect(work).rejects.toThrow("The scene is broken");
    await sleep(30);
    expect(stages).toContain("waiting for free memory");
    free = 20;
    await failed;
    expect(existsSync(lockFile(runtimeDir))).toBe(false);
  });
});
