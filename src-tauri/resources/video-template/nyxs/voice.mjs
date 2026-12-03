// A narration for the video. Two tasks:
//   speak     the local voice (Kokoro, run here with ONNX Runtime) says lines, one file each
//   assemble  lines from any voice become one leveled WAV with the time of every word
//
//   node <runtime>/nyxs/voice.mjs <options.json>
//
// Options are written by the app (src-tauri/src/video/voice.rs), which downloads the engine and
// talks to the services. Events as in render.mjs: {"type":"progress"|"done"|"error", ...}.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { emit, readRequest, runTask } from "./lib/common.mjs";
import { wavBytes } from "./lib/synth.mjs";
import { assemble, onlySpeaker } from "./lib/voiceAudio.mjs";
import { Lexicon, phonemize, splitWords } from "./lib/voiceG2p.mjs";

const RATE = 24000;
/** The model's frames of duration, 25 ms each. */
const FRAME_SECS = 600 / RATE;
/** A sound is heard this long before the frames the model gives it (checked on its own audio). */
const LEAD_FRAMES = 2;
const MAX_TOKENS = 508;
const STYLE = 256;

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** The engine as the app downloaded it, ready to speak with any of its voices. */
async function loadEngine(dir) {
  const ort = await import(pathToFileURL(path.join(dir, "ort", "ort.node.min.mjs")).href);
  const api = ort.InferenceSession ? ort : ort.default;
  // Half the cores: the app and the player stay responsive.
  api.env.wasm.numThreads = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));
  api.env.wasm.wasmBinary = fs.readFileSync(path.join(dir, "ort", "ort-wasm-simd-threaded.wasm"));
  const session = await api.InferenceSession.create(fs.readFileSync(path.join(dir, "model.onnx")), { executionProviders: ["wasm"] });
  const vocab = readJson(path.join(dir, "tokenizer.json")).model.vocab;
  const lexicons = {};
  const voices = {};
  return (voice) => {
    // Kokoro names its British voices bf_ and bm_.
    const accent = voice.startsWith("b") ? "gb" : "us";
    lexicons[accent] ??= new Lexicon(readJson(path.join(dir, `${accent}_gold.json`)), readJson(path.join(dir, `${accent}_silver.json`)), { british: accent === "gb" });
    if (!voices[voice]) {
      const style = fs.readFileSync(path.join(dir, "voices", `${voice}.bin`));
      voices[voice] = new Float32Array(style.buffer, style.byteOffset, style.length / 4);
    }
    return { api, session, vocab, style: voices[voice], lexicon: lexicons[accent] };
  };
}

/** Where each word falls, from how many frames the model gave every token. */
export function wordTimes(words, ranges, chars, kept, durations) {
  // Frame where each phoneme character starts; the first duration is the padding before the line.
  const frames = [...durations].map((d) => Math.max(1, Math.round(Number(d))));
  const starts = new Array(chars.length + 1);
  let at = Math.max(0, frames[0] - LEAD_FRAMES);
  for (let i = 0, k = 1; i < chars.length; i++) {
    starts[i] = at;
    if (kept[i]) at += frames[k++] ?? 0;
  }
  starts[chars.length] = at;
  return words.map((text, i) => {
    const [a, b] = ranges[i];
    return { text, start: starts[a] * FRAME_SECS, end: Math.max(starts[b], starts[a]) * FRAME_SECS };
  });
}

/** Says a stretch of a line that fits the model. */
async function sayWords(engine, words, speed, say) {
  const { phonemes, ranges, guessed } = phonemize(words, engine.lexicon, say);
  const chars = [...phonemes];
  const kept = chars.map((c) => engine.vocab[c] !== undefined);
  const ids = chars.filter((_, i) => kept[i]).map((c) => engine.vocab[c]);
  if (!ids.length) throw new Error(`There is nothing to say in "${words.join(" ")}".`);
  if (ids.length > MAX_TOKENS) return null;
  const { Tensor } = engine.api;
  const style = engine.style.slice((ids.length - 1) * STYLE, ids.length * STYLE);
  const out = await engine.session.run({
    input_ids: new Tensor("int64", BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]),
    style: new Tensor("float32", style, [1, STYLE]),
    speed: new Tensor("float32", Float32Array.from([speed]), [1]),
  });
  return { samples: out.waveform.data, words: wordTimes(words, ranges, chars, kept, out.durations.data), guessed };
}

async function sayLine(engine, line) {
  for (let parts = 1; parts <= 12; parts++) {
    const said = [];
    for (const words of splitWords(line.words, parts)) {
      const r = await sayWords(engine, words, line.speed, line.say);
      if (!r) break;
      said.push(r);
    }
    if (said.reduce((n, r) => n + r.words.length, 0) !== line.words.length) continue;
    const samples = new Float32Array(said.reduce((n, r) => n + r.samples.length, 0));
    const words = [];
    let at = 0;
    for (const r of said) {
      samples.set(r.samples, at);
      words.push(...r.words.map((w) => ({ text: w.text, start: w.start + at / RATE, end: w.end + at / RATE })));
      at += r.samples.length;
    }
    return { samples, words, guessed: said.flatMap((r) => r.guessed) };
  }
  throw new Error(`The line is too long to say: "${line.words.slice(0, 8).join(" ")}…". Split it.`);
}

async function speak(opts) {
  emit({ type: "progress", stage: "Loading the voice", progress: 0 });
  const engineOf = await loadEngine(opts.engineDir);
  for (const [i, line] of opts.lines.entries()) {
    emit({ type: "progress", stage: "Recording the voice", progress: i / opts.lines.length });
    const { samples, words, guessed } = await sayLine(engineOf(line.voice), line);
    const pcm = Buffer.alloc(samples.length * 2);
    for (let s = 0; s < samples.length; s++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[s] * 32767))), s * 2);
    fs.writeFileSync(line.pcm, pcm);
    // Written last: a line is only done when its times are there.
    fs.writeFileSync(line.meta, JSON.stringify({ rate: RATE, words, guessed }));
  }
  return { lines: opts.lines.length };
}

function readLine(line) {
  const meta = readJson(line.meta);
  const raw = fs.readFileSync(line.pcm);
  const samples = new Float32Array(Math.floor(raw.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = raw.readInt16LE(i * 2) / 32768;
  // A higher voice is the same sound played faster (it was said slower, to last the same).
  const up = 2 ** ((line.pitch ?? 0) / 12);
  return {
    samples,
    rate: meta.rate * up,
    words: meta.words.map((w, i) => ({ text: line.words?.[i] ?? w.text, start: w.start / up, end: w.end / up })),
    pauseSecs: line.pauseSecs ?? undefined,
    speaker: line.speaker ?? "",
    group: line.group,
  };
}

function assembleTask(opts) {
  emit({ type: "progress", stage: "Mixing the voice", progress: 0.95 });
  const lines = opts.lines.map(readLine);
  const { bus, ...result } = assemble(lines, { gapSecs: opts.gapSecs, turnSecs: opts.turnSecs, maxPauseSecs: opts.maxPauseSecs, loudness: opts.loudness });
  fs.mkdirSync(path.dirname(opts.output), { recursive: true });
  fs.writeFileSync(opts.output, wavBytes(bus));
  // The same mix with only one speaker in it: together they are exactly the whole.
  for (const { speaker, output } of opts.stems ?? []) fs.writeFileSync(output, wavBytes(onlySpeaker(bus, result.parts, speaker)));
  return { output: opts.output, ...result };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runTask(async () => {
    const { opts } = readRequest();
    const started = Date.now();
    const result = opts.task === "speak" ? await speak(opts) : assembleTask(opts);
    emit({ type: "done", ...result, elapsedMs: Date.now() - started });
  });
}
