import { useSyncExternalStore } from "react";

/** Whether the start-up splash (#nyxs-splash in index.html) is still on screen. Native webviews
 *  (the browser's websites) are drawn over the whole app, so they wait for it to be gone. */
let up = typeof document !== "undefined" && !!document.getElementById("nyxs-splash");
const listeners = new Set<() => void>();

export function splashGone(): void {
  if (!up) return;
  up = false;
  for (const l of [...listeners]) l();
}

/** Runs `run` once the splash has gone (at once if it already has, or there was none). */
export function whenSplashGone(run: () => void): void {
  if (!up) {
    run();
    return;
  }
  const done = () => {
    listeners.delete(done);
    run();
  };
  listeners.add(done);
}

/**
 * Runs `run` once the splash has gone and the page is idle (at most `timeoutMs` after that):
 * start-up work nothing on screen needs yet, such as reading model lists again, CLI maintenance or
 * background servers, which otherwise ran while the window was opening. Answers a cancel.
 */
export function afterStartup(run: () => void, timeoutMs = 3000): () => void {
  let cancelled = false;
  let idle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  whenSplashGone(() => {
    if (cancelled) return;
    const go = () => {
      if (!cancelled) run();
    };
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(go, { timeout: timeoutMs });
    else timer = setTimeout(go, 500);
  });
  return () => {
    cancelled = true;
    if (idle !== null && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
    if (timer) clearTimeout(timer);
  };
}

export function useSplashUp(): boolean {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => up,
  );
}
