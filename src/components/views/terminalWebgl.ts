import type { ITerminalAddon, Terminal } from "@xterm/xterm";

/** The WebGL addon as `@xterm/addon-webgl` gives it, or a stand-in in tests. */
export interface WebglAddonLike extends ITerminalAddon {
  onContextLoss: (listener: () => void) => { dispose(): void };
}

type LoadWebgl = () => Promise<{ WebglAddon: new () => WebglAddonLike }>;

const loadAddon: LoadWebgl = () => import("@xterm/addon-webgl");

/**
 * Draws the terminal with WebGL: the DOM renderer laid out a row of spans per line, and heavy
 * output (a build, a long log) kept the page busy for seconds. Loaded on demand, so it stays out
 * of the startup bundle. Without WebGL, or when it fails to start, the DOM renderer stays; when
 * the GPU takes the context back (a driver reset, too many contexts), the addon goes and xterm
 * draws with the DOM again, once, with the shell untouched. Resolves with what drops it.
 */
export async function loadWebglRenderer(
  term: Pick<Terminal, "loadAddon">,
  isDisposed: () => boolean,
  load: LoadWebgl = loadAddon,
): Promise<(() => void) | null> {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  let addon: WebglAddonLike | null = null;
  try {
    const { WebglAddon } = await load();
    if (isDisposed()) return null;
    addon = new WebglAddon();
    let lost: { dispose(): void } | null = null;
    const drop = () => {
      const a = addon;
      addon = null;
      lost?.dispose();
      try { a?.dispose(); } catch { /* already gone with the terminal */ }
    };
    lost = addon.onContextLoss(drop);
    term.loadAddon(addon);
    return drop;
  } catch {
    try { addon?.dispose(); } catch { /* never loaded */ }
    return null;
  }
}
