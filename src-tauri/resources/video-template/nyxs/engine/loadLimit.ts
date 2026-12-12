/** How long a font or a scene's code may take to load. */
const LOAD_MS = 60_000;

/**
 * The time limit for what the engine waits for: never less than the render's own, which is longer for a
 * project that draws with WebGL. While the card builds a heavy shader the tab can't go on with anything
 * else, and the fonts' own minute ran out waiting for it.
 */
export function loadLimit(scope: { remotion_puppeteerTimeout?: number } | undefined = typeof window === "undefined" ? undefined : (window as { remotion_puppeteerTimeout?: number })): number {
  return Math.max(LOAD_MS, scope?.remotion_puppeteerTimeout ?? 0);
}
