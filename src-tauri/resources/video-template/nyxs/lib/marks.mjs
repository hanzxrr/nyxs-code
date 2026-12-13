// Small files that tell every Nyxs process on this computer something that is true right now: the user is
// playing a video, a job wants its turn to draw. Each is one process's, and stops counting when that process
// is gone or stops refreshing it, so a crash leaves nothing behind that matters.
import fs from "node:fs";
import path from "node:path";

/**
 * Where they live, with the lock: beside every runtime version. A development build keeps its runtimes in a
 * folder of its own, but it's the same computer. Files and never folders: an update removes every folder there
 * that isn't a runtime in use.
 */
export function sharedRoot(runtimeDir) {
  const root = path.dirname(path.resolve(runtimeDir));
  return path.basename(root) === "video-runtime-dev" ? path.join(path.dirname(root), "video-runtime") : root;
}

/** Marks of killed processes, long past meaning anything, go with the next look. */
const LITTER_MS = 60 * 60_000;

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: it exists, it's only someone else's.
    return e?.code === "EPERM";
  }
}

/** What the marks `<prefix>*.json` in `root` say, of those refreshed within `staleMs` by a live process. */
export function marksIn(root, prefix, { staleMs, now = Date.now(), isAlive = alive }) {
  let names = [];
  try {
    names = fs.readdirSync(root).filter((n) => n.startsWith(prefix) && n.endsWith(".json"));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const file = path.join(root, name);
    try {
      const age = now - fs.statSync(file).mtimeMs;
      if (age > LITTER_MS) fs.rmSync(file, { force: true });
      if (age > staleMs) return [];
      const mark = JSON.parse(fs.readFileSync(file, "utf8"));
      return Number.isInteger(mark?.pid) && isAlive(mark.pid) ? [mark] : [];
    } catch {
      // Removed or being written this instant.
      return [];
    }
  });
}

/** Says it's still true. */
export function touch(file) {
  const now = new Date();
  try {
    fs.utimesSync(file, now, now);
  } catch {
    // Gone: whoever took it away knows better.
  }
}
