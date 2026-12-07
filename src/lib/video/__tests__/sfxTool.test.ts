import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SFX, SFX_NAMES, momentaryMax, renderSfx } from "../../../../src-tauri/resources/video-template/nyxs/lib/sfxSynth.mjs";
import { SR, wavBytes } from "../../../../src-tauri/resources/video-template/nyxs/lib/synth.mjs";
import { levelTo, readWav } from "../../../../src-tauri/resources/video-template/nyxs/loudness.mjs";
import { fromRecording, roundPitch } from "../../../../src-tauri/resources/video-template/nyxs/lib/sampleSfx.mjs";
import { Bus } from "../../../../src-tauri/resources/video-template/nyxs/lib/synth.mjs";
import { measureLufs } from "../../../../src-tauri/resources/video-template/nyxs/lib/synth.mjs";
import { placeCues, readCues, SFX_KINDS, type SfxResult, type SfxSound } from "@/lib/video/sfxTool";
import { emptyTimeline, validateTimeline, type AudioClip } from "@/lib/video/timelineSchema";

const base = () => emptyTimeline({ width: 1080, height: 1920, fps: 30, durationInFrames: 300 });

function made(sounds: SfxSound[], secs = 1, hitSecs = 0): SfxResult {
  return {
    elapsedMs: 1,
    sounds: sounds.map((s, i) => ({ ...s, hitSecs, durationSecs: secs, lufs: -23, asset: { id: `a${i}`, kind: "audio", src: `media/sfx-${s.kind}-${i}.wav`, name: `SFX ${s.kind}`, durationInFrames: secs * 30, fps: 30 } })),
  };
}

function place(raw: unknown[], { secs = 1, hitSecs = 0, replace = false, tl = base() } = {}) {
  const comp = tl.compositions[0];
  const { cues, sounds } = readCues(raw, comp);
  const r = placeCues(tl, comp.id, cues, made(sounds, secs, hitSecs), replace, 0);
  expect(validateTimeline(r.timeline).ok).toBe(true);
  const tracks = r.timeline.compositions[0].tracks.filter((t) => t.name.startsWith("SFX"));
  return { ...r, tracks, clips: tracks.flatMap((t) => t.clips as AudioClip[]) };
}

describe("the recorded effects", () => {
  /** A made-up recording: silence, a knock at 0.3 s that dies away, silence again. */
  const knock = (secs = 1.2) => {
    const bus = new Bus(Math.round(secs * SR));
    for (let i = Math.round(0.3 * SR); i < bus.length - Math.round(0.4 * SR); i++) {
      const t = i / SR - 0.3;
      bus.l[i] = bus.r[i] = Math.sin(2 * Math.PI * 180 * t) * Math.exp(-t * 9) * 0.9;
    }
    return bus;
  };
  const noise = (secs: number) => {
    const bus = new Bus(Math.round(secs * SR));
    let s = 7;
    for (let i = 0; i < bus.length; i++) {
      s = (s * 16807) % 2147483647;
      bus.l[i] = bus.r[i] = (s / 2147483647 - 0.5) * 0.4;
    }
    return bus;
  };

  it("are trimmed, leveled for their group, and hit where the sound is loudest", () => {
    const { bus, hitSecs } = fromRecording(knock(), "knock");
    expect(bus.length / SR).toBeLessThan(0.6);
    expect(hitSecs).toBeLessThan(0.05);
    expect(momentaryMax(bus)).toBeCloseTo(-23, 0);
  });

  it("are cut to a shorter length, and a bed is looped to a longer one", () => {
    expect(fromRecording(knock(), "knock", { secs: 0.4 }).bus.length).toBe(0.4 * SR);
    const bed = fromRecording(noise(3), "rain", { secs: 10 }).bus;
    expect(bed.length).toBe(10 * SR);
    // No hole where it loops.
    let quiet = 0;
    for (let i = SR; i < 9 * SR; i += SR / 100) {
      let e = 0;
      for (let k = i; k < i + SR / 100; k++) e += bed.l[k] * bed.l[k];
      if (e < 1e-6) quiet++;
    }
    expect(quiet).toBe(0);
    // A take made to loop goes on too, though its kind isn't a background.
    expect(fromRecording(noise(2), "tick", { secs: 6, looped: true }).bus.length).toBe(6 * SR);
  });

  it("never peak over -3 dBFS, and a take played again changes pitch a little", () => {
    const loud = noise(1);
    for (let i = 0; i < loud.length; i += 900) loud.l[i] = loud.r[i] = 1;
    const { bus } = fromRecording(loud, "hit");
    let peak = 0;
    for (let i = 0; i < bus.length; i++) peak = Math.max(peak, Math.abs(bus.l[i]));
    expect(peak).toBeLessThanOrEqual(10 ** (-3 / 20) + 1e-6);
    expect([0, 1, 2, 5].map(roundPitch)).toEqual([1, 1.06, 0.94, 1]);
  });
});

describe("the synthesized effects", () => {
  it("are the ones the tool offers", () => {
    expect([...SFX_KINDS].sort()).toEqual([...SFX_NAMES].sort());
  });

  it("each have the words ElevenLabs records them from", () => {
    const rust = readFileSync(new URL("../../../../src-tauri/src/video/sfx_library.rs", import.meta.url), "utf8");
    const prompted = [...rust.matchAll(/^\s*\(\s*"([a-z_]+)",\s*"/gm)].map((m) => m[1]);
    expect(prompted.sort()).toEqual([...SFX_KINDS].sort());
  });

  it("give the same file for the same request, and another for another seed", () => {
    for (const kind of ["hit", "laugh", "creak"]) {
      const a = wavBytes(renderSfx({ kind, seed: 3 }).bus);
      expect(a.equals(wavBytes(renderSfx({ kind, seed: 3 }).bus))).toBe(true);
      expect(a.equals(wavBytes(renderSfx({ kind, seed: 4 }).bus))).toBe(false);
    }
  });

  it("are leveled, clean and hit inside the sound", () => {
    for (const kind of SFX_NAMES as string[]) {
      const { bus, hitSecs } = renderSfx({ kind });
      const loud = momentaryMax(bus);
      expect(loud, kind).toBeGreaterThan(-35);
      expect(loud, kind).toBeLessThan(-18);
      expect(hitSecs, kind).toBeLessThanOrEqual(bus.length / SR);
      let peak = 0;
      for (let i = 0; i < bus.length; i++) {
        if (!Number.isFinite(bus.l[i])) throw new Error(`${kind} has a broken sample`);
        peak = Math.max(peak, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
      }
      expect(peak, kind).toBeLessThanOrEqual(10 ** (-3 / 20) + 1e-6);
    }
    // Renders every effect in one go: about 3 s here, more on a busy CI runner.
  }, 30_000);

  it("keep the length inside what makes sense, and name the kinds on a wrong one", () => {
    expect(renderSfx({ kind: "crowd", secs: 2 }).bus.length).toBe(2 * SR);
    expect(renderSfx({ kind: "whip", secs: 9 }).bus.length / SR).toBeLessThan(SFX.whip.range[1] + 1);
    expect(() => renderSfx({ kind: "kazoo" })).toThrow(/Use one of: hit/);
  });
});

describe("a render's loudness", () => {
  it("is brought to the target without clipping", () => {
    const { bus } = renderSfx({ kind: "crowd", secs: 3 });
    levelTo(bus, -14);
    expect(Math.abs(measureLufs(bus) + 14)).toBeLessThan(0.5);
    let peak = 0;
    for (let i = 0; i < bus.length; i++) peak = Math.max(peak, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
    expect(peak).toBeLessThanOrEqual(10 ** (-1.5 / 20) + 1e-6);
  });

  it("is read past the chunks ffmpeg puts before the audio", () => {
    const wav = wavBytes(renderSfx({ kind: "pop" }).bus);
    const extra = Buffer.concat([wav.subarray(0, 36), Buffer.from("LIST\x03\0\0\0abc\0", "binary"), wav.subarray(36)]);
    expect(readWav(extra).length).toBe(readWav(wav).length);
  });
});

describe("placing the cues", () => {
  it("shares a file among equal sounds and varies the repeats", () => {
    const { cues, sounds } = readCues([0, 30, 60, 90, 120].map((frame) => ({ kind: "hammer", frame })), base().compositions[0]);
    expect(sounds.map((s) => s.seed)).toEqual([1, 2, 3]);
    expect(cues[3].key).toBe(cues[0].key);
  });

  it("lands the hit on the frame, trimming what would start before the video", () => {
    const late = place([{ kind: "whoosh", frame: 100 }], { secs: 1, hitSecs: 0.5 });
    expect(late.clips[0]).toMatchObject({ from: 85, trimStart: 0, durationInFrames: 30 });
    const early = place([{ kind: "whoosh", frame: 5 }], { secs: 1, hitSecs: 0.5 });
    expect(early.clips[0]).toMatchObject({ from: 0, trimStart: 10, durationInFrames: 20 });
  });

  it("stops at the end of the video", () => {
    expect(place([{ kind: "boom", frame: 290 }], { secs: 2 }).clips[0].durationInFrames).toBe(10);
  });

  it("opens another track only for sounds that overlap, and reuses it later", () => {
    const first = place([{ kind: "hit", frame: 0 }, { kind: "laugh", frame: 10 }, { kind: "hit", frame: 60 }]);
    expect(first.tracks.map((t) => [t.name, t.clips.length])).toEqual(expect.arrayContaining([["SFX", 2], ["SFX 2", 1]]));
    const second = place([{ kind: "bell", at_seconds: 5 }], { tl: first.timeline });
    expect(second.tracks).toHaveLength(2);
    expect(second.clips).toHaveLength(4);
  });

  it("replaces only what it placed", () => {
    const first = place([{ kind: "hit", frame: 0 }, { kind: "hit", frame: 100 }]);
    const again = place([{ kind: "splash", frame: 50 }], { tl: first.timeline, replace: true });
    expect(again.clips.map((c) => c.name)).toEqual(["splash"]);
    expect(again.message).toContain("Replaced 2 effects");
  });

  it("refuses with the reason", () => {
    const comp = base().compositions[0];
    expect(() => readCues([], comp)).toThrow(/sounds/);
    expect(() => readCues([{ kind: "kazoo", frame: 1 }], comp)).toThrow(/one of hit/);
    expect(() => readCues([{ kind: "hit", frame: 300 }], comp)).toThrow(/0 to 299/);
    expect(() => readCues([{ kind: "hit" }], comp)).toThrow(/needs frame/);
  });
});
