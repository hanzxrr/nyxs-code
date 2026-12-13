// The stretches of a scene clip's preview (scenePreview.mjs): where it is cut, what is drawn first, and which
// ones of earlier versions still show exactly what the scene draws now.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/** No stretch lasts longer: the first one has to come soon, and a change redraws whole stretches. */
const LONGEST_SECS = 4;
/** A shorter shot joins its neighbour: opening the tabs costs more than its frames. */
const SHORTEST_SECS = 1.2;

/** Every `step`-th frame is kept, so that a preview has 30 a second at most. */
export const frameStep = (fps) => Math.max(1, Math.ceil(fps / 30));

/** The shots in the project's `shots.json`, counted from the clip's start. */
export function readShots(projectDir, clipFrom) {
  try {
    const { shots } = JSON.parse(fs.readFileSync(path.join(projectDir, "shots.json"), "utf8"));
    return shots.map((s) => s.from - clipFrom).filter(Number.isInteger);
  } catch {
    return [];
  }
}

/**
 * Cuts `[from, to)`: at the shots, or by time inside a long one. Cuts fall on frames that are kept (`step`).
 * Answers `[{ from, durationInFrames }]`.
 */
export function cutStretch([from, to], { shots = [], fps, step = 1 }) {
  const aligned = (f) => from + Math.round((f - from) / step) * step;
  const longest = Math.max(step, Math.round((LONGEST_SECS * fps) / step) * step);
  const shortest = SHORTEST_SECS * fps;
  const edges = [from];
  for (const s of [...new Set(shots.map(aligned))].sort((a, b) => a - b)) if (s - edges.at(-1) >= shortest && to - s >= shortest) edges.push(s);
  edges.push(to);
  const out = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a, b] = [edges[i], edges[i + 1]];
    const parts = Math.ceil((b - a) / longest);
    let at = a;
    for (let k = 1; k <= parts; k++) {
      const next = k === parts ? b : aligned(a + ((b - a) * k) / parts);
      out.push({ from: at, durationInFrames: next - at });
      at = next;
    }
  }
  return out;
}

/** The whole clip: the stretches already there, in order, and the rest cut into new ones (without `file`). */
export function layOut(total, ready, how) {
  const kept = [];
  let end = 0;
  for (const s of [...ready].sort((a, b) => a.from - b.from)) {
    if (s.from < end || s.durationInFrames <= 0 || s.from + s.durationInFrames > total) continue;
    // A later stretch has to start on a frame this clip keeps.
    if (s.from % how.step) continue;
    kept.push(s);
    end = s.from + s.durationInFrames;
  }
  const out = [];
  let at = 0;
  for (const s of [...kept, { from: total, durationInFrames: 0 }]) {
    if (s.from > at) out.push(...cutStretch([at, s.from], how));
    if (s.durationInFrames) out.push(s);
    at = s.from + s.durationInFrames;
  }
  return out;
}

/** What to draw next: the stretch the user is about to watch, the ones after it, and then those before. */
export function nextStretch(pending, near) {
  const list = [...pending].sort((a, b) => a.from - b.from);
  return list.find((s) => s.from + s.durationInFrames > near) ?? list[0] ?? null;
}

const SAFE_FILE = /^[\w-]+\.mp4$/;
export const manifestFile = (dir) => path.join(dir, "manifest.json");

export function readManifest(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(manifestFile(dir), "utf8"));
    return Array.isArray(m.segments) ? { ...m, segments: m.segments.filter((s) => SAFE_FILE.test(s.file) && fs.existsSync(path.join(dir, s.file))) } : null;
  } catch {
    return null;
  }
}

/** Written aside and renamed: whoever reads it never sees half of it. */
export function writeManifest(dir, manifest) {
  const part = `${manifestFile(dir)}.${process.pid}.part`;
  fs.writeFileSync(part, JSON.stringify(manifest));
  fs.renameSync(part, manifestFile(dir));
}

/** Size and time of a file, or null when it isn't there. */
export function fileState(file) {
  const s = fs.statSync(file, { throwIfNoEntry: false });
  return s?.isFile() ? `${s.size}|${Math.floor(s.mtimeMs)}` : null;
}

/**
 * The stretches of the clip's earlier versions that are still right, newest version first, put in `dir`.
 * One is right when it was drawn in the same conditions (`context`: size, frame rate, props, length, runtime),
 * the code it ran hasn't changed (`codeOf(idle)`) and the files it read are the same.
 */
export function reuseStretches({ root, dir, context, codeOf, rootOf }) {
  const own = readManifest(dir);
  const ready = own?.context === context ? [...own.segments] : [];
  const free = (s) => !ready.some((r) => s.from < r.from + r.durationInFrames && r.from < s.from + s.durationInFrames);
  let versions = [];
  try {
    versions = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && path.join(root, e.name) !== dir)
      .map((e) => path.join(root, e.name))
      .map((d) => ({ d, t: fs.statSync(manifestFile(d), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
      .sort((a, b) => b.t - a.t);
  } catch {
    // None yet.
  }
  for (const { d } of versions) {
    const m = readManifest(d);
    if (m?.context !== context) continue;
    for (const s of m.segments) {
      if (!free(s) || codeOf(s.idle) !== s.code) continue;
      if (!s.reads.every(([where, rel, state]) => fileState(path.join(rootOf(where), rel)) === state)) continue;
      const to = path.join(dir, s.file);
      try {
        fs.rmSync(to, { force: true });
        fs.linkSync(path.join(d, s.file), to);
      } catch {
        try {
          fs.copyFileSync(path.join(d, s.file), to);
        } catch {
          // Being cleaned up right now: drawn again.
          continue;
        }
      }
      ready.push(s);
    }
  }
  return ready;
}

/** Whether a PNG as Chrome captures them (8 bits, RGB or RGBA) lets nothing through. */
export function isOpaque(png) {
  const type = png[25];
  if (type === 2) return true;
  if (png[24] !== 8 || type !== 6 || png[28] !== 0) return false;
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const data = [];
  for (let at = 8; at < png.length; ) {
    const size = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") data.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  // Only the alpha of each pixel is undone: a filter never mixes it with the colours.
  let above = new Uint8Array(width);
  let row = new Uint8Array(width);
  for (let y = 0, at = 0; y < height; y++) {
    const filter = raw[at++];
    for (let x = 0, i = at + 3; x < width; x++, i += 4) {
      const left = x ? row[x - 1] : 0;
      const up = above[x];
      const corner = x ? above[x - 1] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      row[x] = raw[i] + guess;
      if (row[x] !== 255) return false;
    }
    at += width * 4;
    [above, row] = [row, above];
  }
  return true;
}
