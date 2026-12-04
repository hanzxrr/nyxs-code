import { getCurrentUserId } from "@/lib/auth";
import { invoke } from "@/lib/ipc";
import type { VideoToolDef, VideoToolResult } from "@/lib/videoTools";
import * as edits from "./agentEdits";
import { VideoToolError, type EditResult } from "./agentEdits";
import { buildCaptionsClip, insertCaptionsClip, toCaptions, type CaptionsMode } from "./captions";
import { assetFramesInComp, locateClip } from "./timelineOps";
import { newId, type Asset, type AudioClip, type CaptionsClip, type Clip, type Composition, type TextStyle, type Timeline } from "./timelineSchema";
import type { VideoCallContext, VideoTarget } from "./videoControl";

// The agent's `voice` and `voices` tools: what it asked for as lines to say (`video/voice.rs` makes
// them), then the narration and its captions on the timeline, placed from the voice's own times.

type Json = Record<string, unknown>;

const ENGINES = ["local", "cartesia", "elevenlabs"] as const;
const MODES: CaptionsMode[] = ["word-highlight", "karaoke", "line"];
const TRACK_NAME = "Voice";
/** Who says what no character does (`NARRATOR` in voice.rs). */
const NARRATOR = "narrator";
const MAX_PITCH = 4;

export interface VoiceLine {
  text: string;
  speed?: number;
  pauseMs?: number;
  pronunciations?: Record<string, string>;
  /** Asking for another take of the same words. */
  take?: number;
  /** Who says it; the narrator when it's missing. */
  speaker?: string;
  /** The line in stretches, when several speakers share it. */
  parts?: VoicePart[];
  /** Who says what's between quotes, one name for all of them or one each; `parts` comes from it. */
  quote?: string | string[];
}

export interface VoicePart {
  text: string;
  speaker?: string;
}

/** ElevenLabs' settings of a voice, as in its own page; each is the voice's own when missing. */
export interface Tone {
  stability?: number;
  similarity?: number;
  style?: number;
  speakerBoost?: boolean;
  cloneStrength?: number;
  /** An audio effect preset: "phone", "old_radio"… */
  filter?: string;
  distance?: number;
}

export interface CastMember {
  /** Whose voice it is; the narration's engine when it's missing. */
  engine?: string;
  model?: string;
  voice?: string;
  speed?: number;
  /** Semitones. */
  pitch?: number;
  tone?: Tone;
}

export type Cast = Record<string, CastMember>;

export interface VoiceRequest {
  lines: VoiceLine[];
  engine: string;
  model?: string;
  voice?: string;
  speed?: number;
  pace?: number;
  language?: string;
  emotion?: string;
  tone?: Tone;
  pronunciations?: Record<string, string>;
  gapMs?: number;
  maxPauseMs?: number;
  turnMs?: number;
  loudness?: number;
  cast?: Cast;
  tracks?: "speakers";
  name?: string;
  preview?: boolean;
  /** The most credits the user agreed to spend this time. */
  maxCredits?: number;
  nonCommercial?: boolean;
}

/** What a narration would cost on the services; asking for it spends nothing. */
export interface VoicePlan {
  services: {
    service: string;
    characters: number;
    credits: number;
    models: { model: string; characters: number; credits: number; price: "account" | "published" | "unknown" }[];
    left: number | null;
    resets: string | null;
    tier: string | null;
  }[];
  credits: number;
  blocked: string[];
  warnings: string[];
}

export interface SpokenLine {
  start: number;
  end: number;
  words: { text: string; start: number; end: number }[];
}

export interface VoiceResult {
  /** Missing in a preview. */
  asset?: Asset;
  path: string;
  engine: string;
  voice: string;
  speed: number;
  durationSecs: number;
  lufs: number;
  peakDb: number;
  /** Words per second. */
  pace: number;
  lines: SpokenLine[];
  /** Words the local voice had to guess how to say. */
  guessed: string[];
  /** The service's times didn't match the text letter by letter. */
  estimated: boolean;
  /** Lines said now; the rest came from the cache. */
  made: number;
  /** Characters sent to the service. */
  characters: number;
  /** About what it took. */
  credits?: number;
  warnings?: string[];
  /** Who is in it. */
  cast?: { speaker: string; engine?: string; voice: string; pitch: number }[];
  /** Each speaker's stretches, with their level. */
  parts?: { speaker: string; line: number; start: number; end: number; lufs: number }[];
  /** With `tracks`, the file of each speaker but the narrator, whose file is `asset`. */
  stems?: { speaker: string; asset: Asset }[];
}

export type VoiceStatus = "approved" | "vetoed" | "unheard";

export interface Narration {
  src: string;
  request: VoiceRequest;
  lines: SpokenLine[];
}

export interface VoiceList {
  connected: string[];
  voices: CatalogVoice[];
  notes: string[];
}

export interface CatalogVoice {
  id: string;
  name: string;
  engine: string;
  gender: string;
  language: string;
  about: string;
  status: VoiceStatus;
  note: string;
  /** Whose it is, for a library voice. */
  owner?: string;
  /** Whether the account's plan can use it; null when that isn't known. */
  usable?: boolean | null;
  whyNot?: string;
}

export const makeVoice = (workspace: string, slug: string, request: VoiceRequest, jobId?: string) =>
  invoke<VoiceResult | { plan: VoicePlan }>("video_voice", { workspace, slug, request, userId: getCurrentUserId(), jobId: jobId ?? null });

/** What a narration file was made from; null when this computer doesn't have it. */
export const recallVoice = (workspace: string, slug: string, src: string) => invoke<Narration | null>("video_voice_recall", { workspace, slug, src });

export const listVoices = (filter: { engine: string; query: string; gender: string; language: string }) =>
  invoke<VoiceList>("video_voice_list", { ...filter, userId: getCurrentUserId() });

export const searchVoiceLibrary = (filter: { query: string; gender: string; language: string }) =>
  invoke<CatalogVoice[]>("video_voice_library", { ...filter, userId: getCurrentUserId() });

export const addLibraryVoice = (voice: string, query: string) => invoke<{ voice: string; name: string }>("video_voice_add", { voice, query, userId: getCurrentUserId() });

export const markVoice = (engine: string, voice: string, status: VoiceStatus, note: string) => invoke<void>("video_voice_mark", { engine, voice, status, note });

const ABBREVIATIONS = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|No|vs|Lt|Col|Gen|Capt|Sgt|Prof|U\.S|[A-Z])\.$/;

/** One sentence per line, without cutting at "Dr. Smith" or "J. Smith". */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    let current = "";
    for (const piece of paragraph.trim().split(/(?<=[.!?…]["'”’)]*)\s+/)) {
      current = current ? `${current} ${piece}` : piece;
      if (ABBREVIATIONS.test(current)) continue;
      if (current.trim()) out.push(current.trim());
      current = "";
    }
    if (current.trim()) out.push(current.trim());
  }
  return out;
}

function num(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new VideoToolError(`${name} must be a number from ${min} to ${max}, got ${JSON.stringify(value)}.`);
  return n;
}

const str = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

function sayings(value: unknown, name: string): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new VideoToolError(`${name} must be {"written": "how to say it"}.`);
  const all = Object.entries(value as Json);
  for (const [k, v] of all) {
    if (typeof v !== "string" || !v.trim()) throw new VideoToolError(`${name}["${k}"] must say how to say it.`);
    if (/\s/.test(k.trim())) throw new VideoToolError(`${name}: "${k}" is several words. Give one entry per word.`);
  }
  return Object.fromEntries(all) as Record<string, string>;
}

/** The line cut at its quotes: each quoted stretch goes to `quote`, the rest to whoever says the line. */
export function splitQuotes(text: string, quote: string | string[], at = "line"): VoicePart[] {
  const parts: VoicePart[] = [];
  let count = 0;
  let from = 0;
  // Straight or curly, opening at a word's start and closing at a word's end.
  for (const m of text.matchAll(/(?<=^|[\s([—–-])["“]([^"”]+)["”][.,!?;:)\]…]*(?=\s|$)/g)) {
    const before = text.slice(from, m.index).trim();
    if (before) parts.push({ text: before });
    const speaker = typeof quote === "string" ? quote : quote[count];
    if (!speaker) throw new VideoToolError(`${at}.quote has ${quote.length} names and the line has more quotes.`);
    parts.push({ text: m[0], speaker });
    count++;
    from = m.index + m[0].length;
  }
  if (!count) throw new VideoToolError(`${at} has quote but nothing between quotes: ${JSON.stringify(text)}.`);
  if (typeof quote !== "string" && quote.length > count) throw new VideoToolError(`${at}.quote has ${quote.length} names and the line has ${count} quotes.`);
  const rest = text.slice(from).trim();
  if (rest) parts.push({ text: rest });
  return parts;
}

const speakerName = (value: unknown): string | undefined => str(value)?.toLowerCase();

function readQuote(value: unknown, at: string): string | string[] | undefined {
  if (value === undefined || value === null) return undefined;
  const names = (Array.isArray(value) ? value : [value]).map(speakerName);
  if (!names.length || names.some((n) => !n)) throw new VideoToolError(`${at}.quote must be a name of cast, or one per quote.`);
  return Array.isArray(value) ? (names as string[]) : names[0];
}

const sameWords = (a: string, b: string) => a.split(/\s+/).join(" ") === b.split(/\s+/).join(" ");

function readLine(raw: unknown, at: string): VoiceLine {
  const o: Json = typeof raw === "string" ? { text: raw } : raw && typeof raw === "object" ? (raw as Json) : {};
  let parts: VoicePart[] | undefined;
  if (o.parts !== undefined && o.parts !== null) {
    if (!Array.isArray(o.parts) || !o.parts.length) throw new VideoToolError(`${at}.parts must be [{text, speaker?}].`);
    parts = o.parts.map((p, i) => {
      const part = (typeof p === "string" ? { text: p } : p ?? {}) as Json;
      const text = str(part.text)?.replace(/\s+/g, " ");
      if (!text) throw new VideoToolError(`${at}.parts[${i}] needs text.`);
      return { text, speaker: speakerName(part.speaker) };
    });
  }
  const joined = parts?.map((p) => p.text).join(" ");
  const text = str(o.text)?.replace(/\s+/g, " ") ?? joined;
  if (!text) throw new VideoToolError(`${at} needs text.`);
  if (joined && !sameWords(joined, text)) throw new VideoToolError(`${at}.parts don't add up to its text.`);
  const quote = readQuote(o.quote, at);
  if (quote && parts) throw new VideoToolError(`${at} takes quote or parts, not both.`);
  return {
    text,
    speed: num(o.speed, `${at}.speed`, 0.5, 2),
    pauseMs: num(o.pause_ms, `${at}.pause_ms`, 0, 10_000),
    pronunciations: sayings(o.pronunciations, `${at}.pronunciations`),
    speaker: speakerName(o.speaker),
    quote,
    parts: quote ? splitQuotes(text, quote, at) : parts,
  };
}

/** The ElevenLabs settings of a call or of a cast member, checked. */
export function readTone(raw: unknown, at: string): Tone | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new VideoToolError(`${at} must be {stability?, similarity?, style?, speaker_boost?, clone_strength?, filter?, distance?}.`);
  const o = raw as Json;
  const filter = str(o.filter);
  if (filter && !/^[A-Za-z0-9_]{1,40}$/.test(filter)) throw new VideoToolError(`${at}.filter is a preset's id, like "phone" or "old_radio".`);
  const tone: Tone = {
    stability: num(o.stability, `${at}.stability`, 0, 1),
    similarity: num(o.similarity, `${at}.similarity`, 0, 1),
    style: num(o.style, `${at}.style`, 0, 1),
    speakerBoost: typeof o.speaker_boost === "boolean" ? o.speaker_boost : undefined,
    cloneStrength: num(o.clone_strength, `${at}.clone_strength`, 0, 1),
    filter,
    distance: num(o.distance, `${at}.distance`, 0, 1),
  };
  const set = Object.fromEntries(Object.entries(tone).filter(([, v]) => v !== undefined)) as Tone;
  return Object.keys(set).length ? set : undefined;
}

export function readCast(raw: unknown): Cast | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new VideoToolError('cast must be {"name": "voice"} or {"name": {voice, speed?, pitch?}}.');
  return Object.fromEntries(
    Object.entries(raw as Json).map(([key, value]) => {
      const name = speakerName(key);
      if (!name || name.length > 40) throw new VideoToolError(`cast has a name that can't be used: ${JSON.stringify(key)}.`);
      const o = (typeof value === "string" ? { voice: value } : value ?? {}) as Json;
      const voice = str(o.voice);
      if (!voice && name !== NARRATOR) throw new VideoToolError(`cast.${name} needs a voice, from the voices tool.`);
      const engine = str(o.engine);
      if (engine && !(ENGINES as readonly string[]).includes(engine)) throw new VideoToolError(`cast.${name}.engine must be one of ${ENGINES.join(", ")}, got "${engine}".`);
      const tone = readTone(o.tone, `cast.${name}.tone`);
      return [name, { engine, model: str(o.model), voice, speed: num(o.speed, `cast.${name}.speed`, 0.5, 2), pitch: num(o.pitch, `cast.${name}.pitch`, -MAX_PITCH, MAX_PITCH), ...(tone ? { tone } : {}) }];
    }),
  );
}

/** Every name that speaks is in the cast. */
function checkSpeakers(lines: VoiceLine[], cast: Cast | undefined): void {
  lines.forEach((l, i) => {
    for (const who of [l.speaker, ...(l.parts ?? []).map((p) => p.speaker)]) {
      if (who && who !== NARRATOR && !cast?.[who]) throw new VideoToolError(`lines[${i}]: "${who}" isn't in cast. Cast: ${Object.keys(cast ?? {}).join(", ") || "nobody"}.`);
    }
  });
}

function readTracks(value: unknown): "speakers" | undefined {
  if (value === undefined || value === null || value === "one") return undefined;
  if (value === "speakers") return "speakers";
  throw new VideoToolError('tracks must be "one" or "speakers".');
}

/** The call of a new narration. */
export function readRequest(input: Json): VoiceRequest {
  const raw = Array.isArray(input.lines) && input.lines.length ? input.lines : str(input.text) ? splitSentences(String(input.text)) : null;
  if (!raw) throw new VideoToolError("Pass lines: one sentence per line (or text, which is split into sentences).");
  const engine = str(input.engine) ?? "local";
  if (!(ENGINES as readonly string[]).includes(engine)) throw new VideoToolError(`engine must be one of ${ENGINES.join(", ")}, got "${engine}".`);
  const lines = raw.map((l, i) => readLine(l, `lines[${i}]`));
  const cast = readCast(input.cast);
  checkSpeakers(lines, cast);
  return {
    lines,
    cast,
    tracks: readTracks(input.tracks),
    turnMs: num(input.turn_ms, "turn_ms", 0, 5000),
    engine,
    model: str(input.model),
    voice: str(input.voice),
    speed: num(input.speed, "speed", 0.5, 2),
    pace: num(input.pace, "pace", 1, 6),
    language: str(input.language),
    emotion: str(input.emotion),
    tone: readTone(input.tone, "tone"),
    pronunciations: sayings(input.pronunciations, "pronunciations"),
    gapMs: num(input.gap_ms, "gap_ms", 0, 5000),
    maxPauseMs: num(input.max_pause_ms, "max_pause_ms", 40, 5000),
    loudness: num(input.loudness, "loudness", -30, -9),
    name: str(input.name),
    preview: input.preview === true,
    ...readSpend(input),
  };
}

function readSpend(input: Json): Pick<VoiceRequest, "maxCredits" | "nonCommercial"> {
  const max = num(input.max_credits, "max_credits", 1, 1e7);
  return { maxCredits: max === undefined ? undefined : Math.floor(max), nonCommercial: input.non_commercial === true };
}

/** What the agent must tell the user before anything is paid. */
const PRICES = { account: "the price the service gives for this account", published: "by the service's public price list", unknown: "its price isn't known" };

export function planText(p: VoicePlan): string {
  const of = (s: VoicePlan["services"][number]) =>
    [
      `${s.service}: ${s.characters} characters, about ${s.credits} credits`,
      s.left === null ? "credits left unknown" : `${s.left} left${s.resets ? ` until ${s.resets}` : ""}`,
      s.tier ? `plan ${s.tier}` : "",
    ]
      .filter(Boolean)
      .join(", ");
  const model = (m: VoicePlan["services"][number]["models"][number]) =>
    m.price === "unknown" ? `Model ${m.model}: ${m.characters} characters; ${PRICES.unknown}.` : `Model ${m.model}: ${m.characters} characters, about ${m.credits} credits (${PRICES[m.price]}).`;
  return [
    "Nothing was made or spent yet.",
    ...p.services.flatMap((s) => [of(s), ...s.models.map(model)]),
    ...p.blocked.map((b) => `It can't be made: ${b}`),
    ...p.warnings,
    p.blocked.length
      ? "Tell the user why and let them choose. Don't switch to another voice on your own: it would change the channel's voice."
      : `Tell the user the cost and these notes. Once they say yes, call voice again with the same input and max_credits: ${p.credits}. Lines already made are never paid twice.`,
  ].join("\n");
}

/** The kept request with the lines to redo changed. Line numbers start at 1. */
export function redoRequest(kept: VoiceRequest, raw: unknown, newCast?: Cast, spend?: Pick<VoiceRequest, "maxCredits" | "nonCommercial">): { request: VoiceRequest; lines: number[] } {
  if (raw === undefined && newCast) raw = [];
  if (!Array.isArray(raw) || (raw.length === 0 && !newCast)) throw new VideoToolError("redo must be [{line, text?, speed?, pause_ms?, pronunciations?, speaker?, quote?, parts?}].");
  const cast = newCast ? { ...kept.cast, ...newCast } : kept.cast;
  const lines = kept.lines.map((l) => ({ ...l }));
  const done = raw.map((item, i) => {
    const at = `redo[${i}]`;
    const o = (item && typeof item === "object" ? item : {}) as Json;
    const n = Number(o.line);
    if (!Number.isInteger(n) || n < 1 || n > lines.length) throw new VideoToolError(`${at}.line must be from 1 to ${lines.length}, got ${JSON.stringify(o.line)}.`);
    const now = lines[n - 1];
    const patch = readLine({ ...o, text: o.text ?? (o.parts ? undefined : now.text) }, at);
    const split = "quote" in o || "parts" in o;
    // A new text is cut at its quotes as the old one was, unless it has none now.
    const quote = split ? patch.quote : now.quote && /["“]/.test(patch.text) ? now.quote : undefined;
    const parts = split ? patch.parts : quote ? splitQuotes(patch.text, quote, at) : patch.text === now.text ? now.parts : undefined;
    if (!split && now.parts?.length && !now.quote && patch.text !== now.text) throw new VideoToolError(`${at}: line ${n} has parts, so pass its new parts (or quote).`);
    const next: VoiceLine = {
      ...now,
      text: patch.text,
      speed: patch.speed ?? now.speed,
      pauseMs: patch.pauseMs ?? now.pauseMs,
      pronunciations: patch.pronunciations ? { ...now.pronunciations, ...patch.pronunciations } : now.pronunciations,
      speaker: patch.speaker ?? now.speaker,
      quote,
      parts,
    };
    // A pause is mixed, not said: changing only that one mustn't pay for a new take.
    const spoken = (l: VoiceLine) => JSON.stringify([l.text, l.speed ?? null, l.pronunciations ?? {}, l.speaker ?? null, l.parts ?? []]);
    if (spoken(next) === spoken(now) && patch.pauseMs === undefined) {
      if (kept.engine === "local" && newCast) return n;
      if (kept.engine === "local") throw new VideoToolError(`The local voice always says line ${n} the same way: change its text, speed or pronunciations.`);
      next.take = (now.take ?? 0) + 1;
    }
    lines[n - 1] = next;
    return n;
  });
  checkSpeakers(lines, cast);
  // The narrator's voice is the cast's when it has one.
  const voice = newCast?.[NARRATOR]?.voice ?? kept.voice;
  return { request: { ...kept, voice, cast, pace: undefined, preview: false, name: undefined, ...spend, lines }, lines: done };
}

export interface CaptionsOptions {
  words: number;
  mode?: CaptionsMode;
  style?: Partial<TextStyle>;
  y?: number;
}

export function readCaptions(raw: unknown, comp: Composition): CaptionsOptions | null {
  if (raw === undefined || raw === null || raw === false) return null;
  const o = (typeof raw === "object" ? raw : {}) as Json;
  const words = num(o.words, "captions.words", 1, 3) ?? 2;
  if (!Number.isInteger(words)) throw new VideoToolError("captions.words must be 1, 2 or 3.");
  if (o.mode !== undefined && !MODES.includes(o.mode as CaptionsMode)) throw new VideoToolError(`captions.mode must be one of ${MODES.join(", ")}.`);
  if (o.style !== undefined && (!o.style || typeof o.style !== "object")) throw new VideoToolError("captions.style must be a text style, like {fontSize: 90}.");
  return { words, mode: o.mode as CaptionsMode | undefined, style: o.style as Partial<TextStyle> | undefined, y: num(o.y, "captions.y", 0, comp.height) };
}

const captionsId = (clipId: string) => `${clipId}-captions`;

/** The narration's words as captions of `clip`, which may be trimmed. */
function captionsOf(clip: AudioClip, lines: SpokenLine[], fps: number) {
  const skip = (clip.trimStart / fps) * 1000;
  const end = (clip.durationInFrames / fps) * 1000;
  const words = lines
    .flatMap((l) => l.words)
    .map((w) => ({ text: w.text, startMs: w.start * 1000 - skip, endMs: w.end * 1000 - skip }))
    .filter((w) => w.startMs >= -1 && w.startMs < end)
    // A sign on its own ("—") joins the word before it.
    .reduce<{ text: string; startMs: number; endMs: number }[]>((all, w) => {
      const last = all[all.length - 1];
      if (last && !/[\p{L}\p{N}]/u.test(w.text)) last.text += ` ${w.text}`;
      else all.push({ ...w, startMs: Math.max(0, w.startMs) });
      return all;
    }, []);
  return toCaptions(words);
}

/** Adds the captions of a voice clip, or lays the ones it has out again. */
export function placeCaptions(tl: Timeline, compId: string, clipId: string, lines: SpokenLine[], options: CaptionsOptions | null): Timeline {
  const comp = edits.requireComp(tl, compId);
  const clip = edits.requireClip(comp, clipId).clip as AudioClip;
  const id = captionsId(clipId);
  const old = locateClip(comp, id)?.clip as CaptionsClip | undefined;
  if (!old && !options) return tl;
  const captions = captionsOf(clip, lines, comp.fps);
  if (!captions.length) throw new VideoToolError(`There are no words in what "${clipId}" plays.`);
  const fresh = buildCaptionsClip(clip, comp, captions, options?.mode ?? old?.mode);
  const base = old ? { ...old, captions, from: clip.from, durationInFrames: clip.durationInFrames } : { ...fresh, id };
  const next: CaptionsClip = {
    ...base,
    mode: options?.mode ?? base.mode,
    maxWords: options?.words ?? base.maxWords,
    style: { ...base.style, ...options?.style },
    ...(options?.y === undefined ? {} : { transform: { x: Math.round(comp.width / 2), scale: 1, rotation: 0, ...base.transform, y: options.y } }),
  };
  if (!old) return insertCaptionsClip(tl, compId, next);
  return edits.updateClip(tl, compId, { clip_id: id, patch: { from: next.from, durationInFrames: next.durationInFrames, captions, mode: next.mode, maxWords: next.maxWords, style: next.style, transform: next.transform } }).timeline;
}

const overlaps = (a: Clip, from: number, end: number) => a.from < end && from < a.from + a.durationInFrames;

const stemId = (clipId: string, speaker: string) => `${clipId}-by-${speaker.replace(/[^\p{L}\p{N}]+/gu, "-")}`;

const withAsset = (tl: Timeline, asset: Asset): Timeline => (tl.assets.some((a) => a.id === asset.id) ? tl : { ...tl, assets: [...tl.assets, asset] });

/** Puts each character's file on a track of its own, in step with the narrator's clip. */
function placeStems(tl: Timeline, compId: string, clipId: string, made: VoiceResult, playhead: number): Timeline {
  let doc = tl;
  const comp = edits.requireComp(tl, compId);
  const main = edits.requireClip(comp, clipId).clip as AudioClip;
  const stems = made.stems ?? [];
  const keep = new Set(stems.map((s) => stemId(clipId, s.speaker)));
  const gone = comp.tracks.flatMap((t) => t.clips.filter((c) => c.type === "audio" && c.id.startsWith(`${clipId}-by-`) && !keep.has(c.id)).map((c) => c.id));
  if (gone.length) doc = edits.deleteClips(doc, compId, { clip_ids: gone }).timeline;
  for (const { speaker, asset } of stems) {
    doc = withAsset(doc, asset);
    const now = edits.requireComp(doc, compId);
    const id = stemId(clipId, speaker);
    const place = { assetId: asset.id, from: main.from, durationInFrames: main.durationInFrames, trimStart: main.trimStart };
    if (locateClip(now, id)) {
      doc = edits.updateClip(doc, compId, { clip_id: id, patch: place }).timeline;
      continue;
    }
    const name = `${TRACK_NAME} · ${speaker}`;
    const free = now.tracks.find((t) => t.kind === "audio" && t.name === name && !t.locked && !t.clips.some((c) => overlaps(c, place.from, place.from + place.durationInFrames)));
    const track = free ? { id: free.id } : { id: newId("track"), name, kind: "audio" };
    doc = edits.applyEdits(doc, compId, { tracks: [{ ...track, clips: [{ id, type: "audio", name: asset.name, ...place }] }] }, playhead).timeline;
  }
  return doc;
}

/** Puts a new narration on a "Voice" track, with its captions. */
export function placeVoice(tl: Timeline, compId: string, made: VoiceResult, input: { from?: unknown; track_id?: unknown }, captions: CaptionsOptions | null, playhead: number): EditResult {
  const asset = made.asset;
  if (!asset) throw new VideoToolError("The narration has no file.");
  const comp = edits.requireComp(tl, compId);
  const from = Math.round(num(input.from, "from", 0, 1e7) ?? 0);
  const durationInFrames = framesOf(made, asset, comp);
  const doc = withAsset(tl, asset);
  const id = newId("voice");
  const free = input.track_id === undefined ? comp.tracks.find((t) => t.kind === "audio" && t.name === TRACK_NAME && !t.locked && !t.clips.some((c) => overlaps(c, from, from + durationInFrames))) : undefined;
  const trackId = input.track_id === undefined ? (free?.id ?? newId("track")) : String(input.track_id);
  const isNew = input.track_id === undefined && !free;
  const r = edits.applyEdits(
    doc,
    compId,
    { tracks: [{ id: trackId, ...(isNew ? { name: TRACK_NAME, kind: "audio" } : {}), clips: [{ id, type: "audio", name: asset.name, assetId: asset.id, from, durationInFrames, trimStart: 0 }] }] },
    playhead,
  );
  const timeline = placeCaptions(placeStems(r.timeline, compId, id, made, playhead), compId, id, made.lines, captions);
  const clip = edits.requireClip(edits.requireComp(timeline, compId), id).clip as AudioClip;
  return {
    timeline,
    clipIds: captions ? [id, captionsId(id)] : [id],
    select: [id],
    message: [`Added voice clip ${id} (asset ${asset.id}, ${asset.src})${captions ? ` and its captions ${captionsId(id)}` : ""}: ${summary(made)}.`, cost(made), linesText(made.lines, clip, comp.fps), wordsText(made.lines)].filter(Boolean).join("\n"),
  };
}

/** Swaps a narration for its new version, in place, with its captions. */
export function replaceVoice(tl: Timeline, compId: string, clipId: string, before: Narration, made: VoiceResult, redone: number[], captions: CaptionsOptions | null, playhead = 0): EditResult {
  const asset = made.asset;
  if (!asset) throw new VideoToolError("The narration has no file.");
  const comp = edits.requireComp(tl, compId);
  const old = edits.requireClip(comp, clipId).clip as AudioClip;
  const doc = withAsset(tl, asset);
  const total = framesOf(made, asset, comp);
  if (old.trimStart >= total) throw new VideoToolError(`"${clipId}" skips ${old.trimStart} frames at the start, more than the new narration has.`);
  const patch = { assetId: asset.id, durationInFrames: total - old.trimStart };
  const updated = edits.updateClip(doc, compId, { clip_id: clipId, patch });
  const timeline = placeCaptions(placeStems(updated.timeline, compId, clipId, made, playhead), compId, clipId, made.lines, captions);
  const clip = edits.requireClip(edits.requireComp(timeline, compId), clipId).clip as AudioClip;
  const moved = made.lines
    .map((l, i) => ({ n: i + 1, by: before.lines[i] ? Math.round(l.start * comp.fps) - Math.round(before.lines[i].start * comp.fps) : 0 }))
    .filter((m) => m.by !== 0);
  const hasCaptions = !!locateClip(edits.requireComp(timeline, compId), captionsId(clipId));
  return {
    timeline,
    clipIds: hasCaptions ? [clipId, captionsId(clipId)] : [clipId],
    select: [clipId],
    message: [
      `Redid ${redone.length ? `line ${redone.join(", ")}` : "the lines of the changed voices"} of "${clipId}" (now asset ${asset.id}, ${asset.src})${hasCaptions ? " and its captions" : ""}: ${summary(made)}.`,
      cost(made),
      moved.length ? `Lines that start at another frame, so what was placed on them must move: ${moved.map((m) => `${m.n} (${m.by > 0 ? "+" : ""}${m.by})`).join(", ")}.` : "No other line moved.",
      linesText(made.lines, clip, comp.fps),
      wordsText(made.lines.map((l, i) => (redone.includes(i + 1) ? l : { ...l, words: [] }))),
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

function framesOf(made: VoiceResult, asset: Asset, comp: Composition): number {
  return Math.max(1, Math.min(Math.ceil(made.durationSecs * comp.fps), assetFramesInComp(asset, comp.fps)));
}

function summary(m: VoiceResult): string {
  return `${m.lines.length} lines, ${m.durationSecs.toFixed(2)} s, ${m.pace} words/s at speed ${m.speed}, ${m.lufs} LUFS, peak ${m.peakDb} dB, ${m.engine} ${m.cast && m.cast.length > 1 ? `voices ${m.cast.map((c) => `${c.speaker} ${c.engine && c.engine !== "local" ? `${c.engine} ` : ""}${c.voice}${c.pitch ? ` (${c.pitch > 0 ? "+" : ""}${c.pitch} semitones)` : ""}`).join(", ")}` : `voice ${m.voice}`}`;
}

function cost(m: VoiceResult): string {
  const total = m.parts?.length ?? m.lines.length;
  const kept = total - m.made;
  return [
    m.characters > 0 ? `Sent ${m.characters} characters to the voice service, about ${m.credits ?? m.characters} credits${kept > 0 ? `; ${kept} of ${total} pieces came from the cache` : ""}.` : m.engine === "local" ? "" : "Everything came from the cache: nothing was paid.",
    ...(m.warnings ?? []),
    m.guessed.length ? `Not in the dictionary, so said by spelling rules (fix with pronunciations if wrong): ${m.guessed.join(", ")}.` : "",
    levels(m),
    m.estimated ? "Some word times are estimated: the service read the text differently from how it's written. Check the sync there." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Each speaker's level, so an uneven cast is noticed without hearing it. */
function levels(m: VoiceResult): string {
  if (!m.parts || !m.cast || m.cast.length < 2) return "";
  const of = (speaker: string) => {
    const mine = m.parts!.filter((p) => p.speaker === speaker && p.end - p.start >= 0.4);
    const secs = mine.reduce((n, p) => n + p.end - p.start, 0);
    return secs ? `${speaker} ${(mine.reduce((n, p) => n + p.lufs * (p.end - p.start), 0) / secs).toFixed(1)}` : `${speaker} too short to measure`;
  };
  return `Level of each speaker in LUFS: ${m.cast.map((c) => of(c.speaker)).join(", ")}.${m.stems?.length ? ` One track each: ${m.stems.map((s) => s.speaker).join(", ")}.` : ""}`;
}

function linesText(lines: SpokenLine[], clip: Pick<AudioClip, "from" | "trimStart">, fps: number): string {
  const frame = (secs: number) => clip.from + Math.round(secs * fps) - clip.trimStart;
  return [`Lines (composition frames at ${fps} fps):`, ...lines.map((l, i) => `${i + 1}. ${frame(l.start)}–${frame(l.end)} (${l.start.toFixed(2)}–${l.end.toFixed(2)} s) ${l.words.map((w) => w.text).join(" ")}`)].join("\n");
}

function wordsText(lines: SpokenLine[]): string {
  const all = lines.map((l, i) => (l.words.length ? `${i + 1}: ${l.words.map((w) => `${w.start.toFixed(2)} ${w.text}`).join(", ")}` : "")).filter(Boolean);
  return all.length ? `Words (line: start in seconds from the narration's start):\n${all.join("\n")}` : "";
}

/** What videoTools.ts lends: passed in, so this file doesn't import it back. */
export interface VoiceToolDeps {
  targetFor(ctx: VideoCallContext): Promise<VideoTarget>;
  compOf(t: VideoTarget): Composition;
  ensureRuntime(toolCallId?: string): Promise<void>;
  withJob<T>(ctx: VideoCallContext, run: (jobId: string) => Promise<T>): Promise<T>;
  edit(ctx: VideoCallContext, fn: (tl: Timeline, compId: string, target: VideoTarget) => EditResult): Promise<VideoToolResult>;
}

const schema = (properties: Json, required?: string[]): VideoToolDef["inputSchema"] => ({ type: "object", properties, ...(required ? { required } : {}), additionalProperties: false });

const TONE = { type: "object", description: "ElevenLabs only, each the voice's own when missing.", properties: { stability: { type: "number", description: "0 to 1: low is more expressive and varied, high steadier." }, similarity: { type: "number", description: "0 to 1: how close to the original voice." }, style: { type: "number", description: "0 to 1: exaggerates the voice's style. Not on v4." }, speaker_boost: { type: "boolean", description: "Not on v4." }, clone_strength: { type: "number", description: "0 to 1, v4 with a professional clone only." }, filter: { type: "string", description: "Audio effect preset: \"phone\", \"old_radio\"…" }, distance: { type: "number", description: "0 to 1: farther from the microphone." } } };

const LINE = {
  text: { type: "string" },
  speed: { type: "number" },
  pause_ms: { type: "number", description: "Silence after it, instead of gap_ms." },
  speaker: { type: "string", description: "Who in cast says it, instead of the narrator." },
  quote: { description: "Who in cast says what's between quotes in it; the narrator says the rest. A name, or one per quote.", anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
  parts: { type: "array", description: "Instead of text, to share a line any other way.", items: { type: "object", properties: { text: { type: "string" }, speaker: { type: "string" } }, required: ["text"] } },
  pronunciations: { type: "object", additionalProperties: { type: "string" } },
};

async function narrationOf(t: VideoTarget, comp: Composition, clipId: unknown): Promise<{ clip: AudioClip; narration: Narration }> {
  const clip = edits.requireClip(comp, clipId).clip;
  const asset = clip.type === "audio" ? t.timeline().assets.find((a) => a.id === clip.assetId) : undefined;
  const narration = asset ? await recallVoice(t.workspace, t.slug, asset.src) : null;
  if (!narration) throw new VideoToolError(`"${clip.id}" isn't a narration this computer made with voice, so its lines aren't known here. Make the narration again with lines, or use captions to transcribe the clip.`);
  return { clip: clip as AudioClip, narration };
}

export function voiceTools(deps: VoiceToolDeps): VideoToolDef[] {
  return [
    {
      name: "voice",
      description:
        "Narrates a text with a generated voice: one leveled file on a Voice track, with every line's frames and every word's time, and captions made from those times (no transcription). engine \"local\" (default) is free, needs no account and speaks English; \"cartesia\" and \"elevenlabs\" use the user's own key and credits, and first answer with the cost: nothing is spent until you pass max_credits with the user's yes. A cast can mix them. New narration: lines. Fix lines of one: clip_id and redo; another voice for a character: clip_id and cast. Several voices: cast, and speaker, quote or parts in the lines. Captions for one already there: clip_id and captions. preview makes a file to listen to and leaves the timeline alone. ElevenLabs' v4 (eleven_v4, the most natural) and v3 take audio tags in the text, like [laughs], [whispers], [sighs], [excited] or [sarcastic]: said as a way of speaking, never shown in the captions, and left out for the other models. tone sets ElevenLabs' stability, similarity, style and an audio filter. Never imitate a real person's voice.",
      inputSchema: schema({
        lines: { type: "array", description: "One sentence per line.", items: { anyOf: [{ type: "string" }, { type: "object", properties: LINE }] } },
        text: { type: "string", description: "Instead of lines: split into sentences." },
        engine: { type: "string", enum: [...ENGINES] },
        voice: { type: "string", description: "The narrator's: id or name, from voices. am_fenrir by default on local." },
        cast: {
          type: "object",
          description: "{\"elsie\": {\"voice\": \"bf_emma\"}}: the characters, for speaker, quote and parts. \"narrator\" sets the narrator's.",
          additionalProperties: { anyOf: [{ type: "string" }, { type: "object", properties: { voice: { type: "string" }, engine: { type: "string", enum: [...ENGINES], description: "The narration's by default; a local voice's id is local." }, model: { type: "string" }, speed: { type: "number", description: "Its own; it follows the narrator's pace without it." }, pitch: { type: "number", description: "Semitones, -4 to 4. Over 2 it sounds unnatural." }, tone: TONE } }] },
        },
        tracks: { type: "string", enum: ["one", "speakers"], description: "speakers: one track per character." },
        turn_ms: { type: "number", description: "Least silence when another voice starts, 160 by default." },
        speed: { type: "number", description: "1 by default, the same pace for every local voice. local 0.5 to 2, cartesia 0.6 to 1.5, elevenlabs 0.7 to 1.2." },
        pace: { type: "number", description: "Target words per second instead of speed, local only. 3.7 for a fast short." },
        language: { type: "string", description: "\"en\" by default." },
        model: { type: "string", description: "The service's model." },
        emotion: { type: "string", description: "Cartesia: \"excited\", \"curious\"…" },
        tone: TONE,
        pronunciations: { type: "object", additionalProperties: { type: "string" }, description: "{\"Kelce\": \"kelsee\"}: how to say a word. Captions keep it as written." },
        gap_ms: { type: "number", description: "Silence between lines, 90 by default." },
        max_pause_ms: { type: "number", description: "Longer pauses inside a line are cut to this, 200 by default." },
        loudness: { type: "number", description: "LUFS, -16 by default." },
        captions: {
          type: "object",
          properties: { words: { type: "number", description: "1 to 3 at once, 2 by default." }, mode: { type: "string", enum: MODES }, style: { type: "object", description: "Text style fields, as in the schema." }, y: { type: "number" } },
        },
        from: { type: "number", description: "Frame it starts at, 0 by default." },
        track_id: { type: "string" },
        name: { type: "string" },
        preview: { type: "boolean" },
        max_credits: { type: "number", description: "Paid engines only: the most credits the user said yes to, for this call. Without it you get the cost and nothing is made or spent." },
        non_commercial: { type: "boolean", description: "The user said the video won't earn money." },
        clip_id: { type: "string", description: "A narration already on the timeline." },
        redo: {
          type: "array",
          description: "Lines of clip_id to say again. A service gives a new take; the local voice needs a change.",
          items: { type: "object", properties: { line: { type: "number", description: "From 1." }, ...LINE }, required: ["line"] },
        },
      }),
      readOnly: false,
      run: async (input, ctx) => {
        const t = await deps.targetFor(ctx);
        const comp = deps.compOf(t);
        const captions = readCaptions(input.captions, comp);
        if (input.clip_id !== undefined) {
          if (input.lines !== undefined || input.text !== undefined) throw new VideoToolError("clip_id is for redo or captions. For a new narration, pass lines without it.");
          const cast = readCast(input.cast);
          if (input.redo === undefined && !cast && !captions) throw new VideoToolError("With clip_id, pass redo (lines to say again), cast (other voices) or captions.");
          const { clip, narration } = await narrationOf(t, comp, input.clip_id);
          if (input.redo === undefined && !cast) {
            return deps.edit(ctx, (tl, c) => {
              const timeline = placeCaptions(tl, c, clip.id, narration.lines, captions);
              const id = captionsId(clip.id);
              return { timeline, clipIds: [id], select: [id], message: `Captions "${id}" are on "${clip.id}", from the voice's own times.` };
            });
          }
          const { request, lines } = redoRequest(narration.request, input.redo, cast, readSpend(input));
          await deps.ensureRuntime(ctx.toolCallId);
          const made = await deps.withJob(ctx, (jobId) => makeVoice(t.workspace, t.slug, request, jobId));
          if ("plan" in made) return { text: planText(made.plan) };
          return deps.edit(ctx, (tl, c, target) => replaceVoice(tl, c, clip.id, narration, made, lines, captions, target.playhead()));
        }
        if (input.redo !== undefined) throw new VideoToolError("redo needs clip_id: the narration to fix.");
        const request = readRequest(input);
        await deps.ensureRuntime(ctx.toolCallId);
        const made = await deps.withJob(ctx, (jobId) => makeVoice(t.workspace, t.slug, request, jobId));
        if ("plan" in made) return { text: planText(made.plan) };
        if (request.preview) return { text: [`Preview to listen to, not on the timeline: ${made.path}`, `${summary(made)}.`, cost(made)].filter(Boolean).join("\n") };
        return deps.edit(ctx, (tl, c, target) => placeVoice(tl, c, made, input, captions, target.playhead()));
      },
    },
    {
      name: "voices",
      description: "The catalog: the voices the voice tool can use, with accent, measured pitch, the user's verdict on each, whether the account's plan can use it, and which services have a key saved. Offer approved voices first and never a vetoed one. Costs nothing.",
      inputSchema: schema({ engine: { type: "string", enum: [...ENGINES] }, query: { type: "string" }, gender: { type: "string", enum: ["male", "female"] }, language: { type: "string", description: "Code, like \"en\"." }, library: { type: "boolean", description: "Search ElevenLabs' public library instead (needs its key), by the voice's name or how it's described: the 5 best, the exact name and the same language first." } }),
      readOnly: true,
      run: async (input) => {
        if (input.library === true) {
          const found = await searchVoiceLibrary({ query: str(input.query) ?? "", gender: str(input.gender) ?? "", language: str(input.language) ?? "" });
          const rows = found.map((v) => `elevenlabs ${v.id} "${v.name}": ${[v.gender, v.language, v.about].filter(Boolean).join(", ").slice(0, 260)} · https://elevenlabs.io/app/voice-lab/share/${v.owner}/${v.id}${v.usable === false ? ` · NOT usable now: ${v.whyNot}` : ""}`);
          return { text: rows.length ? `${rows.join("\n")}\nTo use one, the user first has it added to their account: voice_add with its link, only if they ask.` : "No library voice matches." };
        }
        const r = await listVoices({ engine: str(input.engine) ?? "", query: str(input.query) ?? "", gender: str(input.gender) ?? "", language: str(input.language) ?? "" });
        const shown = r.voices.filter((v) => v.status !== "vetoed");
        const order = { approved: 0, unheard: 1, vetoed: 2 };
        // What the plan can't use goes last, whatever the user thinks of it.
        shown.sort((a, b) => Number(a.usable === false) - Number(b.usable === false) || order[a.status] - order[b.status]);
        const vetoed = r.voices.filter((v) => v.status === "vetoed").map((v) => v.id);
        const missing = ENGINES.filter((e) => e !== "local" && !r.connected.includes(e));
        return {
          text: [
            ...shown.map((v) => `[${v.status === "approved" ? "approved by the user" : "not heard by the user"}${v.note ? `: ${v.note}` : ""}] ${v.engine} ${v.id}${v.name && v.name !== v.id ? ` "${v.name}"` : ""}: ${[v.gender, v.language, v.about].filter(Boolean).join(", ").slice(0, 160)}${v.usable === false ? ` · NOT usable with the account's plan: ${v.whyNot}` : v.usable ? " · usable with the account's plan" : ""}`),
            shown.length ? "" : "No voices match.",
            vetoed.length ? `The user doesn't want: ${vetoed.join(", ")}.` : "",
            ...r.notes,
            missing.length ? `No key saved for: ${missing.join(", ")}. The user can add one in Settings; local needs none.` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        };
      },
    },
    {
      name: "voice_add",
      description: "Adds a voice of ElevenLabs' library to the user's own voices in their account, to use it with voice. Only when the user asks for that voice. It spends no credits, but takes one of the plan's voice slots. Answers with the id to use.",
      inputSchema: schema({ voice: { type: "string", description: "Its link or id, from voices with library: true or pasted by the user." }, query: { type: "string", description: "The voice's name, when the link doesn't say whose it is." } }, ["voice"]),
      readOnly: false,
      run: async (input) => {
        const voice = str(input.voice);
        if (!voice) throw new VideoToolError("Pass voice: the link or id of the voice.");
        const r = await addLibraryVoice(voice, str(input.query) ?? "");
        return { text: `"${r.name}" is in the user's ElevenLabs voices. Use it with engine "elevenlabs" and voice "${r.voice}".` };
      },
    },
    {
      name: "voice_mark",
      description: "Keeps what the user said about a voice they heard, in every project: approved, vetoed (it isn't offered or used again) or unheard (forgets it). Only what they told you, never your own opinion.",
      inputSchema: schema({ voice: { type: "string" }, status: { type: "string", enum: ["approved", "vetoed", "unheard"] }, note: { type: "string", description: "What for, in their words: \"narrator\", \"characters only\"." }, engine: { type: "string", enum: [...ENGINES] } }, ["voice", "status"]),
      readOnly: false,
      run: async (input) => {
        const voice = str(input.voice);
        const status = input.status as VoiceStatus;
        if (!voice || !["approved", "vetoed", "unheard"].includes(status)) throw new VideoToolError("Pass voice and status: approved, vetoed or unheard.");
        await markVoice(str(input.engine) ?? "local", voice, status, str(input.note) ?? "");
        return { text: `${voice} is ${status}.` };
      },
    },
  ];
}
