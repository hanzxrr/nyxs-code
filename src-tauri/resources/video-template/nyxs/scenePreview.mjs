// The smooth preview of a scene clip, for the in-app player: what the scene draws, as short MP4s the player
// plays instead of drawing it live. A render never uses them.
//
//   node <runtime>/nyxs/scenePreview.mjs --project <dir> <options.json>
//
// Started by the app (src-tauri/src/video/scene_preview.rs), one at a time. It draws the clip alone (no other
// tracks, transform, effects or transition: the player puts those on top) stretch by stretch, from the one the
// user is about to watch on, and each finished stretch goes to `outDir` with its record in manifest.json.
// `{"near": <frame>}` lines on stdin move what comes next; stdin closing ends it.
//
// Events, one JSON line each: "ready" (manifest.json has something new), "progress", "done",
// "unsupported" (with `reason`), "stale" (the project changed meanwhile) and "error".
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import readline from "node:readline";
import { ensureBundle, loadPackage } from "./bundle.mjs";
import { forgetEncoder, pickEncoder, renderConcurrency, tabMemory, wholeScale } from "./encoder.mjs";
import { withGraphics } from "./graphics.mjs";
import { libraryItems } from "./lib/assetLibrary.mjs";
import { emit, ff, readRequest, runTask, runtimeDir } from "./lib/common.mjs";
import { repaintWhole } from "./lib/fullRepaint.mjs";
import { inBackground } from "./lib/heavyLock.mjs";
import { idleFunctions, readSceneCode, sha, stretchCode } from "./lib/sceneCode.mjs";
import { fileState, frameStep, isOpaque, layOut, nextStretch, readShots, reuseStretches, writeManifest } from "./lib/sceneStretches.mjs";

/** Goes up when how a preview is made changes, so older ones aren't used. */
const VERSION = 1;
const LONG_SIDE = 960;
const CRF = 20;
/** How the page says a scene failed or loaded (engine/sceneBoundary.tsx, engine/sceneClip.tsx). */
const SCENE_MARK = "[nyxs-scene] ";

class Stop extends Error {
  constructor(event) {
    super(event.type);
    this.event = event;
  }
}

/** The clip by itself, as a timeline the engine draws. Fonts come along: the scene may write with one. */
function soloTimeline({ clip, composition, total, fontAssets, fontClips }, background) {
  const solo = { id: clip.id, type: "scene", file: clip.file, exportName: clip.exportName, from: 0, durationInFrames: total, ...(clip.props ? { props: clip.props } : {}) };
  // After the end they're never drawn, but their fonts are loaded.
  const texts = fontClips.map((style, i) => ({ id: `font-${i}`, type: "text", text: "A", from: total + 1, durationInFrames: 1, style }));
  return {
    version: 1,
    assets: fontAssets,
    compositions: [
      {
        ...composition, name: composition.id, durationInFrames: total, background, markers: [],
        tracks: [
          { id: "scene", kind: "video", name: "Scene", clips: [solo] },
          ...texts.map((t, i) => ({ id: `fonts-${i}`, kind: "text", name: "Fonts", clips: [t] })),
        ],
      },
    ],
  };
}

/** TypeScript to JavaScript and to its tree, with what the bundler already brings. */
async function codeTools() {
  const esbuild = await import("esbuild");
  const require = createRequire(import.meta.url);
  const acorn = createRequire(require.resolve("webpack"))("acorn");
  const loaders = { ".mjs": "js" };
  return {
    transform: (code, file) => esbuild.transformSync(code, { loader: loaders[path.extname(file)] ?? path.extname(file).slice(1), jsx: "automatic", target: "esnext", legalComments: "none" }).code,
    parse: (code) => acorn.parse(code, { ecmaVersion: "latest", sourceType: "module" }),
  };
}

const scripts = new Map();
/**
 * A script's functions without webpack's own ones that only hand an export over (`Seq2: () => (Seq2)`). They have
 * the name of the function they give and run as the file loads, so each would pass for one that ran.
 */
export function withoutGetters({ url, functions }, serveUrl) {
  let file;
  try {
    file = path.join(serveUrl, path.basename(new URL(url).pathname));
    if (!scripts.has(file)) scripts.set(file, fs.readFileSync(file, "utf8"));
  } catch {
    return functions;
  }
  const code = scripts.get(file);
  return functions.filter(({ ranges: [r] }) => r.endOffset - r.startOffset > 400 || !/^\(\) => \(?\s*(\/\*[^*]*\*\/\s*)?[\w$.]+\s*\)?$/.test(code.slice(r.startOffset, r.endOffset)));
}

/**
 * Follows every page a browser opens: what it asks the server for, and at the end which functions ran. Pages are
 * new for each stretch, so a page's list is exactly what its stretch needed, module loading included.
 */
function watchPages(browser, { rootOf, serveUrl }) {
  const open = browser.newPage.bind(browser);
  let pages = [];
  browser.newPage = async (...args) => {
    const page = await open(...args);
    const client = page._client();
    const seen = { functions: null, reads: new Map(), closed: null };
    pages.push(seen);
    client.on("Network.requestWillBeSent", ({ request }) => {
      const file = projectFile(request.url);
      if (file && !seen.reads.has(file.join("/"))) seen.reads.set(file.join("/"), file);
    });
    await client.send("Network.enable");
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__nyxsBoot = { post: (m) => console.log(${JSON.stringify(SCENE_MARK)} + JSON.stringify(m)) };` });
    await client.send("Profiler.enable");
    await client.send("Profiler.startPreciseCoverage", { callCount: false, detailed: false });
    const close = page.close.bind(page);
    page.close = (...a) =>
      (seen.closed ??= (async () => {
        try {
          const { value } = await client.send("Profiler.takePreciseCoverage");
          seen.functions = value.result.flatMap((s) => withoutGetters(s, serveUrl));
        } catch {
          // The tab died: nobody knows what ran in it, so everything counts.
        }
        await close(...a);
      })());
    return page;
  };
  return {
    /** Waits for the stretch's pages to close, and answers what they ran and read since the last time. */
    async take() {
      const mine = pages;
      pages = [];
      for (let i = 0; i < 600 && mine.some((p) => !p.closed); i++) await new Promise((r) => setTimeout(r, 50));
      await Promise.all(mine.map((p) => p.closed?.catch(() => {})));
      const reads = new Map(mine.flatMap((p) => [...p.reads]));
      return {
        pages: mine.length && mine.every((p) => p.functions) ? mine.map((p) => p.functions) : [],
        reads: [...reads.values()].map(([where, rel]) => [where, rel, fileState(path.join(rootOf(where), rel))]).sort((a, b) => (a.join() < b.join() ? -1 : 1)),
      };
    },
    forget() {
      pages = [];
    },
  };
}

/** The file of the project or of the library a request is for: `["media", "logo.png"]`. */
export function projectFile(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  // A video frame, taken from its file by Remotion's own server.
  if (u.pathname === "/proxy" && u.searchParams.get("src")) return projectFile(u.searchParams.get("src"));
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return null;
  const m = /\/(media|library)\/(.+)$/.exec(u.pathname);
  if (!m) return null;
  let rel;
  try {
    rel = path.posix.normalize(decodeURIComponent(m[2]));
  } catch {
    return null;
  }
  return rel.startsWith("..") || path.posix.isAbsolute(rel) ? null : [m[1], rel];
}

/** The filter says what its pictures are, or the file comes out without some of its colour tags. */
const TO_BT709 = "zscale=matrixin=gbr:primariesin=709:transferin=709:rangein=full:matrix=709:primaries=709:transfer=709:range=limited,format=yuv420p";
const VIDEO_TAGS = ["-colorspace:v", "bt709", "-color_primaries:v", "bt709", "-color_trc:v", "bt709", "-color_range:v", "tv"];

/** PNGs in order into an MP4 with a key frame a second and no B-frames, so any frame is quick to reach. */
async function encode(renderer, pictures, { fps, output, encoder }) {
  const once = (video) =>
    renderer.RenderInternals.callFf({
      bin: "ffmpeg",
      args: [
        "-hide_banner", "-v", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-framerate", String(fps), "-i", "-", "-an",
        "-vf", TO_BT709,
        ...video, "-bf", "0", "-g", String(Math.max(1, Math.round(fps))), "-pix_fmt", "yuv420p", ...VIDEO_TAGS, "-movflags", "+faststart", "-f", "mp4", output,
      ],
      indent: false, logLevel: "error", binariesDirectory: null, cancelSignal: undefined,
      options: { input: Buffer.concat(pictures), maxBuffer: 16 * 1024 * 1024 },
    });
  if (encoder.plan) {
    try {
      const { encoder: name, args, videoBitrate } = encoder.plan;
      return await once(["-c:v", name, ...args, ...(args.includes("-b_ref_mode") ? ["-b_ref_mode", "disabled"] : []), ...(videoBitrate ? ["-b:v", videoBitrate] : [])]);
    } catch {
      // Every NVENC session busy, a driver update: the CPU does the same.
      forgetEncoder(renderer, runtimeDir, encoder.plan.encoder);
      encoder.plan = null;
    }
  }
  return once(["-c:v", "libx264", "-preset", "veryfast", "-crf", String(CRF)]);
}

/** Frames of a file, read from its index. */
async function framesIn(renderer, file) {
  const { stdout } = await ff(renderer, "ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=nb_frames", "-of", "csv=p=0", file]);
  return Number(String(stdout).trim().replace(/,$/, ""));
}

async function main() {
  repaintWhole();
  try {
    os.setPriority(0, os.constants.priority.PRIORITY_LOW);
  } catch {
    // It works at normal priority too.
  }
  const { projectDir, opts } = readRequest();
  let near = opts.nearFrame ?? 0;
  if (opts.watchStdin) {
    const lines = readline.createInterface({ input: process.stdin });
    lines.on("line", (l) => {
      try {
        const said = JSON.parse(l);
        if (Number.isFinite(said.near)) near = said.near;
      } catch {
        // Not for us.
      }
    });
    lines.on("close", () => process.exit(0));
  }
  const started = Date.now();
  const { composition, clip, total, outDir } = opts;
  const { fps } = composition;
  const step = frameStep(fps);
  const rootOf = (where) => (where === "library" ? libraryItems() : path.join(projectDir, "media"));

  /** The files the key was made from are still the same ones. */
  const unchanged = () =>
    opts.sources.every(([rel, hash]) => {
      try {
        return crypto.createHash("sha256").update(fs.readFileSync(path.join(projectDir, rel))).digest("hex") === hash;
      } catch {
        return false;
      }
    });
  const mustBeSame = () => {
    if (!unchanged()) throw new Stop({ type: "stale" });
  };
  const before = new Map();
  for (const where of ["media", "library"]) {
    const walk = (dir, rel) => {
      for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
        if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}${e.name}/`);
        else before.set(`${where}/${rel}${e.name}`, fileState(path.join(dir, e.name)));
      }
    };
    walk(rootOf(where), "");
  }

  mustBeSame();
  const scale = wholeScale(composition, Math.min(1, LONG_SIDE / Math.max(composition.width, composition.height)));
  const context = sha(String(VERSION), path.basename(runtimeDir), JSON.stringify([clip.file, clip.exportName, clip.props ?? null, total, composition, opts.fontAssets, opts.fontClips, scale]));
  const tools = await codeTools();
  let graph = null;
  try {
    graph = opts.entry ? readSceneCode({ projectDir, entry: path.join(projectDir, opts.entry), ...tools }) : null;
  } catch {
    // Code the bundler will complain about better; without its graph any change redraws it all.
  }
  const everything = sha("sources", ...opts.sources.flat());
  const codes = new Map();
  const codeOf = (idle) => {
    if (!graph) return everything;
    const k = idle.join();
    if (!codes.has(k)) codes.set(k, stretchCode(graph, clip.exportName, new Set(idle)).hash);
    return codes.get(k);
  };

  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) if (f.endsWith(".part") || f.endsWith(".part.mp4")) fs.rmSync(path.join(outDir, f), { force: true });
  const ready = reuseStretches({ root: path.dirname(outDir), dir: outDir, context, codeOf, rootOf });
  const reused = ready.length;
  const save = () => {
    ready.sort((a, b) => a.from - b.from);
    writeManifest(outDir, { version: VERSION, context, total, transparent: ready.some((s) => s.transparent), segments: ready });
    emit({ type: "ready", frames: ready.reduce((n, s) => n + s.durationInFrames, 0), total });
  };
  save();
  const shots = readShots(projectDir, opts.clipFrom ?? 0);
  const pending = () => layOut(total, ready, { shots, fps, step }).filter((s) => !s.file);
  const finish = (extra = {}) => emit({ type: "done", reused, drawn: ready.length - reused, elapsedMs: Date.now() - started, ...extra });
  if (!pending().length) return finish();

  const [renderer, bundler] = await Promise.all([loadPackage("@remotion/renderer", projectDir, true), loadPackage("@remotion/bundler", projectDir, true)]);
  const { serveUrl } = await ensureBundle({ bundle: bundler.bundle, projectDir, light: true, entryPoint: path.join(runtimeDir, "entry", "index.ts"), cacheRoot: opts.cacheRoot, onProgress: () => {} });
  // Built from files that changed since the key was made: it would draw something else.
  mustBeSame();
  const pixelsPerSecond = composition.width * composition.height * scale * scale * (fps / step);
  const encoder = { plan: await pickEncoder({ renderer, runtimeDir, codec: "h264", crf: CRF, pixelsPerSecond }) };
  const timelineOf = (background) => ({ timeline: soloTimeline(opts, background) });
  const solo = timelineOf(composition.background);

  await inBackground({ runtimeDir, task: "scene previews", projectDir, perTab: tabMemory(solo.timeline), emit }, (turn) =>
    withGraphics({ renderer, runtimeDir, projectDir, light: true }, async (graphics) => {
      const { envVariables, ...options } = graphics.options;
      const browser = await renderer.openBrowser("chrome", { chromiumOptions: options.chromiumOptions });
      try {
        const watched = watchPages(browser, { rootOf, serveUrl });
        const selected = await renderer.selectComposition({ serveUrl, id: composition.id, inputProps: solo, puppeteerInstance: browser, ...options });
        watched.forget();
        for (let s; (s = nextStretch(pending(), near)); ) {
          await turn.between();
          const at = Date.now();
          const drawn = await drawStretch(s);
          mustBeSame();
          if (drawn.reads.some(([where, rel, state]) => (before.get(`${where}/${rel}`) ?? null) !== state)) throw new Stop({ type: "stale" });
          ready.push(drawn);
          save();
          emit({ type: "stretch", from: s.from, durationInFrames: s.durationInFrames, ms: Date.now() - at });
        }

        async function drawStretch(s) {
          const frames = Math.ceil(s.durationInFrames / step);
          // Drawn over nothing, to see what the scene lets through; once it's known to, over the real background.
          let over = ready.some((r) => r.transparent);
          let transparent = over;
          for (;;) {
            const inputProps = timelineOf(over ? composition.background : "transparent");
            const pictures = new Array(frames);
            let failed = null;
            const { assetsInfo } = await renderer.renderFrames({
              serveUrl, composition: { ...selected, props: { ...selected.props, ...inputProps } }, inputProps, imageFormat: "png", scale, ...options, envVariables: { ...envVariables },
              frameRange: [s.from, s.from + s.durationInFrames - 1], everyNthFrame: step, outputDir: null, puppeteerInstance: browser, logLevel: "error",
              concurrency: graphics.concurrency(renderConcurrency(os.cpus().length, { timeline: solo.timeline })),
              cancelSignal: turn.cancelSignal,
              onStart: () => {},
              onFrameUpdate: () => {},
              onBrowserLog: ({ text }) => {
                if (text.startsWith(SCENE_MARK) && text.includes('"sceneError"')) failed ??= JSON.parse(text.slice(SCENE_MARK.length)).message ?? "The scene failed.";
              },
              onFrameBuffer: async (buffer, frame) => {
                pictures[(frame - s.from) / step] = buffer;
                if (!transparent && !isOpaque(buffer)) transparent = true;
                await turn.between();
              },
            });
            const { pages, reads } = await watched.take();
            if (failed) throw new Error(failed);
            if (assetsInfo.assets.some((a) => a.inlineAudioAssets?.length || a.audioAndVideoAssets.some((x) => x.volume !== 0))) throw new Stop({ type: "unsupported", reason: "sound" });
            if (transparent && !over) {
              over = true;
              continue;
            }
            const idle = graph ? [...idleFunctions(graph, pages)].sort() : [];
            const file = `${s.from}-${s.durationInFrames}.mp4`;
            const part = path.join(outDir, `${file}.${process.pid}.part.mp4`);
            try {
              await encode(renderer, pictures, { fps: fps / step, output: part, encoder });
              const made = await framesIn(renderer, part);
              if (made !== frames) throw new Error(`The preview came out with ${made} frames instead of ${frames}.`);
              fs.renameSync(part, path.join(outDir, file));
            } finally {
              fs.rmSync(part, { force: true });
            }
            return { from: s.from, durationInFrames: s.durationInFrames, file, transparent, idle, code: codeOf(idle), reads };
          }
        }
      } finally {
        await browser.close({ silent: true }).catch(() => {});
      }
    }, () => {}),
  );
  finish({ encoder: encoder.plan?.encoder ?? "libx264" });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runTask(() =>
    main().catch((e) => {
      if (!(e instanceof Stop)) throw e;
      emit(e.event);
    }),
  );
}
