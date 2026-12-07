// Finds the faces in a clip for the 9:16 reframe: YuNet (OpenCV Zoo, MIT) run here with the same
// ONNX Runtime WebAssembly build the local voice uses.
//
//   node <runtime>/nyxs/reframe.mjs --project <dir> <options.json>
//
// Options written by the app (src-tauri/src/video/reframe.rs): {model, ortDir, file, width,
// height, fromMs, toMs, fps, framesFile?}. Events as in render.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadPackage } from "./bundle.mjs";
import { emit, ff, readRequest, runTask } from "./lib/common.mjs";

const SAMPLE = 640;
const STRIDES = [8, 16, 32];
/** Below this a box isn't a face. */
const SCORE = 0.7;
/** Two boxes overlapping this much are the same face. */
const IOU = 0.3;
const MAX_FACES = 8;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** The letterbox ffmpeg makes around the picture: where it sits in the 640 square and at what scale. */
export function letterbox(width, height) {
  const scale = Math.min(SAMPLE / width, SAMPLE / height);
  const sw = Math.round(width * scale);
  const sh = Math.round(height * scale);
  return { scale, padX: Math.floor((SAMPLE - sw) / 2), padY: Math.floor((SAMPLE - sh) / 2) };
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inner = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inner;
  return union > 0 ? inner / union : 0;
}

/** Keeps the best box of each face, in the order of their scores. */
export function nms(faces) {
  const sorted = [...faces].sort((a, b) => b.score - a.score || a.x - b.x || a.y - b.y);
  const kept = [];
  for (const f of sorted) {
    if (kept.length >= MAX_FACES) break;
    if (!kept.some((k) => iou(k, f) > IOU)) kept.push(f);
  }
  return kept;
}

/**
 * YuNet's boxes from its twelve outputs, in the source's pixels. Score is `sqrt(cls * obj)`, as in
 * OpenCV's decoder; a box is `(col + dx, row + dy, e^dw, e^dh)` scaled by its stride.
 */
export function decode(out, width, height) {
  const { scale, padX, padY } = letterbox(width, height);
  const faces = [];
  for (const stride of STRIDES) {
    const cls = out[`cls_${stride}`]?.data;
    const obj = out[`obj_${stride}`]?.data;
    const bbox = out[`bbox_${stride}`]?.data;
    if (!cls || !obj || !bbox) throw new Error(`The face detector has no outputs for stride ${stride}.`);
    const cols = Math.floor(SAMPLE / stride);
    const rows = Math.floor(SAMPLE / stride);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
        if (score < SCORE) continue;
        const cx = (c + bbox[i * 4]) * stride;
        const cy = (r + bbox[i * 4 + 1]) * stride;
        const w = Math.exp(bbox[i * 4 + 2]) * stride;
        const h = Math.exp(bbox[i * 4 + 3]) * stride;
        // Back through the letterbox, and rounded so two runs of the same model give the same numbers.
        const round = (v) => Math.round(v * 2) / 2;
        faces.push({
          x: round((cx - w / 2 - padX) / scale),
          y: round((cy - h / 2 - padY) / scale),
          w: round(w / scale),
          h: round(h / scale),
          score: Math.round(score * 1000) / 1000,
        });
      }
    }
  }
  return nms(faces);
}

/**
 * Where the picture moves the most between two samples, in the source's pixels: the "subject" mode
 * when no face is found. A 16-px grid of differences, the busiest block widened to a box. Null on a
 * still frame.
 */
export function motionBox(prev, cur, width, height) {
  if (!prev || prev.length !== cur.length) return null;
  const block = 16;
  const cols = SAMPLE / block;
  const sums = new Float64Array(cols * cols);
  for (let y = 0; y < SAMPLE; y++) {
    for (let x = 0; x < SAMPLE; x++) {
      const i = (y * SAMPLE + x) * 3;
      sums[((y / block) | 0) * cols + ((x / block) | 0)] += Math.abs(cur[i] - prev[i]) + Math.abs(cur[i + 1] - prev[i + 1]) + Math.abs(cur[i + 2] - prev[i + 2]);
    }
  }
  let best = 0;
  let at = -1;
  for (let i = 0; i < sums.length; i++) {
    if (sums[i] > best) {
      best = sums[i];
      at = i;
    }
  }
  // A frame that barely changed (a still clip, a little noise) has no subject to follow.
  if (at < 0 || best < SAMPLE * SAMPLE * 1.2) return null;
  const { scale, padX, padY } = letterbox(width, height);
  const side = block * 5;
  const cx = ((at % cols) + 0.5) * block;
  const cy = (((at / cols) | 0) + 0.5) * block;
  return {
    x: Math.round(((cx - side / 2 - padX) / scale) * 2) / 2,
    y: Math.round(((cy - side / 2 - padY) / scale) * 2) / 2,
    w: Math.round((side / scale) * 2) / 2,
    h: Math.round((side / scale) * 2) / 2,
    score: 1,
  };
}

/** Frames of `w`×`h` bgr24 placed in the middle of black SAMPLE squares, as `letterbox` says. */
export function padFrames(bytes, w, h, padX, padY) {
  const src = w * h * 3;
  const count = Math.floor(bytes.length / src);
  const out = Buffer.alloc(count * SAMPLE * SAMPLE * 3);
  for (let i = 0; i < count; i++) {
    for (let y = 0; y < h; y++) {
      const from = i * src + y * w * 3;
      bytes.copy(out, (i * SAMPLE * SAMPLE + (padY + y) * SAMPLE + padX) * 3, from, from + w * 3);
    }
  }
  return out;
}

/** The clip's frames as raw bgr24 SAMPLE squares, with ffmpeg, through a temp file that is removed.
 *  The runtime's ffmpeg has no `fps` or `pad` filter and no `rawvideo` muxer: the rate is an output
 *  option, the frames go out through image2pipe and the letterbox is drawn here. */
async function extractFrames(renderer, opts, work) {
  const raw = path.join(work, "frames.bgr");
  const { scale, padX, padY } = letterbox(opts.width, opts.height);
  const w = Math.round(opts.width * scale);
  const h = Math.round(opts.height * scale);
  await ff(renderer, "ffmpeg", [
    "-y",
    "-ss", String(opts.fromMs / 1000),
    "-t", String((opts.toMs - opts.fromMs) / 1000),
    "-i", opts.file,
    "-an",
    "-vf", `scale=${w}:${h}:flags=bilinear,format=bgr24`,
    "-r", String(opts.fps),
    "-fps_mode", "cfr",
    "-c:v", "rawvideo",
    "-f", "image2pipe",
    raw,
  ]);
  return padFrames(fs.readFileSync(raw), w, h, padX, padY);
}

async function loadModel(opts) {
  const ort = await import(pathToFileURL(path.join(opts.ortDir, "ort.node.min.mjs")).href);
  const api = ort.InferenceSession ? ort : ort.default;
  api.env.wasm.numThreads = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));
  api.env.wasm.wasmBinary = fs.readFileSync(path.join(opts.ortDir, "ort-wasm-simd-threaded.wasm"));
  const session = await api.InferenceSession.create(fs.readFileSync(opts.model), { executionProviders: ["wasm"] });
  return { api, session };
}

async function main() {
  const { projectDir, opts } = readRequest();
  const fps = opts.fps;
  if (!(fps > 0)) throw new Error("The sample rate must be positive.");
  if (!(opts.toMs > opts.fromMs)) throw new Error("The clip's range is empty.");
  const started = Date.now();
  let work = null;
  let bytes = opts.framesFile ? fs.readFileSync(opts.framesFile) : null;
  try {
    if (!bytes) {
      const renderer = await loadPackage("@remotion/renderer", projectDir, true);
      work = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-reframe-"));
      emit({ type: "progress", stage: "frames", progress: 0.02 });
      bytes = await extractFrames(renderer, opts, work);
    }
    emit({ type: "progress", stage: "detect", progress: 0.1 });
    const { api, session } = await loadModel(opts);
    const inputName = session.inputNames[0];
    const frameBytes = SAMPLE * SAMPLE * 3;
    const count = Math.floor(bytes.length / frameBytes);
    if (count === 0) throw new Error("The clip has no frames in that range.");
    const plane = SAMPLE * SAMPLE;
    const tensorData = new Float32Array(plane * 3);
    const frames = [];
    let previous = null;
    for (let i = 0; i < count; i++) {
      const at = i * frameBytes;
      for (let p = 0; p < plane; p++) {
        tensorData[p] = bytes[at + p * 3];
        tensorData[plane + p] = bytes[at + p * 3 + 1];
        tensorData[2 * plane + p] = bytes[at + p * 3 + 2];
      }
      const frame = bytes.subarray(at, at + frameBytes);
      const out = await session.run({ [inputName]: new api.Tensor("float32", tensorData, [1, 3, SAMPLE, SAMPLE]) });
      frames.push({
        ms: Math.round(opts.fromMs + (i * 1000) / fps),
        faces: decode(out, opts.width, opts.height),
        motion: motionBox(previous, frame, opts.width, opts.height),
      });
      previous = frame;
      if (i % 5 === 0 || i === count - 1) {
        emit({ type: "progress", stage: "detect", progress: 0.1 + (0.9 * (i + 1)) / count });
      }
    }
    emit({
      type: "done",
      width: opts.width,
      height: opts.height,
      sampleFps: fps,
      fromMs: opts.fromMs,
      toMs: opts.toMs,
      frames,
      tookMs: Date.now() - started,
    });
  } finally {
    if (work) fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) runTask(main);
