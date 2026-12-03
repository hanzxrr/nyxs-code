// Writes sound effects, each synthesized from a seed (nothing sampled, nothing licensed), one WAV per
// sound, leveled to sit under a voice.
//
//   node <runtime>/nyxs/sfx.mjs <options.json>
//
// Options are written by the app (src-tauri/src/video/tools.rs):
// {"sounds": [{"key", "kind", "secs"?, "pitch"?, "seed"?}], "outputDir"}. Events as in render.mjs.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { emit, readRequest, runTask } from "./lib/common.mjs";
import { momentaryMax, renderSfx } from "./lib/sfxSynth.mjs";
import { SR, wavBytes } from "./lib/synth.mjs";

const MAX_SOUNDS = 60;

/** Renders every sound to `<outputDir>/<n>.wav` and describes it. */
export function renderSounds({ sounds, outputDir }) {
  if (!Array.isArray(sounds) || sounds.length === 0) throw new Error("Pass the sounds to make.");
  if (sounds.length > MAX_SOUNDS) throw new Error(`At most ${MAX_SOUNDS} different sounds at once, got ${sounds.length}.`);
  fs.mkdirSync(outputDir, { recursive: true });
  return sounds.map((s, i) => {
    const { bus, hitSecs } = renderSfx({ kind: s.kind, secs: s.secs ?? undefined, pitch: s.pitch ?? 1, seed: s.seed ?? 1 });
    const file = path.join(outputDir, `${i}.wav`);
    fs.writeFileSync(file, wavBytes(bus));
    emit({ type: "progress", stage: "rendering", progress: (i + 1) / sounds.length, renderedFrames: i + 1, totalFrames: sounds.length });
    return {
      key: s.key,
      kind: s.kind,
      file,
      hitSecs,
      durationSecs: Math.round((bus.length / SR) * 1000) / 1000,
      lufs: Math.round(momentaryMax(bus) * 10) / 10,
    };
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runTask(async () => {
    const { opts } = readRequest();
    if (!opts.outputDir) throw new Error("Missing outputDir.");
    const started = Date.now();
    const sounds = renderSounds(opts);
    emit({ type: "done", sounds, elapsedMs: Date.now() - started });
  });
}
