import { beforeEach, describe, expect, it, vi } from "vitest";
import { afterCuts, applyCuts, assemble, onlySpeaker, planCuts, quietRanges, resample } from "../../../../src-tauri/resources/video-template/nyxs/lib/voiceAudio.mjs";
import { Lexicon, cardinal, numberWords, phonemize, spellingRules, toBritish, year } from "../../../../src-tauri/resources/video-template/nyxs/lib/voiceG2p.mjs";
import { wordTimes } from "../../../../src-tauri/resources/video-template/nyxs/voice.mjs";
import { emptyTimeline, validateTimeline, type AudioClip, type CaptionsClip, type Timeline } from "@/lib/video/timelineSchema";
import {
  placeCaptions,
  placeVoice,
  planText,
  readCast,
  readCaptions,
  readRequest,
  redoRequest,
  replaceVoice,
  splitQuotes,
  splitSentences,
  voiceTools,
  type SpokenLine,
  type VoiceRequest,
  type VoiceResult,
} from "@/lib/video/voiceTool";
import type { VideoCallContext, VideoTarget } from "@/lib/video/videoControl";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", async (original) => ({ ...(await original<typeof import("@/lib/ipc")>()), invoke }));

const base = () => emptyTimeline({ width: 1080, height: 1920, fps: 30, durationInFrames: 60 });

/** Words of 0.3 s, 0.1 s between lines. */
function spoken(...texts: string[]): SpokenLine[] {
  let at = 0;
  return texts.map((t) => {
    const start = at;
    const words = t.split(" ").map((text) => {
      const w = { text, start: at, end: at + 0.3 };
      at += 0.3;
      return w;
    });
    const line = { start, end: at, words };
    at += 0.1;
    return line;
  });
}

function result(lines: SpokenLine[], name = "voice", extra: Partial<VoiceResult> = {}): VoiceResult {
  const durationSecs = lines[lines.length - 1].end;
  return {
    asset: { id: `asset-${name}`, kind: "audio", src: `media/${name}.wav`, name, durationInFrames: Math.ceil(durationSecs * 30), fps: 30 },
    path: `C:/x/media/${name}.wav`,
    engine: "local",
    voice: "am_puck",
    speed: 1.2,
    durationSecs,
    lufs: -16,
    peakDb: -1.5,
    pace: 3.7,
    lines,
    guessed: [],
    estimated: false,
    made: lines.length,
    characters: 0,
    ...extra,
  };
}

const clips = (tl: Timeline) => tl.compositions[0].tracks.flatMap((t) => t.clips);
const compId = (tl: Timeline) => tl.compositions[0].id;

describe("a narration's request", () => {
  it("splits a text into sentences, not at abbreviations", () => {
    expect(splitSentences('Dr. Smith said "no way!" He left. Was it J. Doe? Yes…\nEnd')).toEqual(['Dr. Smith said "no way!"', "He left.", "Was it J. Doe?", "Yes…", "End"]);
  });

  it("reads lines as strings or objects", () => {
    const r = readRequest({ lines: ["One.", { text: " Two  words. ", pause_ms: 300, pronunciations: { Kelce: "kelsee" } }], pace: 3.7, gap_ms: 60 });
    expect(r).toMatchObject({ engine: "local", pace: 3.7, gapMs: 60, preview: false });
    expect(r.lines[1]).toMatchObject({ text: "Two words.", pauseMs: 300, pronunciations: { Kelce: "kelsee" } });
  });

  it("says what is wrong", () => {
    expect(() => readRequest({})).toThrow("Pass lines");
    expect(() => readRequest({ lines: ["a", ""] })).toThrow("lines[1] needs text");
    expect(() => readRequest({ lines: ["a"], engine: "siri" })).toThrow("local, cartesia, elevenlabs");
    expect(() => readRequest({ lines: ["a"], speed: 9 })).toThrow("speed must be a number from 0.5 to 2");
    expect(() => readRequest({ lines: ["a"], pronunciations: { "New York": "x" } })).toThrow("one entry per word");
  });

  it("reads ElevenLabs' settings for the narration and for each voice", () => {
    const r = readRequest({
      lines: ["[laughs] Okay."],
      engine: "elevenlabs",
      tone: { stability: 0.3, similarity: 0.8, speaker_boost: false, filter: "old_radio" },
      cast: { bob: { voice: "v2", tone: { style: 0.4, clone_strength: 0.5 } }, ann: "v3" },
    });
    expect(r.tone).toEqual({ stability: 0.3, similarity: 0.8, speakerBoost: false, filter: "old_radio" });
    expect(r.cast?.bob.tone).toEqual({ style: 0.4, cloneStrength: 0.5 });
    expect(r.cast?.ann.tone).toBeUndefined();
    expect(r.lines[0].text).toBe("[laughs] Okay.");
    expect(() => readRequest({ lines: ["a"], tone: { stability: 2 } })).toThrow("tone.stability");
    expect(() => readCast({ bob: { voice: "v", tone: { filter: "a b" } } })).toThrow("cast.bob.tone.filter");
  });

  it("redoes a line and keeps the rest", () => {
    const kept: VoiceRequest = { lines: [{ text: "One." }, { text: "Two." }], engine: "local", speed: 1.2, pace: 3.7, name: "Old" };
    const { request, lines } = redoRequest(kept, [{ line: 2, text: "Three." }]);
    expect(lines).toEqual([2]);
    expect(request.lines.map((l) => l.text)).toEqual(["One.", "Three."]);
    expect(request.speed).toBe(1.2);
    // Chasing the pace again would change every line.
    expect(request.pace).toBeUndefined();
    expect(() => redoRequest(kept, [{ line: 1 }])).toThrow("always says line 1 the same way");
    expect(() => redoRequest(kept, [{ line: 3, text: "x" }])).toThrow("from 1 to 2");
  });

  it("asks a service for a new take only when the line must be said again", () => {
    const kept: VoiceRequest = { lines: [{ text: "One." }], engine: "cartesia" };
    expect(redoRequest(kept, [{ line: 1 }]).request.lines[0].take).toBe(1);
    expect(redoRequest(kept, [{ line: 1, text: "Two." }]).request.lines[0].take).toBeUndefined();
    expect(redoRequest(kept, [{ line: 1, pause_ms: 400 }]).request.lines[0]).toMatchObject({ pauseMs: 400 });
    expect(redoRequest(kept, [{ line: 1, pause_ms: 400 }]).request.lines[0].take).toBeUndefined();
  });
});

describe("a cast", () => {
  const cast = { frances: "af_heart", elsie: { voice: "bf_emma", pitch: 1 } };

  it("cuts a line at its quotes, whatever kind they are", () => {
    expect(splitQuotes('Her excuse? "I go to see the fairies."', "frances")).toEqual([{ text: "Her excuse?" }, { text: '"I go to see the fairies."', speaker: "frances" }]);
    expect(splitQuotes("“Two kids,” Elsie said. “Well, we could only keep quiet.”", "elsie").map((p) => p.speaker)).toEqual(["elsie", undefined, "elsie"]);
    expect(splitQuotes('"Who?" he asked. "Me," she said.', ["a", "b"]).map((p) => p.speaker)).toEqual(["a", undefined, "b", undefined]);
    expect(splitQuotes('One expert calls them "entirely genuine".', "expert")[1].text).toBe('"entirely genuine".');
    expect(() => splitQuotes("No quotes.", "a")).toThrow("nothing between quotes");
    expect(() => splitQuotes('"One" and "two".', ["a"])).toThrow("more quotes");
    expect(() => splitQuotes('"One."', ["a", "b"])).toThrow("2 names");
  });

  it("is read with a voice for each name", () => {
    expect(readCast({ Frances: "af_heart", narrator: { pitch: -1 } })).toMatchObject({ frances: { voice: "af_heart" }, narrator: { pitch: -1 } });
    expect(() => readCast({ elsie: {} })).toThrow("cast.elsie needs a voice");
    expect(() => readCast({ elsie: { voice: "x", pitch: 9 } })).toThrow("cast.elsie.pitch");
  });

  it("says parts, whole lines and quotes, and only with names it has", () => {
    const r = readRequest({ cast, tracks: "speakers", turn_ms: 200, lines: [{ text: 'Her excuse? "Fairies."', quote: "Frances" }, { text: "I drew them.", speaker: "elsie" }, { parts: [{ text: "She says" }, { text: "go.", speaker: "elsie" }] }] });
    expect(r).toMatchObject({ tracks: "speakers", turnMs: 200 });
    expect(r.lines[0].parts).toEqual([{ text: "Her excuse?" }, { text: '"Fairies."', speaker: "frances" }]);
    expect(r.lines[1].speaker).toBe("elsie");
    expect(r.lines[2].text).toBe("She says go.");
    expect(() => readRequest({ cast, lines: [{ text: "Hi.", speaker: "dad" }] })).toThrow('"dad" isn\'t in cast');
    expect(() => readRequest({ cast, lines: [{ text: "a b", parts: [{ text: "a c" }] }] })).toThrow("don't add up");
    expect(() => readRequest({ lines: ["a"], tracks: "two" })).toThrow('"one" or "speakers"');
  });

  it("keeps who says what when a line is redone", () => {
    const kept = readRequest({ cast, lines: [{ text: 'Her excuse? "Fairies."', quote: "frances" }, "It ends."] });
    const again = redoRequest(kept, [{ line: 1, text: 'She said "I saw them."' }]).request.lines[0];
    expect(again.parts).toEqual([{ text: "She said" }, { text: '"I saw them."', speaker: "frances" }]);
    expect(redoRequest(kept, [{ line: 1, text: "She said nothing." }]).request.lines[0].parts).toBeUndefined();
    expect(redoRequest(kept, [{ line: 2, speaker: "elsie" }]).request.lines[1].speaker).toBe("elsie");
    expect(() => redoRequest(kept, [{ line: 2, speaker: "dad" }])).toThrow("isn't in cast");
  });

  it("changes a character's voice without naming its lines", () => {
    const kept = readRequest({ cast, voice: "am_fenrir", lines: [{ text: "I drew them.", speaker: "elsie" }] });
    const { request, lines } = redoRequest(kept, undefined, readCast({ elsie: "bf_lily", narrator: "am_puck" }));
    expect(lines).toEqual([]);
    expect(request.cast).toMatchObject({ elsie: { voice: "bf_lily" }, frances: { voice: "af_heart" } });
    expect(request.voice).toBe("am_puck");
    expect(() => redoRequest(kept, [])).toThrow("redo must be");
  });

  const stem = (name: string, speaker: string) => ({ speaker, asset: { id: `asset-${name}`, kind: "audio" as const, src: `media/${name}.wav`, name, durationInFrames: 36, fps: 30 } });
  const voices = [{ speaker: "narrator", voice: "am_fenrir", pitch: 0 }, { speaker: "elsie", voice: "bf_emma", pitch: 1 }];
  const parts = [{ speaker: "narrator", line: 0, start: 0, end: 0.6, lufs: -16.2 }, { speaker: "elsie", line: 0, start: 0.6, end: 1.2, lufs: -15.9 }];

  it("has a track each when asked, in step, and one set of captions", () => {
    const tl = base();
    const made = result(spoken("One two three four."), "v", { cast: voices, parts, stems: [stem("v-elsie", "elsie")] });
    const r = placeVoice(tl, compId(tl), made, { from: 10 }, { words: 2 }, 0);
    expect(validateTimeline(r.timeline).ok).toBe(true);
    const audio = clips(r.timeline).filter((c): c is AudioClip => c.type === "audio");
    expect(audio.map((c) => [c.from, c.durationInFrames])).toEqual([[10, 36], [10, 36]]);
    expect(r.timeline.compositions[0].tracks.map((t) => t.name)).toContain("Voice · elsie");
    expect(clips(r.timeline).filter((c) => c.type === "captions")).toHaveLength(1);
    expect(r.message).toContain("narrator am_fenrir, elsie bf_emma (+1 semitones)");
    expect(r.message).toContain("narrator -16.2, elsie -15.9");

    // Redone with another character: the old one's clip goes and the new one's comes.
    const id = audio[0].id;
    const again = result(spoken("One two three four."), "v2", { cast: voices, parts, stems: [stem("v2-dad", "dad")] });
    const after = replaceVoice(r.timeline, compId(tl), id, { src: "media/v.wav", request: { lines: [], engine: "local" }, lines: made.lines }, again, [1], null);
    expect(validateTimeline(after.timeline).ok).toBe(true);
    expect(clips(after.timeline).map((c) => c.id).sort()).toEqual([id, `${id}-by-dad`, `${id}-captions`].sort());
  });
});

describe("a narration on the timeline", () => {
  const options = { words: 2 };

  it("goes on a Voice track with captions from its own times", () => {
    const tl = base();
    const r = placeVoice(tl, compId(tl), result(spoken("One two three.", "Four five.")), { from: 15 }, options, 0);
    expect(validateTimeline(r.timeline).ok).toBe(true);
    const [voice] = clips(r.timeline).filter((c): c is AudioClip => c.type === "audio");
    expect(voice).toMatchObject({ from: 15, trimStart: 0, durationInFrames: 48 });
    expect(r.timeline.compositions[0].tracks.find((t) => t.clips.includes(voice))?.name).toBe("Voice");
    const [captions] = clips(r.timeline).filter((c): c is CaptionsClip => c.type === "captions");
    expect(captions).toMatchObject({ id: `${voice.id}-captions`, from: 15, durationInFrames: 48, maxWords: 2 });
    expect(captions.captions.map((c) => c.text)).toEqual(["One", " two", " three.", " Four", " five."]);
    expect(captions.captions[3].startMs).toBe(1000);
    expect(r.timeline.compositions[0].durationInFrames).toBeGreaterThanOrEqual(63);
    expect(r.message).toContain("2. 45–63 (1.00–1.60 s) Four five.");
    expect(r.message).toContain("2: 1.00 Four, 1.30 five.");
  });

  it("takes another track when the Voice one is busy", () => {
    let tl = base();
    for (const name of ["a", "b"]) tl = placeVoice(tl, compId(tl), result(spoken("One two."), name), {}, null, 0).timeline;
    expect(validateTimeline(tl).ok).toBe(true);
    expect(tl.compositions[0].tracks.filter((t) => t.name === "Voice")).toHaveLength(2);
  });

  it("swaps a redone line in place and says what moved", () => {
    const tl = base();
    const before = spoken("One two.", "Three four.", "Five six.");
    const placed = placeVoice(tl, compId(tl), result(before), {}, options, 0).timeline;
    const voice = clips(placed).find((c) => c.type === "audio") as AudioClip;
    const after = spoken("One two.", "Three four and more.", "Five six.");
    const r = replaceVoice(placed, compId(tl), voice.id, { src: "media/voice.wav", request: { lines: [], engine: "local" }, lines: before }, result(after, "voice-2", { made: 1 }), [2], null);
    expect(validateTimeline(r.timeline).ok).toBe(true);
    expect(clips(r.timeline)).toHaveLength(2);
    expect(clips(r.timeline).find((c) => c.id === voice.id)).toMatchObject({ assetId: "asset-voice-2", from: 0, durationInFrames: 78 });
    const captions = clips(r.timeline).find((c) => c.type === "captions") as CaptionsClip;
    expect(captions.durationInFrames).toBe(78);
    expect(captions.maxWords).toBe(2);
    expect(captions.captions).toHaveLength(8);
    expect(r.message).toContain("3 (+18)");
    expect(r.message).not.toContain("1: 0.00 One");
  });

  it("captions only what a trimmed narration plays, and restyles instead of doubling", () => {
    const tl = base();
    const lines = spoken("One two.", "— Three four.");
    const placed = placeVoice(tl, compId(tl), result(lines), {}, null, 0);
    const id = placed.select![0];
    const trimmed: Timeline = JSON.parse(JSON.stringify(placed.timeline)) as Timeline;
    const voice = clips(trimmed).find((c) => c.id === id) as AudioClip;
    voice.trimStart = 9;
    voice.durationInFrames -= 9;
    const one = placeCaptions(trimmed, compId(tl), id, lines, { words: 1, y: 1300, style: { fontSize: 99 } });
    const captions = clips(one).find((c) => c.type === "captions") as CaptionsClip;
    expect(captions.captions.map((c) => c.text)).toEqual(["two. —", " Three", " four."]);
    expect(captions.captions[0].startMs).toBe(0);
    expect(captions).toMatchObject({ maxWords: 1, style: { fontSize: 99, fontWeight: 800 }, transform: { y: 1300 } });
    const two = placeCaptions(one, compId(tl), id, lines, { words: 3 });
    expect(clips(two).filter((c) => c.type === "captions")).toHaveLength(1);
    expect(clips(two).find((c) => c.type === "captions")).toMatchObject({ maxWords: 3, style: { fontSize: 99 }, transform: { y: 1300 } });
    expect(validateTimeline(two).ok).toBe(true);
  });

  it("checks the captions asked for", () => {
    const comp = base().compositions[0];
    expect(readCaptions(undefined, comp)).toBeNull();
    expect(readCaptions({}, comp)).toMatchObject({ words: 2 });
    expect(() => readCaptions({ words: 5 }, comp)).toThrow("captions.words");
    expect(() => readCaptions({ words: 1.5 }, comp)).toThrow("1, 2 or 3");
  });
});

describe("the tools", () => {
  let doc: Timeline;
  const ctx = { toolCallId: "t" } as unknown as VideoCallContext;
  const target = { workspace: "C:/w", slug: "p", timeline: () => doc, playhead: () => 0 } as unknown as VideoTarget;
  const ensureRuntime = vi.fn(async () => undefined);
  const [voice, voices, add, mark] = voiceTools({
    targetFor: async () => target,
    compOf: () => doc.compositions[0],
    ensureRuntime,
    withJob: (_c, run) => run("job-1"),
    edit: async (_c, fn) => {
      const r = fn(doc, compId(doc), target);
      doc = r.timeline;
      return { text: r.message };
    },
  });

  beforeEach(() => {
    doc = base();
    invoke.mockReset();
    ensureRuntime.mockClear();
  });

  it("makes a narration and never sends a key", async () => {
    invoke.mockResolvedValue(result(spoken("One two.")));
    const r = await voice.run({ lines: ["One two."], captions: { words: 1 } }, ctx);
    expect(r.text).toContain("Added voice clip voice-");
    const [command, args] = invoke.mock.calls[0];
    expect(command).toBe("video_voice");
    expect(args).toMatchObject({ workspace: "C:/w", slug: "p", jobId: "job-1", request: { engine: "local", lines: [{ text: "One two." }] } });
    expect(JSON.stringify(args)).not.toMatch(/key/i);
    expect(clips(doc)).toHaveLength(2);
  });

  it("leaves the timeline alone in a preview", async () => {
    invoke.mockResolvedValue(result(spoken("One two."), "p", { asset: undefined, path: "C:/cache/p.wav" }));
    const r = await voice.run({ lines: ["One two."], preview: true }, ctx);
    expect(r.text).toContain("C:/cache/p.wav");
    expect(clips(doc)).toHaveLength(0);
  });

  it("adds captions later without making any sound", async () => {
    const lines = spoken("One two.");
    doc = placeVoice(doc, compId(doc), result(lines), {}, null, 0).timeline;
    const id = clips(doc)[0].id;
    invoke.mockResolvedValue({ src: "media/voice.wav", request: { lines: [{ text: "One two." }], engine: "local" }, lines });
    await voice.run({ clip_id: id, captions: { words: 2 } }, ctx);
    expect(invoke.mock.calls.map((c) => c[0] as string)).toEqual(["video_voice_recall"]);
    expect(ensureRuntime).not.toHaveBeenCalled();
    expect(clips(doc).some((c) => c.id === `${id}-captions`)).toBe(true);
  });

  const plan = { services: [{ service: "elevenlabs", characters: 900, credits: 900, models: [{ model: "eleven_multilingual_v2", characters: 900, credits: 900, price: "account" as const }], left: 29000, resets: "2027-01-01", tier: "starter" }], credits: 900, blocked: [] as string[], warnings: ["Mark will be taken out on 2028-01-01."] };

  it("tells what a paid voice costs and spends nothing until the user says yes", async () => {
    invoke.mockResolvedValueOnce({ plan });
    const first = await voice.run({ lines: ["One two."], engine: "elevenlabs", voice: "Mark" }, ctx);
    expect(invoke.mock.calls[0][1]).toMatchObject({ request: { engine: "elevenlabs" } });
    expect((invoke.mock.calls[0][1] as { request: { maxCredits?: number } }).request.maxCredits).toBeUndefined();
    expect(first.text).toContain("Nothing was made or spent yet.");
    expect(first.text).toContain("about 900 credits, 29000 left until 2027-01-01, plan starter");
    expect(first.text).toContain("Model eleven_multilingual_v2: 900 characters, about 900 credits (the price the service gives for this account)");
    expect(first.text).toContain("2028-01-01");
    expect(first.text).toContain("max_credits: 900");
    expect(clips(doc)).toHaveLength(0);
    invoke.mockResolvedValueOnce(result(spoken("One two."), "m", { engine: "elevenlabs", characters: 8, credits: 8 }));
    const second = await voice.run({ lines: ["One two."], engine: "elevenlabs", voice: "Mark", max_credits: 900 }, ctx);
    expect(invoke.mock.calls[1][1]).toMatchObject({ request: { maxCredits: 900 } });
    expect(second.text).toContain("about 8 credits");
  });

  it("says it when a model's price is public or isn't known", () => {
    const of = (price: "published" | "unknown") => planText({ ...plan, services: [{ ...plan.services[0], models: [{ model: "eleven_v4", characters: 900, credits: 900, price }] }] });
    expect(of("published")).toContain("Model eleven_v4: 900 characters, about 900 credits (by the service's public price list)");
    expect(of("unknown")).toContain("Model eleven_v4: 900 characters; its price isn't known.");
  });

  it("marks what the plan can use", async () => {
    const v = { engine: "elevenlabs", gender: "male", language: "american", about: "", note: "", owner: "o1" };
    invoke.mockResolvedValueOnce({ connected: ["elevenlabs"], voices: [{ ...v, id: "m", name: "Mark", status: "approved", usable: false, whyNot: "it needs Starter" }, { ...v, id: "l", name: "Luca", status: "unheard", usable: true, whyNot: "" }], notes: [] });
    const lines = (await voices.run({ engine: "elevenlabs" }, ctx)).text.split("\n");
    expect(lines[0]).toContain('"Luca"');
    expect(lines[0]).toContain("· usable with the account's plan");
    expect(lines[1]).toContain("NOT usable with the account's plan: it needs Starter");
    invoke.mockResolvedValueOnce([{ ...v, id: "m", name: "Mark", status: "unheard", usable: false, whyNot: "it needs Starter" }]);
    expect((await voices.run({ library: true, query: "Mark" }, ctx)).text).toContain("NOT usable now: it needs Starter");
  });

  it("never proposes another voice when the paid one can't be made", () => {
    const text = planText({ ...plan, blocked: ["ElevenLabs has 5 credits left and this takes about 900."] });
    expect(text).toContain("It can't be made: ElevenLabs has 5 credits left");
    expect(text).toContain("Don't switch to another voice on your own");
    expect(text).not.toContain("max_credits");
  });

  it("asks again before paying for a redone line", async () => {
    const lines = spoken("One two.");
    doc = placeVoice(doc, compId(doc), result(lines), {}, null, 0).timeline;
    const id = clips(doc)[0].id;
    invoke.mockImplementation(async (command: string) => (command === "video_voice_recall" ? { src: "media/voice.wav", request: readRequest({ lines: ["One two."], engine: "elevenlabs", max_credits: 900 }), lines } : { plan }));
    const r = await voice.run({ clip_id: id, redo: [{ line: 1 }] }, ctx);
    // What was agreed for the first one doesn't pay for this one.
    expect((invoke.mock.calls[1][1] as { request: { maxCredits?: number } }).request.maxCredits).toBeUndefined();
    expect(r.text).toContain("Nothing was made or spent yet.");
  });

  it("mixes services in a cast", async () => {
    invoke.mockResolvedValue(result(spoken("One two."), "m", { engine: "elevenlabs", cast: [{ speaker: "narrator", engine: "elevenlabs", voice: "MARK", pitch: 0 }, { speaker: "elsie", engine: "local", voice: "bf_emma", pitch: 0 }] }));
    const r = await voice.run({ engine: "elevenlabs", voice: "MARK", max_credits: 50, cast: { elsie: { voice: "bf_emma", engine: "local" } }, lines: [{ text: "One two.", speaker: "elsie" }] }, ctx);
    expect(invoke.mock.calls[0][1]).toMatchObject({ request: { cast: { elsie: { engine: "local", voice: "bf_emma" } } } });
    expect(r.text).toContain("narrator elevenlabs MARK, elsie bf_emma");
    await expect(voice.run({ lines: ["a"], cast: { x: { voice: "y", engine: "siri" } } }, ctx)).rejects.toThrow("cast.x.engine");
  });

  it("finds library voices and adds the one the user wants", async () => {
    invoke.mockResolvedValueOnce([{ id: "v1", owner: "o1", name: "Mark", engine: "elevenlabs", gender: "male", language: "en american", about: "730 days' notice", status: "unheard", note: "" }]);
    const found = await voices.run({ library: true, query: "Mark" }, ctx);
    expect(invoke).toHaveBeenCalledWith("video_voice_library", expect.objectContaining({ query: "Mark" }));
    expect(found.text).toContain("https://elevenlabs.io/app/voice-lab/share/o1/v1");
    invoke.mockResolvedValueOnce({ voice: "mine", name: "Mark" });
    const r = await add.run({ voice: "https://elevenlabs.io/app/voice-lab/share/o1/v1" }, ctx);
    expect(r.text).toContain('voice "mine"');
    expect(add.readOnly).toBe(false);
  });

  it("keeps the user's verdict on a voice", async () => {
    invoke.mockResolvedValue(undefined);
    await mark.run({ voice: "am_puck", status: "vetoed", note: "too low" }, ctx);
    expect(invoke).toHaveBeenCalledWith("video_voice_mark", { engine: "local", voice: "am_puck", status: "vetoed", note: "too low" });
    await expect(mark.run({ voice: "am_puck", status: "meh" }, ctx)).rejects.toThrow("approved, vetoed or unheard");
  });

  it("gives a character another voice", async () => {
    const lines = spoken("One two.");
    doc = placeVoice(doc, compId(doc), result(lines), {}, null, 0).timeline;
    const id = clips(doc)[0].id;
    invoke.mockImplementation(async (command: string) => (command === "video_voice_recall" ? { src: "media/voice.wav", request: readRequest({ lines: [{ text: "One two.", speaker: "elsie" }], cast: { elsie: "bf_emma" } }), lines } : result(lines, "voice-2")));
    const r = await voice.run({ clip_id: id, cast: { elsie: "bf_lily" } }, ctx);
    expect(invoke.mock.calls[1][1]).toMatchObject({ request: { cast: { elsie: { voice: "bf_lily" } } } });
    expect(r.text).toContain("the lines of the changed voices");
  });

  it("says so when the narration isn't known here", async () => {
    doc = placeVoice(doc, compId(doc), result(spoken("One two.")), {}, null, 0).timeline;
    invoke.mockResolvedValue(null);
    await expect(voice.run({ clip_id: clips(doc)[0].id, redo: [{ line: 1, text: "x" }] }, ctx)).rejects.toThrow("isn't a narration this computer made");
    await expect(voice.run({ redo: [{ line: 1 }] }, ctx)).rejects.toThrow("needs clip_id");
    await expect(voice.run({ clip_id: "x", lines: ["a"] }, ctx)).rejects.toThrow("pass lines without it");
  });

  it("lists voices and the services with no key", async () => {
    invoke.mockResolvedValue({ connected: ["cartesia"], voices: [
      { id: "am_puck", name: "puck", engine: "local", gender: "male", language: "en-US", about: "quick", status: "unheard", note: "" },
      { id: "am_eric", name: "eric", engine: "local", gender: "male", language: "en-US", about: "", status: "vetoed", note: "" },
      { id: "am_fenrir", name: "fenrir", engine: "local", gender: "male", language: "en-US", about: "145 Hz", status: "approved", note: "narrator" },
    ], notes: [] });
    const r = await voices.run({}, ctx);
    expect(r.text.split("\n").slice(0, 2)).toEqual(['[approved by the user: narrator] local am_fenrir "fenrir": male, en-US, 145 Hz', '[not heard by the user] local am_puck "puck": male, en-US, quick']);
    expect(r.text).toContain("The user doesn't want: am_eric.");
    expect(r.text).toContain("No key saved for: elevenlabs");
  });
});

describe("the local voice's reading", () => {
  const words = { the: { DEFAULT: "ðə" }, ship: "ʃˈɪp", sank: "sˈæŋk", in: "ɪn", twenty: "twˈɛnti", minute: "mˈɪnət", dollar: "dˈɑləɹ", one: "wˈʌn", million: "mˈɪljən" };
  const lexicon = new Lexicon(words, {});

  it("reads numbers, years and money", () => {
    expect(cardinal(1234)).toBe("one thousand two hundred thirty four");
    expect(year(1887)).toBe("eighteen eighty seven");
    expect(numberWords("$1,000,000").words).toBe("one million dollars");
    expect(numberWords("ship")).toBeNull();
  });

  it("gives each written word its own phonemes, and says which it guessed", () => {
    const { phonemes, ranges, guessed } = phonemize(["The", "ship", "sank,", "Blorvo!"], lexicon, {});
    expect(ranges).toHaveLength(4);
    const part = (i: number) => [...phonemes].slice(ranges[i][0], ranges[i][1]).join("");
    expect(part(1)).toContain("ʃˈɪp");
    expect(part(2)).toContain("sˈæŋk");
    expect(guessed.map((g: string) => g.toLowerCase())).toEqual(["blorvo"]);
    expect(spellingRules("blorvo")).toBeTruthy();
  });

  it("reads a British voice with its own sounds", () => {
    const gb = new Lexicon({ bus: "bˈʌs", want: "wˈɒnt", hear: "hˈɪə" }, {}, { british: true });
    expect(phonemize(["buses", "wanted", "hearing"], gb, {}).phonemes).toBe("bˈʌsɪz wˈɒntɪd hˈɪəɹɪŋ");
    expect(toBritish("kˈɑɹtOn")).toBe("kˈɑːtQn");
    expect(toBritish("mˈɛɹi")).toContain("ɛː");
  });

  it("uses the pronunciations it is told", () => {
    const { phonemes, guessed } = phonemize(["Vasa", "sank."], lexicon, { vasa: "/vˈɑsə/" });
    expect(phonemes).toContain("vˈɑsə");
    expect(guessed).toEqual([]);
  });

  it("turns the model's frames into word times", () => {
    const t = wordTimes(["a", "b"], [[0, 2], [3, 5]], [..."ab cd"], [true, true, true, true, true], [4, 2, 2, 1, 4, 4, 3]) as { text: string; start: number; end: number }[];
    expect(t[0].start).toBeCloseTo(0.05);
    expect(t[0].end).toBeCloseTo(0.15);
    expect(t[1].start).toBeCloseTo(0.175);
    expect(t[1].end).toBeCloseTo(0.375);
  });
});

describe("the narration's sound", () => {
  const rate = 24000;
  const tone = (secs: number, level = 0.3) => Float32Array.from({ length: Math.round(secs * rate) }, (_, i) => level * Math.sin((2 * Math.PI * 180 * i) / rate));
  const join = (...parts: Float32Array[]) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };

  it("cuts long pauses and moves the words after them", () => {
    const x = join(tone(1), new Float32Array(rate), tone(1));
    const cuts = planCuts(quietRanges(x, rate, 0.05), 3, 0.2);
    expect(cuts).toHaveLength(1);
    const gone = cuts[0][1] - cuts[0][0];
    expect(gone).toBeGreaterThan(0.75);
    expect(gone).toBeLessThan(0.85);
    expect(applyCuts(x, rate, cuts).length / rate).toBeCloseTo(3 - gone, 1);
    expect(afterCuts(0.5, cuts)).toBe(0.5);
    expect(afterCuts(2.5, cuts)).toBeCloseTo(2.5 - gone);
  });

  it("waits when another voice starts, levels it like the rest, and can be taken apart", () => {
    const say = (level: number, speaker: string, group: number) => ({ samples: tone(0.6, level), rate, speaker, group, words: [{ text: speaker, start: 0, end: 0.6 }] });
    const r = assemble([say(0.4, "narrator", 0), say(0.03, "elsie", 0), say(0.4, "narrator", 1), say(0.4, "narrator", 2)], { gapSecs: 0.09, turnSecs: 0.2 });
    expect(r.lines).toHaveLength(3);
    expect(r.lines[0].words.map((w: { text: string }) => w.text)).toEqual(["narrator", "elsie"]);
    const gaps = [1, 2, 3].map((i) => r.parts[i].start - r.parts[i - 1].end);
    expect(gaps[0]).toBeCloseTo(0.2, 2);
    expect(gaps[1]).toBeCloseTo(0.2, 2);
    expect(gaps[2]).toBeCloseTo(0.09, 2);
    expect(Math.abs(r.parts[0].lufs - r.parts[1].lufs)).toBeLessThan(1);
    const [a, b] = ["narrator", "elsie"].map((s) => onlySpeaker(r.bus, r.parts, s));
    expect(a.length).toBe(r.bus.length);
    for (let i = 0; i < r.bus.length; i += 97) expect(a.l[i] + b.l[i]).toBeCloseTo(r.bus.l[i], 6);
    const at = Math.round((r.parts[1].start + 0.3) * 48000);
    expect(Math.max(...a.l.slice(at, at + 480).map(Math.abs))).toBe(0);
  });

  it("keeps the length when it resamples", () => {
    expect(resample(tone(1), rate, 48000).length).toBe(48000);
  });

  it("joins lines at one level, with every word inside its line", () => {
    const line = (level: number) => ({ samples: tone(1, level), rate, words: [{ text: "a", start: 0, end: 0.5 }, { text: "b", start: 0.5, end: 1 }] });
    const r = assemble([line(0.02), { ...line(0.5), pauseSecs: 0.5 }, line(0.2)], { gapSecs: 0.1 });
    expect(r.durationSecs).toBeCloseTo(3.6, 1);
    expect(Math.abs(r.lufs + 16)).toBeLessThan(0.5);
    expect(r.peakDb).toBeLessThanOrEqual(-1.4);
    expect(r.lines[1].start - r.lines[0].end).toBeCloseTo(0.1, 2);
    expect(r.lines[2].start - r.lines[1].end).toBeCloseTo(0.5, 2);
    for (const l of r.lines as SpokenLine[]) for (const w of l.words) expect(w.start >= l.start - 0.001 && w.end <= l.end + 0.001).toBe(true);
    expect(r.pace).toBeCloseTo(6 / 3.6, 1);
  });
});
