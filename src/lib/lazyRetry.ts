import { createElement, lazy, useState, type ComponentType } from "react";
import { reloadApp } from "./reloadCause";

/** When the page last reloaded itself for a chunk that wouldn't load (sessionStorage). */
const RELOAD_KEY = "nyxs.lazyChunkReloadAt";
/** At most one self-reload in this window, so a chunk that's really broken reaches the error
 *  boundary instead of reloading forever. */
const RELOAD_WINDOW_MS = 60_000;
const RETRY_DELAY_MS = 800;

/** Whether this page may reload itself now, noting it if so. Without sessionStorage it may not:
 *  better the error screen than a reload loop. */
function claimReload(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last <= RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/** What `lazy()` accepts as a component (React types it with `any` props). */
type LazyComponent = Parameters<typeof lazy>[0] extends () => Promise<{ default: infer C }> ? C : ComponentType;

/** What renews each view whose code didn't load. */
const failedLoads = new Set<() => void>();

/** The views that didn't load are loaded again the next time they're drawn. React keeps a `lazy()`
 *  that failed as failed for good, so drawing it again alone changes nothing. */
export function retryFailedLoads(): void {
  for (const renew of failedLoads) renew();
  failedLoads.clear();
}

/**
 * `lazy()` that survives a chunk failing to load once. In development the dev server can be
 * restarting or busy when a view is first opened ("Failed to fetch dynamically imported
 * module"), so it tries again after a moment and, if that fails too, reloads the page once to
 * pick up the current code. Only a second failure after that shows the error screen.
 */
export function lazyRetry<T extends LazyComponent>(load: () => Promise<{ default: T }>): T {
  const make = () => lazy<T>(async (): Promise<{ default: T }> => {
    try {
      return await load();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      try {
        return await load();
      } catch (err) {
        if (!claimReload()) {
          failedLoads.add(() => { current = make(); });
          throw err;
        }
        reloadApp("a part of the app didn't load");
        // Never settles: the page is going away.
        return new Promise<never>(() => {});
      }
    }
  });
  let current = make();
  function LazyView(props: object) {
    // The one it started with, while it's mounted.
    const [view] = useState(() => current);
    return createElement(view as unknown as ComponentType, props);
  }
  return LazyView as unknown as T;
}
