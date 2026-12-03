// Measures a finished render's loudness (BS.1770) and brings it to a platform's level: one gain for
// the whole mix and a limiter for the peaks, with the picture copied untouched.
//
//   node <runtime>/nyxs/loudness.mjs --project <dir> <options.json>
//
// Options are written by the app (src-tauri/src/video/tools.rs):
// {"input", "output", "targetLufs"?, "measureOnly"?}. Events as in render.mjs.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadPackage } from "./bundle.mjs";
import { emit, ff, readRequest, runTask } from "./lib/common.mjs";
import { Bus, SR, limit, measureLufs, wavBytes } from "./lib/synth.mjs";

/** Sample peaks; the true peak between them stays under -1 dBTP, what YouTube asks for. */
const CEILING_DB = -1.5;
const MAX_SECS = 30 * 60;

/** The PCM of a 16-bit stereo WAV as a bus. ffmpeg may put other chunks before `data`. */
export function readWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error("Not a WAV file.");
  let at = 12;
  while (at + 8 <= buf.length) {
    const id = buf.toString("ascii", at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    if (id === "data") {
      const n = Math.floor(Math.min(size, buf.length - at - 8) / 4);
      const bus = new Bus(n);
      for (let i = 0; i < n; i++) {
        bus.l[i] = buf.readInt16LE(at + 8 + i * 4) / 32768;
        bus.r[i] = buf.readInt16LE(at + 10 + i * 4) / 32768;
      }
      return bus;
    }
    at += 8 + size + (size % 2);
  }
  throw new Error("The WAV has no audio.");
}

const round1 = (x) => Math.round(x * 10) / 10;

function peakDb(bus) {
  let p = 0;
  for (let i = 0; i < bus.length; i++) p = Math.max(p, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
  return round1(20 * Math.log10(p + 1e-9));
}

/** Rounds off what goes over the knee so nothing passes the ceiling: it only touches the tips. */
function softClip(bus, knee, ceiling) {
  const room = ceiling - knee;
  for (const ch of [bus.l, bus.r]) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > knee) ch[i] = Math.sign(ch[i]) * (knee + room * Math.tanh((a - knee) / room));
    }
  }
}

/** Brings `bus` to `targetLufs` in place. The limiter eats part of a gain, so each pass corrects the
 *  last; alone it would pump on a dense mix, and the soft clip takes its top 3 dB. */
export function levelTo(bus, targetLufs) {
  const ceiling = 10 ** (CEILING_DB / 20);
  for (let pass = 0; pass < 8; pass++) {
    const off = targetLufs - measureLufs(bus);
    if (pass > 0 && Math.abs(off) < 0.15) return;
    const gain = 10 ** (off / 20);
    for (let i = 0; i < bus.length; i++) {
      bus.l[i] *= gain;
      bus.r[i] *= gain;
    }
    limit(bus, ceiling * 10 ** (3 / 20));
    softClip(bus, ceiling * 0.7, ceiling);
  }
}

async function main() {
  const { projectDir, opts } = readRequest();
  const target = opts.targetLufs ?? -14;
  if (!(target >= -30 && target <= -8)) throw new Error("The target must be between -30 and -8 LUFS.");
  const renderer = await loadPackage("@remotion/renderer", projectDir, true);
  const work = fs.mkdtempSync(path.join(path.dirname(opts.output), "loudness-"));
  try {
    const raw = path.join(work, "in.wav");
    emit({ type: "progress", stage: "measuring", progress: 0.05 });
    await ff(renderer, "ffmpeg", ["-y", "-i", opts.input, "-vn", "-t", String(MAX_SECS), "-ac", "2", "-ar", String(SR), "-c:a", "pcm_s16le", raw]).catch((e) => {
      throw /does not contain any stream/.test(e.message) ? new Error("This file has no sound track: render it with include_audio.") : e;
    });
    const bus = readWav(fs.readFileSync(raw));
    const before = { lufs: round1(measureLufs(bus)), peakDb: peakDb(bus) };
    const durationSecs = Math.round((bus.length / SR) * 1000) / 1000;
    if (before.lufs <= -60) throw new Error("This file is silent: there is nothing to level.");
    if (opts.measureOnly) {
      emit({ type: "done", measured: true, before, durationSecs });
      return;
    }
    if (bus.length / SR >= MAX_SECS - 1) throw new Error("Files longer than 30 minutes can't be leveled.");
    emit({ type: "progress", stage: "leveling", progress: 0.3 });
    levelTo(bus, target);
    const after = { lufs: round1(measureLufs(bus)), peakDb: peakDb(bus) };
    const leveled = path.join(work, "out.wav");
    fs.writeFileSync(leveled, wavBytes(bus));
    emit({ type: "progress", stage: "encoding", progress: 0.7 });
    const webm = opts.output.toLowerCase().endsWith(".webm");
    const pcm = opts.output.toLowerCase().endsWith(".mov");
    const codec = webm ? ["-c:a", "libopus", "-b:a", "192k"] : pcm ? ["-c:a", "pcm_s16le"] : ["-c:a", "aac", "-b:a", "320k"];
    await ff(renderer, "ffmpeg", [
      "-y", "-i", opts.input, "-i", leveled, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", ...codec,
      ...(webm ? [] : ["-movflags", "+faststart"]), opts.output,
    ]);
    emit({ type: "done", output: opts.output, targetLufs: target, before, after, durationSecs });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) runTask(main);
