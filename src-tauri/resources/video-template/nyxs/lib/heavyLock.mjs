// One heavy video job at a time on this computer: a render, a proxy, a check or a contact sheet each
// open headless tabs that load the whole 3D world (about 2.5 GB a tab). Two at once from different
// sessions, projects or Nyxs windows added up and filled 20 of 32 GB (agloe, 2026-12-09). The lock is a
// file beside every runtime version, so every Nyxs on the machine takes its turn at the same door.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { alive, marksIn, sharedRoot, touch } from "./marks.mjs";
import { playerPriority } from "./playerPriority.mjs";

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
/** Who waits leaves a mark: work in the background gives its turn up when it sees one. */
const WANTED_PREFIX = "heavy-wanted-";
/** Marks are refreshed at each look at the lock, so a few missed ones mean nobody waits. */
const WANTED_STALE_MS = 10_000;
/** How soon work in the background notices that another job wants its turn. */
const WATCH_MS = 500;
/** Held this long by the player, work in the background closes its tabs: a 3D one keeps about 2.5 GB, and the card's
 *  memory is what the player is short of. */
const LEAVE_MS = 60_000;
/** How often work in the background looks for free memory. */
const MEMORY_RETRY_MS = 15_000;
const GB = 1024 ** 3;

/** `~/.nyxs/video-runtime/heavy.lock`: shared by every runtime version, not one per version. */
export const lockFile = (runtimeDir) => path.join(sharedRoot(runtimeDir), "heavy.lock");

function holderOf(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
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

/** The jobs waiting for the lock in `file` that shouldn't have to: none of them is background work. */
export const wantedBy = (file, { isAlive } = {}) => marksIn(path.dirname(file), WANTED_PREFIX, { staleMs: WANTED_STALE_MS, isAlive });

let waits = 0;

/**
 * Waits for the machine's heavy-job lock and takes it. `onWait(stage)` hears who it's waiting for, when
 * that changes and every few seconds. Answers the function that gives it back; leaving the process
 * gives it back too, and a killed process's lock is taken over once seen dead. `background` work also lets
 * every other job that waits go first.
 */
export async function takeHeavyLock(file, { task, project = null, onWait = () => {}, background = false, maxWaitMs = MAX_WAIT_MS, pollMs = POLL_MS, isAlive = alive } = {}) {
  const started = Date.now();
  const mark = path.join(path.dirname(file), `${WANTED_PREFIX}${process.pid}-${++waits}.json`);
  const unmark = () => fs.rmSync(mark, { force: true });
  let marked = false;
  let told = null;
  let toldAt = 0;
  try {
    for (;;) {
      const first = background ? wantedBy(file, { isAlive })[0] : null;
      if (!first) {
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          // `wx`: only one process can create it, on every platform.
          fs.writeFileSync(file, JSON.stringify({ pid: process.pid, task, project, since: Date.now() }), { flag: "wx" });
          break;
        } catch (e) {
          if (e?.code !== "EEXIST") throw e;
        }
      }
      const holder = first ?? holderOf(file);
      if (!first && isStale(file, { isAlive })) {
        // Removed only if it's still the one judged stale: another waiter may have taken it meanwhile.
        if (JSON.stringify(holderOf(file)) === JSON.stringify(holder)) fs.rmSync(file, { force: true });
        continue;
      }
      if (Date.now() - started > maxWaitMs) {
        throw new Error(`Waited ${Math.round(maxWaitMs / 60_000)} minutes for another video job (${holder?.task ?? "unknown"}, process ${holder?.pid ?? "?"}) that never finished. Stop it, or end that process, and try again.`);
      }
      if (!background) {
        if (marked) touch(mark);
        else {
          fs.writeFileSync(mark, JSON.stringify({ pid: process.pid, task, project }));
          process.on("exit", unmark);
          marked = true;
        }
      }
      const stage = waitingStage(holder);
      if (stage !== told || Date.now() - toldAt >= TELL_MS) {
        told = stage;
        toldAt = Date.now();
        onWait(stage);
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
  } finally {
    // After the lock is taken: in between, background work would see neither and take it back.
    if (marked) {
      process.off("exit", unmark);
      unmark();
    }
  }
  // If it's gone (taken over as stale after a stall), the job goes on and the next one won't wait for it.
  const beat = setInterval(() => touch(file), BEAT_MS);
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
 * `progress` events say so with a stage that starts with "waiting". Answers `{ release, waitedMs, between }`:
 * a job that draws behind the player awaits `between()` before each frame (lib/playerPriority.mjs). It doesn't
 * hold back while a render waits for this job to end, which is what the user asked for.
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
  const root = sharedRoot(runtimeDir);
  const hurry = () => wantedBy(lockFile(runtimeDir)).some((w) => w.task === "render");
  const between = playerPriority({ root, hurry, onWait: (stage) => emit({ type: "progress", stage }) });
  return { release: turn.release, waitedMs: Date.now() - started, between };
}

/** Background work was told to stop drawing and give its turn up; `inBackground` starts it again later. */
class TurnWanted extends Error {
  constructor() {
    super("Another video job goes first.");
  }
}

/**
 * Work nobody is waiting for (the scene previews), which can take minutes: it only draws while the user
 * doesn't play a video and no other heavy job wants the turn, however long that takes.
 *
 * `run(turn)` draws. It passes `turn.cancelSignal` to Remotion and awaits `turn.between()` after each frame and
 * between pieces of work. When it has to stop, the signal fires and `between` throws: `run` lets that error go,
 * after closing its browser, and is called again from the top when its turn comes back, so it skips what it
 * already finished. Answers what `run` answers.
 */
export async function inBackground({ runtimeDir, task, projectDir = null, perTab, emit, freeMem = os.freemem, isAlive, tuning = {} }, run) {
  const t = { watchMs: WATCH_MS, leaveMs: LEAVE_MS, memoryRetryMs: MEMORY_RETRY_MS, pollMs: POLL_MS, ...tuning };
  const root = sharedRoot(runtimeDir);
  const file = lockFile(runtimeDir);
  const project = projectDir ? path.basename(projectDir) : null;
  const onWait = (stage) => emit({ type: "progress", stage });
  const played = playerPriority({ root, patient: true, onWait, isAlive, tuning: t.player });
  for (;;) {
    // Not holding the turn while it waits for the player.
    await played();
    const { release } = await takeHeavyLock(file, { task, project, onWait, background: true, maxWaitMs: Infinity, pollMs: t.pollMs, isAlive });
    let left = false;
    const callbacks = [];
    const stop = () => {
      if (left) return;
      left = true;
      for (const cb of callbacks) cb();
    };
    // Between frames isn't enough: a page that loads, or a piece of work without a pause, can take many seconds.
    const watch = setInterval(() => wantedBy(file, { isAlive }).length && stop(), t.watchMs);
    const leave = (heldMs) => {
      if (heldMs > t.leaveMs) stop();
      if (left) throw new TurnWanted();
    };
    try {
      if (freeMem() >= perTab) {
        return await run({
          between: playerPriority({ root, patient: true, onWait, leave, isAlive, tuning: t.player }),
          cancelSignal: (cb) => {
            callbacks.push(cb);
            if (left) cb();
          },
        });
      }
    } catch (e) {
      // Whatever it failed with after being told to stop, it starts again: a real fault comes back by itself.
      if (!left) throw e;
      continue;
    } finally {
      clearInterval(watch);
      release();
    }
    onWait("waiting for free memory");
    await new Promise((r) => setTimeout(r, t.memoryRetryMs));
  }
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
