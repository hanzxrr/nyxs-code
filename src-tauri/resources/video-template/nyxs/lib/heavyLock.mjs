// One heavy video job at a time on this computer: a render, a proxy, a check or a contact sheet each
// open headless tabs that load the whole 3D world (about 2.5 GB a tab). Two at once from different
// sessions, projects or Nyxs windows added up and filled 20 of 32 GB (agloe, 2026-12-09). The lock is a
// file beside every runtime version, so every Nyxs on the machine takes its turn at the same door.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** How often the holder says it is still there. */
const BEAT_MS = 5_000;
/** A lock not refreshed for this long belongs to a process that hung or died without cleaning up. */
const STALE_MS = 60_000;
const POLL_MS = 1_000;
/** A waiter says it is still waiting this often: the app's timeouts count from the last word. */
const TELL_MS = 15_000;
/** Longer than any render this computer finishes: past it, something is wrong with the holder. */
const MAX_WAIT_MS = 2 * 60 * 60_000;
/** How long to wait for memory another program is using before giving up. */
const MEMORY_WAIT_MS = 2 * 60_000;
const GB = 1024 ** 3;

/** `~/.nyxs/video-runtime/heavy.lock`: shared by every runtime version, not one per version. */
export const lockFile = (runtimeDir) => path.join(path.dirname(path.resolve(runtimeDir)), "heavy.lock");

function holderOf(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: it exists, it's only someone else's.
    return e?.code === "EPERM";
  }
}

/** Whether the lock in `file` is left over: its process is gone, or it stopped refreshing it. */
export function isStale(file, { now = Date.now(), isAlive = alive } = {}) {
  const st = fs.statSync(file, { throwIfNoEntry: false });
  if (!st) return false;
  if (now - st.mtimeMs > STALE_MS) return true;
  const holder = holderOf(file);
  // Unreadable while young: being written right now.
  return Number.isInteger(holder?.pid) ? !isAlive(holder.pid) : false;
}

/** What a waiting job tells the app, about whoever holds the lock. */
export function waitingStage(holder) {
  const what = holder?.task ? `${holder.task}${holder.project ? ` of ${holder.project}` : ""}` : "another video job";
  return `waiting for ${what} to finish`;
}

/**
 * Waits for the machine's heavy-job lock and takes it. `onWait(stage)` hears who it's waiting for, when
 * that changes and every few seconds. Answers the function that gives it back; leaving the process
 * gives it back too, and a killed process's lock is taken over once seen dead.
 */
export async function takeHeavyLock(file, { task, project = null, onWait = () => {}, maxWaitMs = MAX_WAIT_MS, pollMs = POLL_MS, isAlive = alive } = {}) {
  const started = Date.now();
  let told = null;
  let toldAt = 0;
  for (;;) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // `wx`: only one process can create it, on every platform.
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, task, project, since: Date.now() }), { flag: "wx" });
      break;
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
    }
    const holder = holderOf(file);
    if (isStale(file, { isAlive })) {
      // Removed only if it's still the one judged stale: another waiter may have taken it meanwhile.
      if (JSON.stringify(holderOf(file)) === JSON.stringify(holder)) fs.rmSync(file, { force: true });
      continue;
    }
    if (Date.now() - started > maxWaitMs) {
      throw new Error(`Waited ${Math.round(maxWaitMs / 60_000)} minutes for another video job (${holder?.task ?? "unknown"}, process ${holder?.pid ?? "?"}) that never finished. Stop it, or end that process, and try again.`);
    }
    const stage = waitingStage(holder);
    if (stage !== told || Date.now() - toldAt >= TELL_MS) {
      told = stage;
      toldAt = Date.now();
      onWait(stage);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  const beat = setInterval(() => {
    const now = new Date();
    try {
      fs.utimesSync(file, now, now);
    } catch {
      // Gone (taken over as stale after a stall): the job goes on, the next one won't wait for it.
    }
  }, BEAT_MS);
  beat.unref();
  let given = false;
  const release = () => {
    if (given) return;
    given = true;
    clearInterval(beat);
    process.off("exit", release);
    if (holderOf(file)?.pid === process.pid) fs.rmSync(file, { force: true });
  };
  process.on("exit", release);
  return { release, waitedMs: Date.now() - started };
}

/**
 * A job's turn to draw: the machine's lock, then memory for one tab (`perTab` bytes). While it waits,
 * `progress` events say so with a stage that starts with "waiting". Answers `{ release, waitedMs }`.
 */
export async function heavyTurn({ runtimeDir, task, projectDir = null, perTab, emit }) {
  const onWait = (stage) => emit({ type: "progress", stage, progress: 0 });
  const started = Date.now();
  const turn = await takeHeavyLock(lockFile(runtimeDir), { task, project: projectDir ? path.basename(projectDir) : null, onWait });
  try {
    await waitForMemory(perTab, { onWait });
  } catch (e) {
    turn.release();
    throw e;
  }
  return { release: turn.release, waitedMs: Date.now() - started };
}

/**
 * Waits until there is memory for one tab of this job (`perTab` bytes), then answers. If another
 * program keeps it, fails with what is free and what is needed instead of starting a job that would
 * push the computer into swapping.
 */
export async function waitForMemory(perTab, { onWait = () => {}, freeMem = os.freemem, maxWaitMs = MEMORY_WAIT_MS, pollMs = POLL_MS } = {}) {
  const started = Date.now();
  let toldAt = 0;
  for (;;) {
    const free = freeMem();
    if (free >= perTab) return;
    if (Date.now() - started >= maxWaitMs) {
      throw new Error(`Not enough free memory to draw this video: ${(free / GB).toFixed(1)} GB free, and one tab needs about ${(perTab / GB).toFixed(1)} GB. Close other programs, renders or Nyxs windows and try again.`);
    }
    if (Date.now() - toldAt >= TELL_MS) {
      toldAt = Date.now();
      onWait("waiting for free memory");
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}
