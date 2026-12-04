// Writes sound effects, one WAV per sound, leveled to sit under a voice: a recording from the user's sound
// library when the app found one for it, else one synthesized from a seed.
//
//   node <runtime>/nyxs/sfx.mjs <options.json>
//
// Options are written by the app (src-tauri/src/video/mod.rs, tools.rs):
// {"sounds": [{"key", "kind", "secs"?, "pitch"?, "seed"?}], "recordings": [{"file", "round", "looped"} | null],
// "outputDir"}. Events as in render.mjs.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadPackage } from "./bundle.mjs";
import { emit, ff, readRequest, runTask } from "./lib/common.mjs";
import { fromRecording, roundPitch } from "./lib/sampleSfx.mjs";
import { readWav } from "./loudness.mjs";
import { momentaryMax, renderSfx } from "./lib/sfxSynth.mjs";
import { SR, wavBytes } from "./lib/synth.mjs";

const MAX_SOUNDS = 60;

/** Decodes a recording to a 48 kHz stereo bus. */
async function decode(renderer, file, work) {
  const raw = path.join(work, "take.wav");
  await ff(renderer, "ffmpeg", ["-y", "-i", file, "-ac", "2", "-ar", String(SR), "-c:a", "pcm_s16le", raw]);
  return readWav(fs.readFileSync(raw));
}

/**
 * Renders every sound to `<outputDir>/<n>.wav` and describes it. `renderer` decodes the recordings; without
 * it, or without a recording for a sound, the sound is synthesized.
 */
export async function renderSounds({ sounds, outputDir, recordings = [] }, { renderer = null } = {}) {
  if (!Array.isArray(sounds) || sounds.length === 0) throw new Error("Pass the sounds to make.");
  if (sounds.length > MAX_SOUNDS) throw new Error(`At most ${MAX_SOUNDS} different sounds at once, got ${sounds.length}.`);
  fs.mkdirSync(outputDir, { recursive: true });
  const work = fs.mkdtempSync(path.join(outputDir, "decode-"));
  try {
    const out = [];
    for (const [i, s] of sounds.entries()) {
      const take = renderer && recordings[i]?.file && fs.existsSync(recordings[i].file) ? recordings[i] : null;
      const { bus, hitSecs } = take
        ? fromRecording(await decode(renderer, take.file, work), s.kind, {
            secs: s.secs ?? undefined,
            pitch: (s.pitch ?? 1) * roundPitch(take.round),
            looped: Boolean(take.looped),
          })
        : renderSfx({ kind: s.kind, secs: s.secs ?? undefined, pitch: s.pitch ?? 1, seed: s.seed ?? 1 });
      const file = path.join(outputDir, `${i}.wav`);
      fs.writeFileSync(file, wavBytes(bus));
      emit({ type: "progress", stage: "rendering", progress: (i + 1) / sounds.length, renderedFrames: i + 1, totalFrames: sounds.length });
      out.push({
        key: s.key,
        kind: s.kind,
        file,
        hitSecs,
        durationSecs: Math.round((bus.length / SR) * 1000) / 1000,
        lufs: Math.round(momentaryMax(bus) * 10) / 10,
        source: take ? "recording" : "synthesized",
      });
    }
    return out;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runTask(async () => {
    const { projectDir, opts } = readRequest();
    if (!opts.outputDir) throw new Error("Missing outputDir.");
    const started = Date.now();
    const renderer = await loadPackage("@remotion/renderer", projectDir ?? process.cwd(), true);
    const sounds = await renderSounds(opts, { renderer });
    emit({ type: "done", sounds, elapsedMs: Date.now() - started });
  });
}
