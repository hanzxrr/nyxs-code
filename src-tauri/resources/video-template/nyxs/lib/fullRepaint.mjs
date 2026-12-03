// Remotion has no way to pass Chrome a flag of ours, so it is added where Remotion starts Chrome.
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

/**
 * Chrome repaints only what changed, on a saved copy of the rest, and sometimes leaves pieces of an old
 * caption around the new one, without any error. This makes the saved copy whole: the big pieces stopped
 * showing, but a thin strip below the caption still comes back now and then (2 of 15 renders of a short at
 * 1440x2560). Look at the frames of a final before calling it done.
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
