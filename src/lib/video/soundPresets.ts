import * as edits from "./agentEdits";
import type { EditResult } from "./agentEdits";
import { SFX_KINDS, type SfxKind } from "./sfxTool";
import { newId, type Asset, type Composition, type Timeline } from "./timelineSchema";
import type { MusicMood, MusicResult } from "./videoApi";

// The sound library the media bin shows, and the placement both it and the agent's `music` tool use,
// so a mood dropped from the bin gives the same clip as `music` with that mood.

export const SFX_GROUPS = [
  { id: "impacts", kinds: ["hit", "thud", "punch", "boom", "cannon", "crash", "glass", "crack", "creak", "hammer", "chain"] },
  { id: "motion", kinds: ["whoosh", "whip", "riser", "pop", "boing", "slide_up", "slide_down"] },
  { id: "nature", kinds: ["splash", "plop", "bubbles", "water", "rain", "wind", "fire", "thunder", "sea", "leaves"] },
  { id: "steps", kinds: ["footsteps", "running", "march", "gallop", "steps_grass", "steps_gravel", "steps_wood", "steps_snow", "steps_water"] },
  { id: "signals", kinds: ["bell", "ding", "chime", "coin", "tick", "spark", "electric", "drum_roll", "fail", "surprise", "suspense"] },
  { id: "people", kinds: ["laugh", "gasp", "cheer", "boo", "applause", "crowd", "breath"] },
  { id: "animals", kinds: ["birds", "crickets", "bark", "meow", "purr", "quack", "cluck", "crow", "peep", "honk", "hoot", "squawk", "tweet"] },
  { id: "objects", kinds: ["door_open", "door_close", "knock", "paper", "typewriter", "camera", "car", "horn", "train", "cloth"] },
] as const satisfies readonly { id: string; kinds: readonly SfxKind[] }[];

export type SfxGroup = (typeof SFX_GROUPS)[number]["id"];

/** Kinds recorded to repeat without a seam (`loop` in sfx_library.rs's PROMPTS). */
export const SFX_LOOPS: readonly SfxKind[] = ["water", "rain", "wind", "fire", "tick", "crowd", "car", "suspense", "birds", "crickets", "sea", "leaves", "purr"];

export const MUSIC_MOODS: readonly MusicMood[] = ["confident", "uplifting", "calm", "tense", "playful", "ambient"];

/** Seconds of the hover sample of a mood. */
export const MUSIC_PREVIEW_SECS = 8;

export const isSfxKind = (v: unknown): v is SfxKind => typeof v === "string" && (SFX_KINDS as readonly string[]).includes(v);
export const isMusicMood = (v: unknown): v is MusicMood => typeof v === "string" && (MUSIC_MOODS as readonly string[]).includes(v);

const VOICE_TRACK = "Voice";

/** Seconds where a narration plays (clips on the voice tool's "Voice" tracks), merged, for ducking. */
export function voiceRangesOf(comp: Composition): [number, number][] {
  const spans = comp.tracks
    .filter((t) => t.kind === "audio" && !t.muted && (t.name === VOICE_TRACK || t.name.startsWith(`${VOICE_TRACK} ·`)))
    .flatMap((t) => t.clips.map((c) => [c.from, c.from + c.durationInFrames] as [number, number]))
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([s[0], s[1]]);
  }
  return merged.map(([a, b]) => [a / comp.fps, b / comp.fps]);
}

const addAsset = (tl: Timeline, asset: Asset): Timeline => (tl.assets.some((a) => a.id === asset.id) ? tl : { ...tl, assets: [...tl.assets, asset] });

/** Puts a composed piece on an audio track from frame 0, its volume ducking under the voice. */
export function placeMusic(tl: Timeline, compId: string, m: MusicResult, playhead: number, addMarkers = false): EditResult & { clipId: string } {
  const now = edits.requireComp(tl, compId);
  const clipId = newId("music");
  const keyframes = m.ducking.map((k) => ({ frame: Math.round(k.t * now.fps), value: k.value })).filter((k, i, all) => i === 0 || k.frame > all[i - 1].frame);
  const r = edits.applyEdits(addAsset(tl, m.asset), compId, {
    clips: [{ id: clipId, type: "audio", assetId: m.asset.id, from: 0, trimStart: 0, ...(keyframes.length ? { volume: { keyframes } } : {}) }],
    markers: addMarkers ? m.barTimes.map((v) => ({ frame: Math.round(v * now.fps), label: "bar" })) : [],
  }, playhead);
  return { ...r, clipId };
}
