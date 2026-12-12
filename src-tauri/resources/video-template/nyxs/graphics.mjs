// What a render draws with. Chrome Headless Shell draws in software unless told which graphics driver
// to use, and a driver that isn't there leaves no WebGL at all: each candidate is started once and
// asked what it really draws with. The card is for every project: blurs, shadows and blends of a flat
// scene measured 3 to 5 times faster on it, with the same picture.
import fs from "node:fs";
import path from "node:path";
import { chromeExecutable } from "./lib/common.mjs";
import { launchChrome, openPlainPage } from "./lib/cdp.mjs";

const CACHE_FILE = "graphics-probe.json";
/** A laptop changes GPU when it docks and a remote session loses it, so the answer expires. */
const PROBE_TTL_MS = 12 * 60 * 60 * 1000;
/** "No card" may be a busy moment, so it is asked again soon. */
const NO_CARD_TTL_MS = 10 * 60 * 1000;
const PROBE_TIMEOUT_MS = 20_000;
/** Drawing in software, a page takes every core by itself: more pages only wait for each other. */
const SOFTWARE_PAGES = 2;
/** Each page holds the whole multisampled picture in video memory. */
const HARDWARE_PAGES = 4;
/** Read by the 3D kit (kit3d/World.tsx): draw at the picture's own size. */
export const PLAIN_DRAW = "NYXS_PLAIN_DRAW";
/** The first frame compiles the shaders, which without a GPU can take most of a minute. */
const TIMEOUT_MS = 180_000;
const SKIP = new Set(["node_modules", "media", "out", "build", "dist", "public"]);
const USES_3D = /from\s*["'](?:three(?:\/[^"']*)?|@react-three\/[^"']+|@remotion\/three|@nyxs\/3d)["']|getContext\(\s*["'](?:webgl2?|experimental-webgl)["']/;

/** Whether any of the project's code draws with WebGL. */
export function usesWebGL(projectDir) {
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    return entries.some((e) => {
      if (e.name.startsWith(".") || SKIP.has(e.name)) return false;
      const file = path.join(dir, e.name);
      if (e.isDirectory()) return depth < 8 && walk(file, depth + 1);
      if (!/\.(tsx?|jsx?|mjs)$/.test(e.name)) return false;
      try {
        return USES_3D.test(fs.readFileSync(file, "utf8"));
      } catch {
        return false;
      }
    });
  };
  return walk(projectDir, 0);
}

/** Software stand-ins: they draw right, only slowly. */
export const isSoftware = (name) => !name || /swiftshader|swangle|llvmpipe|softpipe|basic render|software/i.test(name);

/** Remotion's `gl` values worth trying, best first, with the flags each one means. */
export function candidates(platform = process.platform) {
  const angle = { gl: "angle", flags: ["--use-gl=angle"] };
  const egl = { gl: "angle-egl", flags: ["--use-gl=angle", "--use-angle=gl-egl"] };
  return platform === "linux" ? [egl, angle] : [angle];
}

/** The software fallback that works the same everywhere, without a graphics card or a driver. */
export const SOFTWARE = "swangle";

/** An adopted project's own choice, in its remotion.config. */
export function configuredGl(projectDir) {
  for (const name of ["remotion.config.ts", "remotion.config.mts", "remotion.config.js", "remotion.config.mjs", "remotion.config.cjs"]) {
    try {
      const m = /setChromiumOpenGlRenderer\(\s*["']([a-z-]+)["']/.exec(fs.readFileSync(path.join(projectDir, name), "utf8"));
      if (m) return m[1];
    } catch {
      // Not there.
    }
  }
  return null;
}

/** What WebGL draws with under these flags, or null when there is none. */
async function probe(executable, flags) {
  const chrome = await launchChrome(executable, flags);
  let timer;
  try {
    const ask = async () => {
      const page = await openPlainPage(chrome, { width: 16, height: 16 });
      const { result } = await page.send("Runtime.evaluate", {
        returnByValue: true,
        expression: `(() => { const gl = document.createElement("canvas").getContext("webgl2"); if (!gl) return null;
          const e = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); })()`,
      });
      return result?.value ?? null;
    };
    return await Promise.race([ask(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("no answer")), PROBE_TIMEOUT_MS)))]);
  } finally {
    clearTimeout(timer);
    // It already answered: a leftover folder Windows won't delete yet isn't a missing card.
    await chrome.close().catch(() => {});
  }
}

function readCache(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

/** The graphics driver to render with on this machine. `run` is replaceable for tests. */
export async function pickGraphics({ executable, runtimeDir, platform = process.platform, run = probe, now = Date.now() }) {
  const file = path.join(runtimeDir, CACHE_FILE);
  const known = readCache(file)[executable];
  if (known && now - known.at < (known.device ? PROBE_TTL_MS : NO_CARD_TTL_MS)) return { gl: known.gl, device: known.device };
  let found = { gl: SOFTWARE, device: null };
  for (const c of candidates(platform)) {
    try {
      const device = await run(executable, c.flags);
      if (!isSoftware(device)) {
        found = { gl: c.gl, device };
        break;
      }
    } catch {
      // That driver doesn't start here.
    }
  }
  try {
    fs.writeFileSync(file, JSON.stringify({ ...readCache(file), [executable]: { ...found, at: now } }));
  } catch {
    // Only costs probing again next time.
  }
  return found;
}

/** The card failed in the middle of a render: the next one asks again. */
export function forgetGraphics(runtimeDir) {
  try {
    fs.rmSync(path.join(runtimeDir, CACHE_FILE), { force: true });
  } catch {
    // The answer expires by itself.
  }
}

/** Whether a render's error is the graphics card's: no WebGL, a lost context, a dead GPU process. */
export const isGraphicsError = (e) =>
  /webgl|out of video memory|\bgl context|context (was )?lost|gpu process|graphics (driver|device)|target closed|page crashed|browser (has )?(crashed|disconnected)|session closed/i.test(
    e instanceof Error ? `${e.message} ${e.stack ?? ""}` : String(e),
  );

/** Whether a render stopped because a frame wasn't ready in time (a `delayRender` nobody cleared). */
export const isTimeout = (e) => /delayRender\(\)[\s\S]*not cleared after/.test(e instanceof Error ? e.message : String(e));

/**
 * What to pass to Remotion's render calls for this project.
 * @returns {Promise<{ options: object, concurrency: (n: number) => number, device: string | null, hardware: boolean, webgl: boolean }>}
 */
export async function graphicsFor({ renderer, runtimeDir, projectDir, light, software = false, effort = "full", pick = pickGraphics, executable = chromeExecutable }) {
  const webgl = usesWebGL(projectDir);
  const own = light || software ? null : configuredGl(projectDir);
  let gl = own;
  let device = own;
  if (!own) {
    if (software) ({ gl, device } = { gl: SOFTWARE, device: null });
    else ({ gl, device } = await pick({ executable: await executable(renderer), runtimeDir }));
  }
  const hardware = !isSoftware(device);
  const pages = hardware ? (effort === "full" ? HARDWARE_PAGES : 1) : webgl ? SOFTWARE_PAGES : Infinity;
  // Every page of a render reads it, so no frame is drawn finer than its neighbours.
  const plain = hardware && effort === "plain" ? { envVariables: { [PLAIN_DRAW]: "1" } } : {};
  return {
    // Without a card, a flat project draws as the browser does by default.
    options: hardware || webgl ? { chromiumOptions: { gl }, timeoutInMilliseconds: TIMEOUT_MS, ...plain } : {},
    concurrency: (n) => Math.max(1, Math.min(n, pages)),
    device,
    hardware,
    webgl,
    effort: hardware ? effort : "software",
  };
}

/**
 * The next thing to try after the card failed, usually for lack of memory, and the notice that tells
 * it: one page at a time (the same picture), then without drawing 3D finer than its size, then the CPU.
 * Null when there is nothing left.
 */
export async function lighterGraphics(request, graphics) {
  if (!graphics.hardware) return null;
  if (graphics.effort === "full") return { graphics: await graphicsFor({ ...request, effort: "onePage" }), notice: "graphicsOnePage" };
  if (graphics.effort === "onePage" && graphics.webgl) return { graphics: await graphicsFor({ ...request, effort: "plain" }), notice: "graphicsPlain" };
  forgetGraphics(request.runtimeDir);
  return { graphics: await graphicsFor({ ...request, software: true }), notice: "graphicsFailed" };
}

/**
 * Runs something that draws, and again asking less of the card, or none of it, while the card is what
 * fails. `notice` is told, so that it is never done in silence.
 */
export async function withGraphics(request, run, notice) {
  let graphics = await graphicsFor(request);
  if (!graphics.hardware) notice?.("graphicsCpu", graphics);
  for (;;) {
    try {
      return await run(graphics);
    } catch (e) {
      const lighter = isGraphicsError(e) ? await lighterGraphics(request, graphics) : null;
      if (!lighter) throw e;
      graphics = lighter.graphics;
      notice?.(lighter.notice, graphics);
    }
  }
}
