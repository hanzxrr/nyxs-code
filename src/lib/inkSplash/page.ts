import { reducedMotion } from "@/lib/appearance";
import { INK_MS, now, type InkNews, type InkOrder } from "./cues";

// The start-up splash: a drop of ink falls on paper, blooms into a cloud and the cloud settles into
// "Nyxs Code". index.html has its paper, on #nyxs-splash, and public/splash-mode.js says whether it
// is the night one.
//
// A thread of its own draws it (worker.ts), so it starts as soon as the window opens, while the app
// is still loading, and a page that busy can't make it stutter. `playSplash` (src/main.tsx) adds
// .nyxs-go once the app is there and fades the splash when the animations in it have ended. The
// ink's is `clock`, which moves nothing: it only says until when the ink plays.
//
// Where the ink can't be drawn (no GPU, no OffscreenCanvas, a thread that fails or doesn't answer)
// the logo's splash, also in index.html, plays instead: data-splash says which of them shows.

/** How long the thread still has to start once the app is there, before the logo plays instead. An
 *  integrated GPU on a slow PC takes about a second to be ready. Either animation must still fit in
 *  `playSplash`'s limit (SPLASH_MAX_MS) after this. */
const PATIENCE_MS = 1200;

function inkSplash(splash: HTMLElement): void {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  splash.append(canvas);
  const offscreen = canvas.transferControlToOffscreen();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "ink-splash" });
  const tell = (order: InkOrder, transfer: Transferable[] = []) => worker.postMessage(order, transfer);
  const size = () => {
    const { width, height } = splash.getBoundingClientRect();
    return { width, height, ratio: devicePixelRatio };
  };
  const resize = () => tell({ type: "resize", ...size() });
  const still = reducedMotion();
  const night = document.documentElement.hasAttribute("data-splash-night");
  tell({ type: "start", canvas: offscreen, night, still, ...size() }, [offscreen]);
  addEventListener("resize", resize);

  new MutationObserver((_, gone) => {
    if (splash.isConnected) return;
    gone.disconnect();
    stop();
  }).observe(document.body, { childList: true });

  worker.onerror = fail;
  // With less motion there is nothing to wait for: the name goes as soon as the app is there.
  if (still) {
    worker.onmessage = () => fail();
    return;
  }

  const clock = splash.animate([], { duration: INK_MS, fill: "forwards" });
  clock.pause();
  let started = false;
  worker.onmessage = ({ data: news }: MessageEvent<InkNews>) => {
    if (news === "failed") return fail();
    started = true;
    // This page may have been too busy to hear it when it happened.
    const played = now() - news.startedAt;
    if (played >= INK_MS) return clock.finish();
    clock.currentTime = Math.max(0, played);
    clock.play();
  };

  const appIsThere = () => splash.classList.contains("nyxs-go");
  new MutationObserver((_, cue) => {
    if (!appIsThere()) return;
    cue.disconnect();
    // Twice, so a page that comes out of a long task reads first what the thread had told it.
    if (!started) window.setTimeout(() => window.setTimeout(() => { if (!started) fail(); }, 50), PATIENCE_MS);
  }).observe(splash, { attributeFilter: ["class"] });

  function stop(): void {
    removeEventListener("resize", resize);
    worker.onmessage = worker.onerror = null;
    worker.terminate();
  }

  function fail(): void {
    stop();
    if (still) return canvas.remove();
    // Cut halfway, the splash just goes: another animation from the start would be too much.
    if (started) return clock.finish();
    showLogo(splash);
    if (!appIsThere()) return clock.cancel();
    // `playSplash` is already waiting, and only for the clock.
    const logo = splash.getAnimations({ subtree: true }).filter((a) => a !== clock);
    void Promise.allSettled(logo.map((a) => a.finished)).then(() => clock.finish());
  }
}

/** The logo's splash waits in index.html, still, for `playSplash`. */
function showLogo(splash: HTMLElement): void {
  splash.querySelector("canvas")?.remove();
  splash.dataset.splash = "logo";
}

const splash = document.getElementById("nyxs-splash");
// An automated run only waits for the splash to go: it gets the paper alone, for an instant.
if (splash && !navigator.webdriver) {
  try {
    inkSplash(splash);
  } catch (error) {
    // Built, this runs in the same script as the app and before it: an error that got out of here
    // would leave Nyxs without starting.
    console.warn("[ink splash]", error);
    for (const animation of splash.getAnimations()) animation.cancel();
    showLogo(splash);
  }
}
