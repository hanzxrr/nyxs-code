// Fast looks at a project for review, without a full render: a contact sheet (N frames of a
// composition or a media asset as one labeled image), a proxy (a small, low-fps clip of a frame
// range) and a check (every frame drawn once, and the faults a program finds in them). All reuse the
// project's bundle, so a timeline edit costs no webpack run, and the frames drawn for a check or a
// sheet stay for the next ones.
//
//   node <runtime>/nyxs/review.mjs --project <dir> <options.json>
//
// Options are written by the app (src-tauri/src/video/tools.rs). Events as in render.mjs:
// {"type":"progress"|"done"|"error", ...}.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ensureBundle, loadPackage } from "./bundle.mjs";
import { renderConcurrency, tabMemory } from "./encoder.mjs";
import { withGraphics } from "./graphics.mjs";
import { assetCollector, assetsUsed } from "./lib/assetLibrary.mjs";
import { captionBox, captionPages, characterFindings, codesAt, editFindings, framesToSee, mergePlan, pictureFindings, sortFindings, withoutCuts } from "./lib/audit.mjs";
import { chromeExecutable, emit, ff, pool, readRequest, runTask, runtimeDir, timecode } from "./lib/common.mjs";
import { launchChrome, navigate, openPlainPage } from "./lib/cdp.mjs";
import { frameFolder, framePath, frameWidth, keepFrame, missingFrames, runsOf } from "./lib/frameCache.mjs";
import { repaintWhole } from "./lib/fullRepaint.mjs";
import { heavyTurn } from "./lib/heavyLock.mjs";

const MAX_SHEET_WIDTH = 1920;
const MAX_FRAMES = 100;

/** `count` frames spread evenly over [first, last], both ends included. */
export function evenFrames(first, last, count) {
  const n = Math.max(1, Math.min(count, last - first + 1));
  if (n === 1) return [first];
  return Array.from({ length: n }, (_, i) => first + Math.round((i * (last - first)) / (n - 1)));
}

/** The frames a request asks for, inside the source: explicit ones win over a count. */
export function pickFrames({ frames, frameRange, count }, durationInFrames) {
  const end = durationInFrames - 1;
  const clamp = (f) => Math.min(Math.max(0, Math.round(f)), end);
  if (frames?.length) return [...new Set(frames.map(clamp))].sort((a, b) => a - b).slice(0, MAX_FRAMES);
  const [a, b] = frameRange ? [clamp(frameRange[0]), clamp(frameRange[1])] : [0, end];
  return evenFrames(Math.min(a, b), Math.max(a, b), Math.min(count ?? 12, MAX_FRAMES));
}

/** A frame's start for ffmpeg's `-ss`, rounded down: rounded up, the last frame of a clip lands
 *  just past its own timestamp, and ffmpeg finds nothing to write. */
export function seekSeconds(frame, fps) {
  return (Math.floor((frame / fps) * 1000) / 1000).toFixed(3);
}

/** Columns that make the whole sheet about 16:9, whatever the shape of the tiles. */
export function sheetColumns(n, aspect, requested) {
  if (requested) return Math.max(1, Math.min(requested, n));
  return Math.max(1, Math.min(n, Math.round(Math.sqrt((n * (16 / 9)) / aspect))));
}

/** A readable timeline document for the page, or an error: never a stale bundled copy. */
function readTimeline(projectDir, light) {
  if (!light) return {};
  const file = path.join(projectDir, "timeline.json");
  try {
    return { timeline: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (e) {
    throw new Error(`Couldn't read ${file}: ${e.message}`);
  }
}

/** The names of the visible clips at `frame`, top track first, to label a tile. */
function clipsAt(timeline, compositionId, frame) {
  const comp = timeline?.compositions?.find((c) => c.id === compositionId);
  const names = new Set();
  for (const track of comp?.tracks ?? []) {
    if (track.hidden || track.kind === "audio") continue;
    for (const clip of track.clips ?? []) {
      if (frame >= clip.from && frame < clip.from + clip.durationInFrames) names.add(clip.name ?? clip.id);
    }
  }
  return [...names];
}

async function openComposition(renderer, bundler, projectDir, opts) {
  const light = opts.light ?? !fs.existsSync(path.join(projectDir, "package.json"));
  const inputProps = readTimeline(projectDir, light);
  emit({ type: "progress", stage: "bundling", progress: 0 });
  const entryPoint = light
    ? path.join(runtimeDir, "entry", "index.ts")
    : path.resolve(projectDir, opts.entryPoint ?? "src/index.ts");
  const { serveUrl, reused, key } = await ensureBundle({
    bundle: bundler.bundle,
    projectDir,
    light,
    entryPoint,
    cacheRoot: opts.cacheRoot,
    onProgress: (p) => emit({ type: "progress", stage: "bundling", progress: p / 100 }),
  });
  const composition = await renderer.selectComposition({ serveUrl, id: opts.compositionId, inputProps });
  // Drawing waits for every other heavy video job on the computer; the process gives the turn back as it ends.
  const turn = await heavyTurn({ runtimeDir, task: opts.task, projectDir, perTab: tabMemory(inputProps.timeline), emit });
  const { waitedMs } = turn;
  return { serveUrl, inputProps, composition, reused, key, turn, waitedMs, waited: waitedField(waitedMs), request: { renderer, runtimeDir, projectDir, light } };
}

/** How long a task waited for its turn, in its answer when it was long enough to notice. */
const waitedField = (ms) => (ms >= 1000 ? { waitedSecs: Math.round(ms / 1000) } : {});

/** How the kit's notes start in the page's logs (kit3d/audit.ts). */
const AUDIT_MARK = "[nyxs-audit]";
/** How a directed scene's own issues start there (kit3d/Directed.tsx). */
const PLAN_MARK = "[nyxs-plan]";

const planFile = (dir) => path.join(dir, "plan.json");

/** What the scenes drawn into a folder said about their plan; it stays with the frames, so a sheet made from kept frames still tells it. */
function planOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(planFile(dir), "utf8"));
  } catch {
    return [];
  }
}

const reportDrawing = (n, total) => emit({ type: "progress", stage: "rendering", progress: n / total, renderedFrames: n, totalFrames: total });

/**
 * Draws `frames` at `width` in the folder of this exact picture and answers where that is, leaving out
 * the ones already there. Neighbours are drawn by tabs that stay open, which takes a small part of what
 * a still takes; with `onNote` all are drawn and the kit tells what is in each. While the user plays a video,
 * it waits between frames (`turn.between`): Remotion doesn't give a tab its next frame until `onFrameBuffer` ends.
 */
async function drawFrames(renderer, opened, frames, { opts, projectDir, graphics, width, onNote, step = 1 }) {
  const { serveUrl, composition, inputProps, turn } = opened;
  const dir = frameFolder({ ...opts, projectDir, bundleKey: opened.key, timeline: inputProps.timeline, width, drawnWith: `${graphics.hardware}|${graphics.effort}` });
  const missing = onNote ? frames : missingFrames(dir, frames);
  if (!missing.length) return dir;
  const { runs, alone } = runsOf(missing, onNote ? 1 : 4, step);
  const { envVariables, ...options } = graphics.options;
  const shared = { serveUrl, composition, inputProps, imageFormat: "jpeg", jpegQuality: 82, scale: width / composition.width, ...options, envVariables: { ...envVariables, NYXS_PLAN: "1", ...(onNote ? { NYXS_AUDIT: "1" } : {}) } };
  let done = frames.length - missing.length;
  const said = [];
  const onBrowserLog = ({ text }) => {
    const plan = text.indexOf(PLAN_MARK);
    if (plan >= 0) {
      try {
        said.push(...JSON.parse(text.slice(plan + PLAN_MARK.length)));
      } catch {
        // A log cut short: the scene says it again on its next page.
      }
      return;
    }
    const at = text.indexOf(AUDIT_MARK);
    if (onNote && at >= 0) onNote(text.slice(at + AUDIT_MARK.length));
  };
  // The library's assets these frames load, kept with them: frames drawn before don't log again.
  const assets = assetCollector();
  const logged = (log) => {
    assets.onBrowserLog(log);
    onBrowserLog(log);
  };
  await turn.between();
  const browser = await renderer.openBrowser("chrome", { chromiumOptions: options.chromiumOptions });
  try {
    for (const frameRange of runs) {
      await renderer.renderFrames({
        ...shared, frameRange, everyNthFrame: step, outputDir: null, muted: true, puppeteerInstance: browser,
        concurrency: graphics.concurrency(renderConcurrency(os.cpus().length, { timeline: inputProps.timeline })),
        onStart: () => {},
        onFrameUpdate: () => {},
        onFrameBuffer: async (buffer, frame) => {
          keepFrame(dir, frame, buffer);
          reportDrawing(++done, frames.length);
          await turn.between();
        },
        onBrowserLog: logged,
      });
    }
    await pool(alone, graphics.concurrency(Math.max(2, Math.min(4, os.cpus().length >> 2))), async (frame) => {
      const part = path.join(dir, `.still-${frame}-${process.pid}.jpeg`);
      await renderer.renderStill({ ...shared, output: part, frame, overwrite: true, puppeteerInstance: browser, onBrowserLog: logged });
      fs.renameSync(part, framePath(dir, frame));
      reportDrawing(++done, frames.length);
      await turn.between();
    });
  } finally {
    await browser.close({ silent: true }).catch(() => {});
    if (said.length) fs.writeFileSync(planFile(dir), JSON.stringify(mergePlan(planOf(dir), said)));
    if (assets.ids.size) fs.writeFileSync(assetsFileIn(dir), JSON.stringify([...new Set([...assetsSeen(dir), ...assets.ids])]));
  }
  return dir;
}

/** The library's assets the frames in a cache folder loaded. */
const assetsFileIn = (dir) => path.join(dir, "assets.json");
function assetsSeen(dir) {
  try {
    return JSON.parse(fs.readFileSync(assetsFileIn(dir), "utf8"));
  } catch {
    return [];
  }
}

/** The project's shot list, when it keeps one: `shots.json`, { shots: [{ n, from, to, place? }] }. */
function listedShots(projectDir) {
  try {
    const { shots } = JSON.parse(fs.readFileSync(path.join(projectDir, "shots.json"), "utf8"));
    return shots.filter((x) => Number.isFinite(x.from) && x.to > x.from);
  } catch {
    return [];
  }
}

const shotsFrom = (starts, end) => [...new Set([0, ...starts])].filter((f) => f >= 0 && f < end).sort((a, b) => a - b).map((from, i, all) => ({ n: i + 1, from, to: all[i + 1] ?? end }));

const clipsOf = (comp) => (comp?.tracks ?? []).filter((t) => !t.hidden).flatMap((t) => (t.clips ?? []).map((clip) => ({ kind: t.kind, clip })));

/** The shots of a composition: its list, or its scenes and footage one after another. */
function shotsOf(projectDir, comp, end) {
  const listed = listedShots(projectDir).filter((x) => x.from < end);
  return listed.length ? listed : shotsFrom(clipsOf(comp).filter((x) => x.kind === "video").map((x) => x.clip.from), end);
}

/** What is said from `from` to `to`, from the captions. */
function wordsIn(comp, fps, from, to) {
  const at = (clip, w) => clip.from + Math.round((w.startMs / 1000) * fps);
  return clipsOf(comp)
    .filter((x) => x.clip.type === "captions")
    .flatMap(({ clip }) => clip.captions.filter((w) => at(clip, w) >= from && at(clip, w) < to).map((w) => w.text.trim()))
    .join(" ");
}

/** Small grey copies of drawn frames: enough to tell black, frozen and stray pictures. */
async function greyPictures(renderer, dir, frames, work) {
  const [w, h] = [36, 64];
  const list = path.join(work, "grey.txt");
  fs.writeFileSync(list, frames.map((f) => `file '${framePath(dir, f).replace(/\\/g, "/")}'\nduration 0.04`).join("\n"));
  const raw = path.join(work, "grey.raw");
  await ff(renderer, "ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-vf", `scale=${w}:${h}:flags=area,format=gray`, "-fps_mode", "passthrough", "-c:v", "rawvideo", "-f", "image2pipe", raw]);
  const bytes = fs.readFileSync(raw);
  return frames.slice(0, Math.floor(bytes.length / (w * h))).map((_, i) => bytes.subarray(i * w * h, (i + 1) * w * h));
}

/** The notes of a check, drawn now or kept from one of the same picture. */
async function drawAndNote(renderer, opened, frames, how) {
  const notes = [];
  const peek = await drawFrames(renderer, opened, [], how);
  const kept = path.join(peek, `notes-${frames[0]}-${frames.at(-1)}.json`);
  if (fs.existsSync(kept) && !missingFrames(peek, frames).length) return { dir: peek, notes: JSON.parse(fs.readFileSync(kept, "utf8")) };
  const dir = await drawFrames(renderer, opened, frames, { ...how, onNote: (text) => notes.push(JSON.parse(text)) });
  fs.writeFileSync(kept, JSON.stringify(notes));
  return { dir, notes };
}

/** Every frame drawn once, and the faults found in them, with a sheet of the frames to look at. */
async function check(renderer, bundler, projectDir, opts) {
  const started = Date.now();
  const opened = await openComposition(renderer, bundler, projectDir, opts);
  const { inputProps, composition } = opened;
  const end = composition.durationInFrames;
  const clamp = (f) => Math.min(Math.max(0, Math.round(f)), end - 1);
  const [a, b] = opts.frameRange ? opts.frameRange.map(clamp) : [0, end - 1];
  const first = Math.min(a, b);
  const last = Math.max(a, b);
  const frames = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const width = frameWidth(1, composition.width);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-check-"));
  try {
    const { result, drawnWith } = await drawn(opened.request, (graphics) => drawAndNote(renderer, opened, frames, { opts, projectDir, graphics, width }));
    const { dir, notes } = result;
    const comp = inputProps.timeline?.compositions?.find((c) => c.id === opts.compositionId);
    const listed = listedShots(projectDir).filter((x) => x.from < end);
    // Without a list, a world that starts again is a new shot.
    const shots = listed.length ? listed : shotsFrom(notes.map((n) => n.s), end);
    const captions = clipsOf(comp)
      .filter((x) => x.clip.type === "captions")
      .flatMap(({ clip }) => captionPages(clip, composition.fps).map((p) => ({ ...p, box: captionBox(clip, p, composition) })));
    const pictures = await greyPictures(renderer, dir, frames, work);
    const found = [
      ...characterFindings(notes, { captions, shots }),
      ...pictureFindings(pictures, { first, cuts: shots.map((x) => x.from) }),
      ...(comp ? editFindings({ comp, shots }) : []),
    ];
    const findings = sortFindings(withoutCuts(found).filter((x) => x.to >= first && x.from <= last)).map((x) => ({ ...x, shot: shots.find((k) => x.from >= k.from && x.from < k.to)?.n }));
    const see = framesToSee(findings).filter((f) => f >= first && f <= last);
    if (see.length) {
      const aspect = composition.width / composition.height;
      const columns = sheetColumns(see.length, aspect, 8);
      const tileWidth = Math.min(270, Math.floor(MAX_SHEET_WIDTH / columns));
      const tiles = see.map((frame, i) => {
        fs.copyFileSync(framePath(dir, frame), path.join(work, `t${i}.jpg`));
        return { frame, timecode: timecode(frame, composition.fps), url: `t${i}.jpg`, note: codesAt(findings, frame).join(", ") };
      });
      const staged = path.join(work, "sheet.jpg");
      await composeSheet(renderer, tiles, { columns, tileWidth, tileHeight: Math.round(tileWidth / aspect), output: staged });
      fs.mkdirSync(path.dirname(opts.output), { recursive: true });
      fs.copyFileSync(staged, opts.output);
    }
    emit({
      type: "done",
      ...(see.length ? { output: opts.output } : {}),
      findings,
      plan: planOf(dir),
      framesShown: see,
      frames: frames.length,
      frameRange: [first, last],
      shots: shots.length,
      characters: new Set(notes.map((n) => n.id)).size,
      assets: assetsUsed(assetsSeen(dir)),
      ...drawnWith,
      ...opened.waited,
      elapsedMs: Date.now() - started,
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Draws on the graphics card, or in software with a note of why in the answer. */
async function drawn(request, run) {
  let used;
  const notices = [];
  const result = await withGraphics(
    request,
    (graphics) => {
      used = graphics;
      return run(graphics);
    },
    (code) => notices.push(code),
  );
  return { result, drawnWith: { graphics: used.hardware ? "gpu" : "cpu", ...(notices.length ? { notices } : {}) } };
}

/** Draws the tiles into one image with Chrome: it has the fonts ffmpeg's stripped build lacks. */
async function composeSheet(renderer, tiles, { columns, tileWidth, tileHeight, output, labelLines = 1, crop = null }) {
  const rows = Math.ceil(tiles.length / columns);
  const gap = 4;
  const width = columns * tileWidth + (columns + 1) * gap;
  // The label sits under the frame, so it never hides what's at the frame's bottom edge.
  const line = tileWidth < 300 ? 18 : 22;
  const label = line * labelLines;
  const height = rows * (tileHeight + label) + (rows + 1) * gap;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const cells = tiles
    .map(
      (t) => `<figure><div class="pic"><img src="${t.url}"></div><figcaption><b>${esc(t.timecode)}</b> f${t.frame}${
        t.note ? ` · ${esc(t.note)}` : ""
      }</figcaption></figure>`,
    )
    .join("");
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#16161a}
    main{display:grid;grid-template-columns:repeat(${columns},${tileWidth}px);gap:${gap}px;padding:${gap}px}
    figure{margin:0;width:${tileWidth}px;overflow:hidden;background:#000}
    .pic{width:${tileWidth}px;height:${tileHeight}px;overflow:hidden}
    img{display:block;${
      crop
        ? // Only the box: the whole frame scaled up and moved so the box fills the tile.
          `width:${tileWidth / (crop[2] - crop[0])}px;height:${tileHeight / (crop[3] - crop[1])}px;margin:${(-crop[1] * tileHeight) / (crop[3] - crop[1])}px 0 0 ${(-crop[0] * tileWidth) / (crop[2] - crop[0])}px`
        : `width:${tileWidth}px;height:${tileHeight}px;object-fit:contain`
    }}
    figcaption{height:${label}px;box-sizing:border-box;padding:0 6px;color:#fff;
      font:${tileWidth < 300 ? 11 : 13}px/${line}px Consolas,Menlo,monospace;overflow:hidden;${labelLines > 1 ? "" : "white-space:nowrap;text-overflow:ellipsis"}}
    b{font-weight:600;color:#ffd24a}
  </style><main>${cells}</main>`;
  const pagePath = `${output}.html`;
  fs.writeFileSync(pagePath, html);
  const chrome = await launchChrome(await chromeExecutable(renderer));
  try {
    const page = await openPlainPage(chrome, { width, height });
    await navigate(chrome, page, `file:///${pagePath.replace(/\\/g, "/")}`);
    const { data } = await page.send("Page.captureScreenshot", { format: "jpeg", quality: 84 });
    fs.writeFileSync(output, Buffer.from(data, "base64"));
  } finally {
    await chrome.close();
    fs.rmSync(pagePath, { force: true });
  }
  return { width, height };
}

/** A box of the picture to look at closely, [left, top, right, bottom] as shares; null for the whole picture. */
export function cropBox(crop) {
  if (!Array.isArray(crop) || crop.length !== 4 || !crop.every(Number.isFinite)) return null;
  const [x0, y0, x1, y1] = crop.map((v) => Math.min(1, Math.max(0, v)));
  return x1 - x0 >= 0.02 && y1 - y0 >= 0.02 ? [x0, y0, x1, y1] : null;
}

async function contactSheet(renderer, bundler, projectDir, opts) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-sheet-"));
  const started = Date.now();
  try {
    let tiles;
    let aspect;
    let reused = null;
    let drawnWith = {};
    let plan = [];
    let crop = null;
    let waited = {};
    const layout = (n) => {
      const columns = sheetColumns(n, aspect, opts.columns);
      const fit = Math.floor(MAX_SHEET_WIDTH / columns);
      const tileWidth = Math.max(120, Math.min(opts.thumbWidth ?? 480, fit));
      return { columns, tileWidth, tileHeight: Math.round(tileWidth / aspect) };
    };
    let geometry;
    if (opts.asset) {
      const { file, fps, durationSecs, width, height } = opts.asset;
      aspect = width && height ? width / height : 16 / 9;
      const frames = pickFrames(opts, Math.max(1, Math.round(durationSecs * fps)));
      geometry = layout(frames.length);
      const done = { n: 0 };
      tiles = await pool(frames, Math.max(2, Math.min(6, os.cpus().length >> 1)), async (frame, i) => {
        const out = path.join(work, `t${i}.jpg`);
        // `-ss` before `-i` seeks fast and, re-encoding, still lands on the exact frame.
        await ff(renderer, "ffmpeg", [
          "-v", "error", "-ss", seekSeconds(frame, fps), "-i", file, "-frames:v", "1",
          "-vf", `scale=${geometry.tileWidth}:-2`, "-q:v", "3", "-y", out,
        ]);
        emit({ type: "progress", stage: "rendering", progress: ++done.n / frames.length, renderedFrames: done.n, totalFrames: frames.length });
        return { frame, timecode: timecode(frame, fps), timeSecs: frame / fps, url: `t${i}.jpg`, file: out };
      });
    } else {
      const opened = await openComposition(renderer, bundler, projectDir, opts);
      const { inputProps, composition } = opened;
      const { fps } = composition;
      reused = opened.reused;
      waited = opened.waited;
      crop = cropBox(opts.crop);
      aspect = crop ? ((crop[2] - crop[0]) * composition.width) / ((crop[3] - crop[1]) * composition.height) : composition.width / composition.height;
      const comp = inputProps.timeline?.compositions?.find((c) => c.id === opts.compositionId);
      const shots = opts.perShot ? shotsOf(projectDir, comp, composition.durationInFrames) : null;
      // Past the middle of a shot, what it shows has already happened.
      const asked = shots ? { frames: shots.map((x) => Math.round(x.from + (x.to - 1 - x.from) * 0.6)) } : opts;
      const frames = pickFrames(asked, composition.durationInFrames);
      geometry = layout(frames.length);
      // A box is drawn from frames wide enough to show it at the tile's size.
      const width = frameWidth(crop ? geometry.tileWidth / (crop[2] - crop[0]) : geometry.tileWidth, composition.width);
      const { result: dir, drawnWith: how } = await drawn(opened.request, (graphics) => drawFrames(renderer, opened, frames, { opts, projectDir, graphics, width }));
      drawnWith = how;
      plan = planOf(dir);
      tiles = frames.map((frame, i) => {
        const file = path.join(work, `t${i}.jpg`);
        fs.copyFileSync(framePath(dir, frame), file);
        const shot = shots?.find((x) => frame >= x.from && frame < x.to);
        const clips = clipsAt(inputProps.timeline, opts.compositionId, frame).join(", ");
        const note = shot ? `${shot.n} · ${wordsIn(comp, fps, shot.from, shot.to)}` : clips;
        return { frame, shot: shot?.n, timecode: timecode(frame, fps), timeSecs: frame / fps, url: `t${i}.jpg`, file, note, clips };
      });
    }
    fs.mkdirSync(path.dirname(opts.output), { recursive: true });
    // The sheet's page sits next to its tiles, so relative URLs reach them.
    const staged = path.join(work, "sheet.jpg");
    const { width, height } = await composeSheet(renderer, tiles, { ...geometry, output: staged, labelLines: opts.perShot && !opts.asset ? 4 : 1, crop });
    fs.copyFileSync(staged, opts.output);
    emit({
      type: "done",
      output: opts.output,
      width,
      height,
      columns: geometry.columns,
      bundleReused: reused,
      ...(crop ? { crop } : {}),
      ...drawnWith,
      ...waited,
      ...(plan.length ? { plan } : {}),
      elapsedMs: Date.now() - started,
      frames: tiles.map(({ frame, shot, timecode: tc, timeSecs, clips }) => ({
        frame,
        timecode: tc,
        timeSecs: Math.round(timeSecs * 1000) / 1000,
        ...(shot === undefined ? {} : { shot }),
        ...(clips ? { clips } : {}),
      })),
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function proxy(renderer, bundler, projectDir, opts) {
  const started = Date.now();
  const opened = await openComposition(renderer, bundler, projectDir, opts);
  const { serveUrl, inputProps, composition, reused, request } = opened;
  const bundledAt = Date.now() - opened.waitedMs;
  const end = composition.durationInFrames - 1;
  const range = opts.frameRange
    ? [Math.min(Math.max(0, opts.frameRange[0]), end), Math.min(Math.max(0, opts.frameRange[1]), end)]
    : [0, end];
  if (range[1] < range[0]) throw new Error(`Empty frame range: ${range[0]}..${range[1]}.`);
  const nth = Math.max(1, Math.round(composition.fps / (opts.fps ?? 12)));
  const fps = composition.fps / nth;
  const scale = Math.min(1, (opts.height ?? 360) / composition.height);
  const wanted = Array.from({ length: Math.floor((range[1] - range[0]) / nth) + 1 }, (_, i) => range[0] + i * nth);
  const roundEven = (n) => Math.max(2, Math.trunc(n / 2) * 2);
  const [outWidth, outHeight] = [roundEven(Math.round(composition.width * scale)), roundEven(Math.round(composition.height * scale))];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-proxy-"));
  try {
    let used;
    // Drawn into the frame cache a check or a contact sheet of the same picture fills: frames they already
    // drew aren't drawn again, and the next proxy of this edit reuses these.
    const { result: dir, drawnWith } = await drawn(request, (graphics) => {
      used = graphics;
      return drawFrames(renderer, opened, wanted, { opts, projectDir, graphics, width: frameWidth(composition.width * scale, composition.width), step: nth });
    });
    const stills = wanted.filter((f) => fs.existsSync(framePath(dir, f)));
    if (!stills.length) throw new Error("The proxy rendered no frames.");
    const list = path.join(work, "list.txt");
    const entry = (f) => `file '${framePath(dir, f).replace(/\\/g, "/")}'\nduration ${(1 / fps).toFixed(6)}`;
    fs.writeFileSync(list, stills.map(entry).join("\n"));
    const total = wanted.length;
    emit({ type: "progress", stage: "encoding", progress: 1, renderedFrames: total, totalFrames: total });
    let audio = null;
    if (opts.audio) {
      audio = path.join(work, "audio.m4a");
      await renderer.renderMedia({ serveUrl, composition, inputProps, codec: "aac", outputLocation: audio, frameRange: range, overwrite: true, ...used.options });
    }
    fs.mkdirSync(path.dirname(opts.output), { recursive: true });
    await ff(renderer, "ffmpeg", [
      "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list,
      ...(audio ? ["-i", audio, "-c:a", "copy", "-shortest"] : []),
      // Kept frames are a little wider than the proxy (the cache's widths): brought down to its size.
      "-vf", `scale=${outWidth}:${outHeight}:flags=area,format=yuv420p`,
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-r", String(fps), "-movflags", "+faststart", opts.output,
    ]);
    emit({
      type: "done",
      output: opts.output,
      width: outWidth,
      height: outHeight,
      fps: Math.round(fps * 1000) / 1000,
      frames: stills.length,
      frameRange: range,
      bundleReused: reused,
      ...drawnWith,
      ...opened.waited,
      bundleMs: bundledAt - started,
      elapsedMs: Date.now() - started,
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runTask(async () => {
    repaintWhole();
    const { projectDir, opts } = readRequest();
    if (!opts.cacheRoot || !opts.output) throw new Error("Missing cacheRoot or output.");
    const light = opts.light ?? !fs.existsSync(path.join(projectDir, "package.json"));
    const [renderer, bundler] = await Promise.all([
      loadPackage("@remotion/renderer", projectDir, light),
      loadPackage("@remotion/bundler", projectDir, light),
    ]);
    if (opts.task === "contactSheet") await contactSheet(renderer, bundler, projectDir, opts);
    else if (opts.task === "check") await check(renderer, bundler, projectDir, opts);
    else if (opts.task === "proxy") await proxy(renderer, bundler, projectDir, opts);
    else throw new Error(`Unknown review task: ${opts.task}`);
  });
}
