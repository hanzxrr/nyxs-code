// Renders a composition or a single still of a video project for Nyxs, or lists its
// compositions. Prints one JSON line per event on stdout so the app can show progress:
// {"type":"progress"|"done"|"error"|"compositions", ...}.
//
//   node <runtime>/nyxs/render.mjs --project <dir> <options.json>
//
// The options file is written by the app (src-tauri/src/video/render.rs). A Nyxs project (data
// only: timeline.json, scenes/, media/) renders through this runtime's entry/ with its
// node_modules and an `@project` alias; an adopted Remotion project through its own entry and,
// when it has them, its own @remotion/bundler and @remotion/renderer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureBundle, loadPackage } from "./bundle.mjs";
import { encoderIn, forgetEncoder, hardwareEncoder, lowerPriority, pickEncoder, renderConcurrency, tabMemory, wholeScale, withEncoderArgs } from "./encoder.mjs";
import { graphicsFor, isGraphicsError, isTimeout, lighterGraphics, withGraphics } from "./graphics.mjs";
import { assetCollector, writeAssetsFile } from "./lib/assetLibrary.mjs";
import { repaintWhole } from "./lib/fullRepaint.mjs";
import { heavyTurn } from "./lib/heavyLock.mjs";

const emit = (event) => process.stdout.write(JSON.stringify(event) + "\n");
const runtimeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIND_DOWN_MS = 10_000;

function parseArgs(argv) {
  let project = null;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--project") project = argv[++i];
    else if (argv[i].startsWith("--project=")) project = argv[i].slice("--project=".length);
    else rest.push(argv[i]);
  }
  if (!project) throw new Error("Missing --project <dir>");
  if (!rest[0]) throw new Error("Missing the options file");
  return { projectDir: path.resolve(project), optionsFile: rest[0] };
}

async function main() {
  lowerPriority();
  repaintWhole();
  const { projectDir, optionsFile } = parseArgs(process.argv.slice(2));
  const opts = JSON.parse(fs.readFileSync(optionsFile, "utf8"));
  const light = opts.light ?? !fs.existsSync(path.join(projectDir, "package.json"));
  const { bundle } = await loadPackage("@remotion/bundler", projectDir, light);
  const renderer = await loadPackage("@remotion/renderer", projectDir, light);

  let inputProps = {};
  if (light) {
    const file = path.join(projectDir, "timeline.json");
    try {
      // calculateMetadata sees the very document that was on disk when the render started.
      inputProps = { timeline: JSON.parse(fs.readFileSync(file, "utf8")) };
    } catch (e) {
      // Not left to the bundle's copy: a reused bundle would silently render an older timeline.
      throw new Error(`Couldn't read ${file}: ${e.message}`);
    }
  }

  emit({ type: "progress", stage: "bundling", progress: 0 });
  if (typeof renderer.ensureBrowser === "function") {
    await renderer.ensureBrowser({
      onBrowserDownload: () => ({
        version: null,
        onProgress: ({ percent }) => emit({ type: "progress", stage: "bundling", progress: percent * 0.5 }),
      }),
    });
  }

  const entryPoint = light
    ? path.join(runtimeDir, "entry", "index.ts")
    : path.resolve(projectDir, opts.entryPoint ?? "src/index.ts");
  if (!fs.existsSync(entryPoint)) throw new Error(`The Remotion entry point is missing: ${entryPoint}`);
  // bundleDir is `<cache>/render/bundle-<job>`: the bundle itself is shared across renders.
  const { serveUrl } = await ensureBundle({
    bundle,
    projectDir,
    light,
    entryPoint,
    cacheRoot: path.dirname(path.dirname(opts.bundleDir)),
    onProgress: (percent) => emit({ type: "progress", stage: "bundling", progress: percent / 100 }),
  });

  // Panned WAVs live in the app's cache; the bundle serves the copies, at a path the engine
  // turns into a URL the same way it would a staticFile.
  if (opts.panSources) {
    const dir = path.join(serveUrl, "__nyxs-pan");
    fs.mkdirSync(dir, { recursive: true });
    const panSources = {};
    for (const [assetId, byPan] of Object.entries(opts.panSources)) {
      for (const [pan, file] of Object.entries(byPan ?? {})) {
        const name = `${assetId.replace(/[^a-z0-9_-]/gi, "_")}-${pan.replace(/[^0-9.-]/g, "_")}.wav`;
        try {
          fs.copyFileSync(file, path.join(dir, name));
          (panSources[assetId] ??= {})[pan] = `__nyxs-pan/${name}`;
        } catch {
          // A missing WAV plays the clip un-panned rather than failing the render.
        }
      }
    }
    inputProps = { ...inputProps, panSources };
  }

  if (opts.list) {
    const all = await renderer.getCompositions(serveUrl, { inputProps });
    emit({
      type: "compositions",
      compositions: all.map(({ id, width, height, fps, durationInFrames }) => ({ id, width, height, fps, durationInFrames })),
    });
    return;
  }
  const composition = await renderer.selectComposition({ serveUrl, id: opts.compositionId, inputProps });
  const request = { renderer, runtimeDir, projectDir, light };
  // What isn't done on the graphics card, and why. The queue shows it.
  const notice = (code) => emit({ type: "notice", code });
  const tellGraphics = (g) => emit({ type: "graphics", graphics: g.hardware ? "gpu" : "cpu", device: g.device, webgl: g.webgl });

  if (opts.still) {
    await withGraphics(
      request,
      (graphics) => {
        tellGraphics(graphics);
        return renderer.renderStill({
          serveUrl,
          composition,
          inputProps,
          output: opts.output,
          frame: Math.min(Math.max(0, opts.frame ?? 0), composition.durationInFrames - 1),
          ...graphics.options,
          imageFormat: "png",
          scale: opts.scale ?? 1,
        });
      },
      notice,
    );
    emit({ type: "done", output: opts.output });
    return;
  }

  // A video takes its turn with every other heavy job on the computer; a still is one light tab.
  await heavyTurn({ runtimeDir, task: "render", projectDir, perTab: tabMemory(inputProps.timeline), emit });

  const range = opts.frameRange ?? null;
  const totalFrames = range ? range[1] - range[0] + 1 : composition.durationInFrames;
  const scale = wholeScale(composition, opts.scale ?? 1);
  // Nyxs' own projects: the colours a player and YouTube expect (BT.709, limited range; Remotion's
  // default is full-range BT.601), from frames captured without the JPEG loss its default has on ink
  // lines. Neither costs time. An adopted project keeps the Remotion it has, with its defaults.
  const picture = light ? { colorSpace: opts.codec === "gif" ? undefined : "bt709", jpegQuality: 100 } : {};
  // The library's assets the scenes load, for the credits (lib/assetLibrary.mjs).
  const assets = assetCollector();
  const encode = (plan, graphics, cancelSignal) =>
    renderer.renderMedia({
      ...picture,
      cancelSignal,
      serveUrl,
      composition,
      inputProps,
      codec: opts.codec,
      outputLocation: opts.output,
      crf: plan ? undefined : (opts.crf ?? undefined),
      videoBitrate: plan?.videoBitrate,
      hardwareAcceleration: plan ? "required" : "disable",
      ...graphics.options,
      concurrency: graphics.concurrency(renderConcurrency(os.cpus().length, { timeline: inputProps.timeline })),
      // The command Remotion really runs, so the label can't claim a GPU it didn't use.
      ffmpegOverride: ({ args }) => {
        const used = encoderIn(args);
        if (used) emit({ type: "encoder", encoder: used });
        return plan && used === plan.encoder ? withEncoderArgs(args, plan.args) : args;
      },
      scale,
      frameRange: range,
      everyNthFrame: opts.everyNthFrame ?? 1,
      muted: Boolean(opts.muted),
      audioCodec: opts.audioCodec ?? undefined,
      overwrite: true,
      onBrowserLog: assets.onBrowserLog,
      onProgress: ({ progress, renderedFrames, stitchStage }) =>
        emit({
          type: "progress",
          stage: renderedFrames >= totalFrames || stitchStage === "muxing" ? "encoding" : "rendering",
          progress,
          renderedFrames,
          totalFrames,
        }),
    });
  const firstGraphics = await graphicsFor(request);
  const plan = await pickEncoder({
    renderer,
    drawn: light && firstGraphics.webgl,
    runtimeDir,
    codec: opts.codec,
    crf: opts.crf,
    pixelsPerSecond: composition.width * composition.height * scale * scale * composition.fps,
  });
  // When ffmpeg dies, Remotion's write to its stdin rejects with nobody listening (`write EOF`) and
  // Node would exit on the spot, before any catch: that rejection counts as the encode failing.
  const guardedEncode = async (plan, graphics) => {
    tellGraphics(graphics);
    const { cancelSignal, cancel } = renderer.makeCancelSignal?.() ?? { cancel: () => {} };
    let onStray;
    const stray = new Promise((_, reject) => {
      onStray = (e) => {
        reject(e);
        cancel();
      };
    });
    process.on("unhandledRejection", onStray);
    const run = encode(plan, graphics, cancelSignal);
    try {
      await Promise.race([run, stray]);
    } catch (e) {
      // More of the same keep landing in onStray while the failed attempt winds down.
      await Promise.race([run.catch(() => {}), new Promise((r) => setTimeout(r, WIND_DOWN_MS))]);
      throw e;
    } finally {
      process.off("unhandledRejection", onStray);
    }
  };
  // What fails on the graphics card is done again asking less of it, then without it, and told.
  let encoder = plan;
  let graphics = firstGraphics;
  if (!graphics.hardware) notice("graphicsCpu");
  if (!encoder && hardwareEncoder(opts.codec)) notice("encoderCpu");
  for (;;) {
    try {
      await guardedEncode(encoder, graphics);
      break;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // Every tab builds its shaders in the same GPU process, one after another: late with several, on
      // time with one. The encoder has nothing to do with it, and one tab alone is as late the next time.
      const late = isTimeout(e);
      const again = isGraphicsError(e) || (late && graphics.webgl && graphics.effort === "full");
      const lighter = again ? await lighterGraphics(request, graphics) : null;
      if (lighter) {
        console.error(`The graphics card failed (${lighter.notice}): ${why}`);
        graphics = lighter.graphics;
        notice(lighter.notice);
      } else if (encoder && !late) {
        // Whatever it was, the CPU encoder either finishes the job or reports the real error.
        console.error(`${encoder.encoder} failed, encoding on the CPU: ${why}`);
        forgetEncoder(renderer, runtimeDir, encoder.encoder);
        encoder = null;
        notice("encoderFailed");
      } else {
        throw e;
      }
    }
  }
  writeAssetsFile(opts.output, assets.ids);
  emit({ type: "done", output: opts.output });
}

main().then(
  () => process.exit(0),
  (e) => {
    emit({ type: "error", message: e instanceof Error ? e.message : String(e) });
    process.exit(1);
  },
);
