// The frames a review already drew, kept in the project's cache while its code, timeline and media stay
// the same: a check draws the whole composition once, and the sheets that follow only lay frames out.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Widths frames are kept at: a narrower tile uses the next one up. */
const WIDTHS = [270, 480, 1080];
const KEEP = 3;

export const frameWidth = (tile, full) => Math.min(full, WIDTHS.find((w) => w >= tile) ?? full);

/** Names, sizes and times of what is in `media/`: a file replaced under the same name changes the picture. */
function mediaState(projectDir) {
  const root = path.join(projectDir, "media");
  const out = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else {
        const s = fs.statSync(full, { throwIfNoEntry: false });
        if (s) out.push(`${path.relative(root, full)}|${s.size}|${Math.round(s.mtimeMs)}`);
      }
    }
  };
  walk(root);
  return out.sort().join("\n");
}

/** Where the frames of exactly this picture go. Older ones beyond a few are dropped. */
export function frameFolder({ cacheRoot, projectDir, bundleKey, timeline, compositionId, width, drawnWith }) {
  const root = path.join(cacheRoot, "frames");
  const key = crypto
    .createHash("sha256")
    .update([bundleKey, JSON.stringify(timeline ?? null), compositionId, width, drawnWith, mediaState(projectDir)].join("\0"))
    .digest("hex")
    .slice(0, 20);
  const dir = path.join(root, key);
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date();
  fs.utimesSync(dir, now, now);
  const others = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== key)
    .map((e) => ({ dir: path.join(root, e.name), t: fs.statSync(path.join(root, e.name), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .sort((a, b) => b.t - a.t);
  for (const o of others.slice(KEEP - 1)) fs.rmSync(o.dir, { recursive: true, force: true, maxRetries: 2 });
  return dir;
}

export const framePath = (dir, frame) => path.join(dir, `${frame}.jpeg`);

/** Written aside and renamed, so a stopped task never leaves half a picture behind. */
export function keepFrame(dir, frame, buffer) {
  const part = path.join(dir, `.${frame}-${process.pid}`);
  fs.writeFileSync(part, buffer);
  fs.renameSync(part, framePath(dir, frame));
}

export const missingFrames = (dir, frames) => frames.filter((f) => !fs.existsSync(framePath(dir, f)));

/**
 * Neighbours together: a run is drawn by tabs that stay open, a lone frame is a still. With `step`,
 * neighbours are `step` frames apart (a proxy's every-nth frame), and a run [a, b] holds a, a+step… b.
 */
export function runsOf(frames, least = 4, step = 1) {
  const runs = [];
  for (const f of [...frames].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && f === last[1] + step) last[1] = f;
    else runs.push([f, f]);
  }
  const long = ([a, b]) => (b - a) / step + 1 >= least;
  return {
    runs: runs.filter(long),
    alone: runs.filter((r) => !long(r)).flatMap(([a, b]) => Array.from({ length: (b - a) / step + 1 }, (_, i) => a + i * step)),
  };
}
