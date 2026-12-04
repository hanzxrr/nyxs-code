import { invoke } from "@/lib/ipc";
import { getCurrentUserId } from "@/lib/auth";
import * as edits from "./agentEdits";
import { VideoToolError, type EditResult } from "./agentEdits";
import { assetFramesInComp } from "./timelineOps";
import { newId, type Asset, type Clip, type Composition, type Timeline } from "./timelineSchema";

// Sound effects for the agent's `sfx` tool: what it asked for, as the fewest files to make
// (nyxs/sfx.mjs, from recordings of the user's sound library when it has them, see
// src-tauri/src/video/sfx_library.rs), and then each one placed so its hit lands on its frame, on as
// many SFX tracks as the overlaps need.

/** The effects nyxs/lib/sfxSynth.mjs makes (a test keeps the two lists equal). */
export const SFX_KINDS = [
  "hit", "thud", "punch", "boom", "cannon", "crash", "glass", "crack", "creak", "hammer", "chain", "whoosh", "whip", "riser", "pop", "boing",
  "slide_up", "slide_down", "splash", "plop", "bubbles", "water", "rain", "wind", "fire", "thunder", "footsteps", "running", "march", "gallop",
  "bell", "ding", "chime", "coin", "tick", "spark", "electric", "drum_roll", "fail", "laugh", "gasp", "cheer", "boo", "applause", "crowd",
  "steps_grass", "steps_gravel", "steps_wood", "steps_snow", "steps_water", "door_open", "door_close", "knock", "paper", "typewriter", "camera", "car", "horn", "train",
  "cloth", "breath", "surprise", "suspense", "birds", "crickets", "sea", "leaves", "bark", "meow", "purr", "quack", "cluck", "crow", "peep", "honk", "hoot", "squawk", "tweet",
] as const;
export type SfxKind = (typeof SFX_KINDS)[number];

const MAX_CUES = 80;
const MAX_DESCRIBE = 200;
/** Takes of the same effect before it repeats: two equal hits in a row sound like a machine. */
const TAKES = 3;
const TRACK_NAME = "SFX";

export interface SfxCue {
  kind: SfxKind;
  frame: number;
  volume: number;
  /** The sound it plays: cues with the same key share a file. */
  key: string;
}

export interface SfxSound {
  key: string;
  kind: SfxKind;
  secs?: number;
  pitch: number;
  seed: number;
  /** The agent's own words for the sound, recorded once for them (the kind still sets its level). */
  describe?: string;
}

export interface SfxResult {
  sounds: (SfxSound & { hitSecs: number; durationSecs: number; lufs: number; asset: Asset; source?: "recording" | "synthesized" })[];
  elapsedMs: number;
  /** Recordings that couldn't be made: those sounds were synthesized. */
  warnings?: string[];
}

export interface LibraryTake {
  id: string;
  kind: SfxKind;
  describe?: string;
  prompt: string;
  file: string;
  secs: number;
  made: number;
}

export type SoundLibraryRequest = { action: "list" } | { action: "make"; kinds?: string[]; more?: boolean } | { action: "remove"; ids: string[] };

export interface LoudnessResult {
  path: string;
  before: { lufs: number; peakDb: number };
  after?: { lufs: number; peakDb: number };
  targetLufs?: number;
  durationSecs: number;
}

export const sfx = (workspace: string, slug: string, sounds: SfxSound[], jobId?: string) =>
  invoke<SfxResult>("video_sfx", { workspace, slug, request: { sounds }, userId: getCurrentUserId(), jobId: jobId ?? null });

/** The user's sound library, shared by every project. */
export const soundLibrary = (request: SoundLibraryRequest) =>
  invoke<{ dir: string; takes?: LibraryTake[]; missing?: SfxKind[]; made?: string[]; failed?: string[]; removed?: string[] }>("video_sound_library", { request, userId: getCurrentUserId() });

export const loudness = (workspace: string, slug: string, request: { file: string; targetLufs?: number; measureOnly?: boolean }, jobId?: string) =>
  invoke<LoudnessResult>("video_loudness", { workspace, slug, request, jobId: jobId ?? null });

function numberIn(value: unknown, name: string, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new VideoToolError(`${name} must be between ${min} and ${max}, got ${JSON.stringify(value)}.`);
  return n;
}

/** The cues of a call and the different sounds they need. */
export function readCues(raw: unknown, comp: Composition): { cues: SfxCue[]; sounds: SfxSound[] } {
  if (!Array.isArray(raw) || raw.length === 0) throw new VideoToolError("Pass sounds: [{kind, frame}].");
  if (raw.length > MAX_CUES) throw new VideoToolError(`At most ${MAX_CUES} sounds per call, got ${raw.length}.`);
  const sounds = new Map<string, SfxSound>();
  const used = new Map<string, number>();
  const cues = raw.map((item, i): SfxCue => {
    const at = `sounds[${i}]`;
    const c = (item ?? {}) as Record<string, unknown>;
    const kind = String(c.kind ?? "") as SfxKind;
    if (!SFX_KINDS.includes(kind)) throw new VideoToolError(`${at}.kind must be one of ${SFX_KINDS.join(", ")}, got ${JSON.stringify(c.kind)}.`);
    const frame = c.frame !== undefined ? Math.round(Number(c.frame)) : c.at_seconds !== undefined ? Math.round(Number(c.at_seconds) * comp.fps) : NaN;
    if (!Number.isFinite(frame) || frame < 0 || frame >= comp.durationInFrames) {
      throw new VideoToolError(`${at} needs frame (or at_seconds) inside the composition, 0 to ${comp.durationInFrames - 1}, got ${JSON.stringify(c.frame ?? c.at_seconds)}.`);
    }
    const secs = c.seconds === undefined ? undefined : numberIn(c.seconds, `${at}.seconds`, 0.1, 60);
    const pitch = c.pitch === undefined ? 1 : numberIn(c.pitch, `${at}.pitch`, 0.25, 4);
    const volume = c.volume === undefined ? 1 : numberIn(c.volume, `${at}.volume`, 0, 2);
    const describe = c.describe === undefined ? "" : String(c.describe).trim().replace(/\s+/g, " ");
    if (describe.length > MAX_DESCRIBE) throw new VideoToolError(`${at}.describe must be at most ${MAX_DESCRIBE} characters.`);
    const family = `${kind}|${secs ?? ""}|${pitch}|${describe}`;
    const nth = used.get(family) ?? 0;
    used.set(family, nth + 1);
    const seed = c.seed === undefined ? (nth % TAKES) + 1 : Math.round(numberIn(c.seed, `${at}.seed`, 0, 1e9));
    const key = `${family}|${seed}`;
    if (!sounds.has(key)) sounds.set(key, { key, kind, pitch, seed, ...(secs === undefined ? {} : { secs }), ...(describe ? { describe } : {}) });
    return { kind, frame, volume, key };
  });
  return { cues, sounds: [...sounds.values()] };
}

type Span = { from: number; end: number };
const overlaps = (a: Span, b: Span) => a.from < b.end && b.from < a.end;
const isSfxTrack = (name: string) => name === TRACK_NAME || name.startsWith(`${TRACK_NAME} `);

/** Adds the cues to the timeline. With `replace`, the effects this tool placed before go first. */
export function placeCues(tl: Timeline, compId: string, cues: SfxCue[], result: SfxResult, replace: boolean, playhead: number): EditResult {
  let doc: Timeline = tl;
  for (const s of result.sounds) if (!doc.assets.some((a) => a.id === s.asset.id)) doc = { ...doc, assets: [...doc.assets, s.asset] };
  const before = edits.requireComp(doc, compId);
  const old = replace ? before.tracks.filter((t) => isSfxTrack(t.name) && !t.locked).flatMap((t) => t.clips.filter((c) => c.id.startsWith("sfx-")).map((c) => c.id)) : [];
  if (old.length) doc = edits.deleteClips(doc, compId, { clip_ids: old }).timeline;
  const comp = edits.requireComp(doc, compId);
  const byKey = new Map(result.sounds.map((s) => [s.key, s]));
  const lanes = comp.tracks
    .filter((t) => t.kind === "audio" && isSfxTrack(t.name) && !t.locked)
    .map((t) => ({ id: t.id, name: t.name, isNew: false, busy: t.clips.map((c): Span => ({ from: c.from, end: c.from + c.durationInFrames })), clips: [] as Record<string, unknown>[] }));
  const placed: string[] = [];
  for (const cue of [...cues].sort((a, b) => a.frame - b.frame)) {
    const sound = byKey.get(cue.key);
    if (!sound) throw new VideoToolError(`The sound "${cue.kind}" wasn't made.`);
    const start = cue.frame - Math.round(sound.hitSecs * comp.fps);
    const trimStart = Math.max(0, -start);
    const from = Math.max(0, start);
    const whole = Math.min(assetFramesInComp(sound.asset, comp.fps), Math.ceil(sound.durationSecs * comp.fps));
    const durationInFrames = Math.max(1, Math.min(whole - trimStart, comp.durationInFrames - from));
    const span = { from, end: from + durationInFrames };
    let lane = lanes.find((l) => !l.busy.some((b) => overlaps(b, span)));
    if (!lane) {
      const n = lanes.length + 1;
      lane = { id: newId("track"), name: n === 1 ? TRACK_NAME : `${TRACK_NAME} ${n}`, isNew: true, busy: [], clips: [] };
      lanes.push(lane);
    }
    lane.busy.push(span);
    const id = newId("sfx");
    const clip: Partial<Clip> & Record<string, unknown> = { id, type: "audio", name: cue.kind, assetId: sound.asset.id, from, durationInFrames, trimStart, volume: cue.volume };
    lane.clips.push(clip);
    placed.push(`${cue.kind} @${cue.frame} (${id})`);
  }
  const r = edits.applyEdits(
    doc,
    compId,
    { tracks: lanes.filter((l) => l.clips.length).map((l) => ({ id: l.id, ...(l.isNew ? { name: l.name, kind: "audio" } : {}), clips: l.clips })) },
    playhead,
  );
  const tracks = lanes.filter((l) => l.clips.length).map((l) => `${l.name} (${l.id})`);
  return {
    ...r,
    message: `${old.length ? `Replaced ${old.length} effects. ` : ""}Placed ${placed.length} sounds from ${result.sounds.length} files on ${tracks.join(", ")}: ${placed.join(", ")}.${
      result.warnings?.length ? ` Not recorded, synthesized instead: ${result.warnings.join("; ")}.` : ""
    }`,
  };
}
