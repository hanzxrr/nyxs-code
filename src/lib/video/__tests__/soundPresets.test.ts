import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));

import { SFX_KINDS } from "@/lib/video/sfxTool";
import { MUSIC_MOODS, SFX_GROUPS, SFX_LOOPS, placeMusic, voiceRangesOf } from "@/lib/video/soundPresets";
import { emptyTimeline, validateTimeline, type AudioClip, type Timeline } from "@/lib/video/timelineSchema";
import type { MusicResult } from "@/lib/video/videoApi";
import en from "@/locales/en-US";

const base = () => emptyTimeline({ width: 1080, height: 1920, fps: 30, durationInFrames: 300 });

function withVoice(tl: Timeline, spans: [number, number][], name = "Voice"): Timeline {
  const comp = tl.compositions[0];
  const clips = spans.map(([from, end], i) => ({ id: `v${i}`, type: "audio" as const, assetId: "voice", from, durationInFrames: end - from, trimStart: 0 }));
  return { ...tl, compositions: [{ ...comp, tracks: [...comp.tracks, { id: `t-${name}`, name, kind: "audio" as const, clips }] }] };
}

const piece = (ducking: { t: number; value: number }[] = []): MusicResult =>
  ({
    path: "media/music-calm.wav",
    asset: { id: "m1", kind: "audio", src: "media/music-calm.wav", name: "music-calm", durationInFrames: 300, fps: 30 },
    mood: "calm",
    seed: 1,
    bpm: 90,
    durationSecs: 10,
    sections: [],
    barTimes: [0, 2.5, 5],
    finalChordSecs: 9,
    markers: [],
    ducking,
  }) as unknown as MusicResult;

describe("the sound library's groups", () => {
  it("shows every effect the sfx tool knows, once", () => {
    const shown = SFX_GROUPS.flatMap((g) => g.kinds as readonly string[]);
    expect([...shown].sort()).toEqual([...SFX_KINDS].sort());
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("marks as a loop exactly the kinds recorded to loop", () => {
    const rust = readFileSync("src-tauri/src/video/sfx_library.rs", "utf8");
    const table = rust.slice(rust.indexOf("pub const PROMPTS"), rust.indexOf("];", rust.indexOf("pub const PROMPTS")));
    const loops = [...table.matchAll(/\(\s*"([a-z_]+)",[\s\S]*?,\s*[\d.]+,\s*(true|false),?\s*\)/g)].filter((m) => m[2] === "true").map((m) => m[1]);
    expect(loops.length).toBeGreaterThan(5);
    expect([...SFX_LOOPS].sort()).toEqual(loops.sort());
  });

  it("has a name for every kind, group and mood", () => {
    const t = en.videoLibrary;
    for (const k of SFX_KINDS) expect(t.kinds[k]).toBeTruthy();
    for (const g of SFX_GROUPS) expect(t.groups[g.id]).toBeTruthy();
    for (const m of MUSIC_MOODS) expect(t.moods[m]).toBeTruthy();
  });
});

describe("the voice the music ducks under", () => {
  it("merges the Voice tracks' clips into seconds", () => {
    const tl = withVoice(base(), [[0, 60], [45, 90], [150, 210]]);
    expect(voiceRangesOf(tl.compositions[0])).toEqual([[0, 3], [5, 7]]);
  });

  it("ignores other audio tracks and muted voices", () => {
    const tl = withVoice(base(), [[0, 60]], "SFX");
    expect(voiceRangesOf(tl.compositions[0])).toEqual([]);
    const muted = withVoice(base(), [[0, 60]]);
    muted.compositions[0].tracks.at(-1)!.muted = true;
    expect(voiceRangesOf(muted.compositions[0])).toEqual([]);
  });
});

describe("placing a piece of music", () => {
  it("starts it at 0 with the ducking as volume keyframes, as the music tool did", () => {
    const tl = base();
    const r = placeMusic(tl, tl.compositions[0].id, piece([{ t: 0, value: 1 }, { t: 1, value: 0.25 }, { t: 1.01, value: 0.25 }, { t: 3, value: 1 }]), 0);
    expect(validateTimeline(r.timeline).ok).toBe(true);
    const clip = r.timeline.compositions[0].tracks.flatMap((t) => t.clips).find((c) => c.id === r.clipId) as AudioClip;
    expect(clip).toMatchObject({ type: "audio", assetId: "m1", from: 0, trimStart: 0 });
    expect(clip.volume).toEqual({ keyframes: [{ frame: 0, value: 1 }, { frame: 30, value: 0.25 }, { frame: 90, value: 1 }] });
    expect(r.timeline.assets.map((a) => a.id)).toEqual(["m1"]);
    expect(r.timeline.compositions[0].markers).toEqual([]);
  });

  it("adds the bar lines as markers only when asked", () => {
    const tl = base();
    const r = placeMusic(tl, tl.compositions[0].id, piece(), 0, true);
    expect(r.timeline.compositions[0].markers.map((m) => m.frame)).toEqual([0, 75, 150]);
  });
});
