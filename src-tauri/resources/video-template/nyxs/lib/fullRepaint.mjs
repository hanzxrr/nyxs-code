// Remotion has no way to pass Chrome a flag of ours, so it is added where Remotion starts Chrome.
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

/**
 * Chrome repaints only what changed, on a saved copy of the rest. Drawing with the graphics card it
 * sometimes takes an older copy: 1 render in 10 of a short left pieces of an old caption around the
 * new one, and no error. Repainted whole, none in 60.
 */
export const FULL_REPAINT = "--disable-partial-raster";

const isRemotionChrome = (args) => Array.isArray(args) && args.some((a) => /^--remote-debugging-port=/.test(a)) && args.includes("--force-color-profile=srgb");

export function repaintWhole(module = childProcess) {
  if (module.spawn.repaintsWhole) return;
  const spawn = module.spawn;
  module.spawn = (command, args, ...rest) => spawn(command, isRemotionChrome(args) ? [FULL_REPAINT, ...args] : args, ...rest);
  module.spawn.repaintsWhole = true;
  // Remotion may be loaded as CommonJS or as ESM, whose named imports are a copy.
  syncBuiltinESMExports();
}
