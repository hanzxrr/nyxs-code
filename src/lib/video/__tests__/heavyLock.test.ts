import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { heavyTurn, isStale, lockFile, takeHeavyLock, waitForMemory, waitingStage } from "../../../../src-tauri/resources/video-template/nyxs/lib/heavyLock.mjs";

const GB = 1024 ** 3;
const dirs: string[] = [];

function lockIn(): string {
  const d = mkdtempSync(path.join(tmpdir(), "nyxs-heavy-"));
  dirs.push(d);
  return path.join(d, "heavy.lock");
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("heavy video jobs take turns", () => {
  it("lives beside every runtime version, not inside one", () => {
    expect(lockFile(path.join("home", ".nyxs", "video-runtime", "a51d4e07"))).toBe(path.resolve("home", ".nyxs", "video-runtime", "heavy.lock"));
  });

  it("makes the second job wait until the first gives its turn back", async () => {
    const file = lockIn();
    const first = await takeHeavyLock(file, { task: "proxy", project: "agloe" });
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ pid: process.pid, task: "proxy", project: "agloe" });
    const heard: string[] = [];
    let second: { release: () => void } | null = null;
    const waiting = takeHeavyLock(file, { task: "check", pollMs: 10, onWait: (s: string) => heard.push(s), isAlive: () => true }).then((t: { release: () => void }) => (second = t));
    await new Promise((r) => setTimeout(r, 60));
    expect(second).toBeNull();
    expect(heard).toEqual(["waiting for proxy of agloe to finish"]);
    first.release();
    await waiting;
    expect(JSON.parse(readFileSync(file, "utf8")).task).toBe("check");
    second!.release();
    expect(existsSync(file)).toBe(false);
  });

  it("takes over a lock whose process is gone or stopped refreshing it", async () => {
    const file = lockIn();
    writeFileSync(file, JSON.stringify({ pid: 999_999, task: "render" }));
    expect(isStale(file, { isAlive: () => false })).toBe(true);
    expect(isStale(file, { isAlive: () => true })).toBe(false);
    // Alive by its id, but silent for minutes: a reused id or a hung process.
    const old = new Date(Date.now() - 5 * 60_000);
    utimesSync(file, old, old);
    expect(isStale(file, { isAlive: () => true })).toBe(true);
    const turn = await takeHeavyLock(file, { task: "proxy", pollMs: 10, isAlive: () => false });
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(process.pid);
    turn.release();
  });

  it("gives up with who holds it after waiting too long", async () => {
    const file = lockIn();
    writeFileSync(file, JSON.stringify({ pid: 4242, task: "render", project: "agloe" }));
    await expect(takeHeavyLock(file, { task: "proxy", pollMs: 5, maxWaitMs: 20, isAlive: () => true })).rejects.toThrow(/render.*4242/);
  });

  it("waits for memory, then fails saying what is free and what one tab needs", async () => {
    let free = 1 * GB;
    const heard: string[] = [];
    const ok = waitForMemory(2.5 * GB, { freeMem: () => free, pollMs: 5, onWait: (s: string) => heard.push(s) });
    await new Promise((r) => setTimeout(r, 20));
    free = 3 * GB;
    await ok;
    expect(heard).toEqual(["waiting for free memory"]);
    await expect(waitForMemory(2.5 * GB, { freeMem: () => GB, pollMs: 5, maxWaitMs: 15 })).rejects.toThrow(/1\.0 GB free.*2\.5 GB/);
  });

  it("tells the app it is waiting with a stage the app recognises", async () => {
    expect(waitingStage(null)).toBe("waiting for another video job to finish");
    const runtimeDir = path.join(path.dirname(lockIn()), "runtime-v1");
    const events: { stage: string }[] = [];
    const turn = await heavyTurn({ runtimeDir, task: "render", projectDir: "/videos/agloe", perTab: 1, emit: (e: { stage: string }) => events.push(e) });
    expect(events).toEqual([]);
    expect(JSON.parse(readFileSync(lockFile(runtimeDir), "utf8")).project).toBe("agloe");
    turn.release();
  });
});
