import type { CaptionsClip, Composition, Timeline } from "./timelineSchema";
import { clipEnd } from "./timelineSchema";
import { cutRanges, FILLER_WORDS, norm, normalizeRanges, type FrameRange } from "./cutRanges";

/** The composition's speech as one text: the words of its captions, which the Transcript tab
 *  and the agent's `transcript` / `cut_by_transcript` tools cut by index. Both go through the
 *  functions here, so the same words give the same cut. */

export interface TranscriptWord {
  /** Position in the transcript, from 0. */
  index: number;
  text: string;
  /** Composition time, in ms. */
  startMs: number;
  endMs: number;
  clipId: string;
}

export interface Transcript {
  trackId: string;
  clipIds: string[];
  words: TranscriptWord[];
}

/** Inclusive range of word indexes. */
export type WordRange = [number, number];

/** Words kept on each side of a cut so their sound isn't clipped, unless that eats into the
 *  neighbouring word. */
export const DEFAULT_WORD_PADDING_MS = 40;

/**
 * The transcript of one captions track: `trackId`'s, or the first track (in the composition's
 * order) that has a captions clip. A cut splits a captions clip in two, so the words come from
 * every captions clip on the track, in time order; words trimmed off a clip's end are left out.
 */
export function transcriptOf(comp: Composition, trackId?: string): Transcript | null {
  const track = trackId !== undefined ? comp.tracks.find((t) => t.id === trackId) : comp.tracks.find((t) => t.clips.some((c) => c.type === "captions"));
  if (!track) return null;
  const clips = track.clips.filter((c): c is CaptionsClip => c.type === "captions").sort((a, b) => a.from - b.from);
  if (clips.length === 0) return null;
  const words: TranscriptWord[] = [];
  for (const clip of clips) {
    const base = (clip.from * 1000) / comp.fps;
    const endMs = (clipEnd(clip) * 1000) / comp.fps;
    for (const c of clip.captions) {
      const text = c.text.trim();
      const startMs = base + c.startMs;
      if (!text || startMs >= endMs) continue;
      words.push({ index: words.length, text, startMs, endMs: Math.min(endMs, base + c.endMs), clipId: clip.id });
    }
  }
  return { trackId: track.id, clipIds: clips.map((c) => c.id), words };
}

/** Paragraphs as inclusive word ranges: a new one after a pause of `pauseMs` or more, or after a
 *  sentence ends once the paragraph has `maxWords` words. */
export function transcriptParagraphs(words: TranscriptWord[], pauseMs = 800, maxWords = 40): WordRange[] {
  const out: WordRange[] = [];
  let start = 0;
  for (let i = 1; i <= words.length; i++) {
    const prev = words[i - 1];
    const brk = i === words.length || words[i].startMs - prev.endMs >= pauseMs || (i - start >= maxWords && /[.?!…]["»”)]*$/.test(prev.text));
    if (brk) {
      out.push([start, i - 1]);
      start = i;
    }
  }
  return out;
}

/** Clamped, sorted, merged word ranges that exist in `words`. */
export function normalizeWordRanges(words: TranscriptWord[], ranges: WordRange[]): WordRange[] {
  const n = words.length;
  const list = ranges
    .map(([a, b]) => [Math.round(Math.min(a, b)), Math.round(Math.max(a, b))] as WordRange)
    .map(([a, b]) => [Math.max(0, a), Math.min(n - 1, b)] as WordRange)
    .filter(([a, b]) => b >= a)
    .sort((x, y) => x[0] - y[0]);
  const out: WordRange[] = [];
  for (const r of list) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

/**
 * The composition frames that cutting `ranges` of words removes: from the first word's start to
 * the last word's end, widened by `paddingMs` but never into the word before or after.
 */
export function wordRangesToFrames(words: TranscriptWord[], ranges: WordRange[], fps: number, paddingMs = DEFAULT_WORD_PADDING_MS): FrameRange[] {
  return normalizeRanges(
    normalizeWordRanges(words, ranges).map(([a, b]) => {
      const first = words[a];
      const last = words[b];
      const prev = words[a - 1];
      const next = words[b + 1];
      const startMs = Math.min(first.startMs, Math.max(first.startMs - paddingMs, prev?.endMs ?? 0));
      const endMs = Math.max(last.endMs, Math.min(last.endMs + paddingMs, next?.startMs ?? Infinity));
      return [Math.floor((startMs * fps) / 1000), Math.ceil((endMs * fps) / 1000)] as FrameRange;
    }),
  );
}

/** Where each phrase is said, as word ranges, matched ignoring case, accents and punctuation. */
export function phraseWordRanges(words: TranscriptWord[], phrases: string[], { firstOnly = false } = {}): { phrase: string; range: WordRange }[] {
  const said = words.map((w) => norm(w.text));
  const out: { phrase: string; range: WordRange }[] = [];
  for (const phrase of phrases) {
    const target = phrase.split(/\s+/).map(norm).filter(Boolean);
    if (target.length === 0) continue;
    for (let i = 0; i + target.length <= said.length; i++) {
      if (!target.every((t, k) => said[i + k] === t)) continue;
      out.push({ phrase, range: [i, i + target.length - 1] });
      if (firstOnly) break;
      i += target.length - 1;
    }
  }
  return out.sort((a, b) => a.range[0] - b.range[0]);
}

/** The filler words ("um", "eh"…) of the transcript, one range each. */
export function fillerWordRanges(words: TranscriptWord[]): WordRange[] {
  return phraseWordRanges(words, FILLER_WORDS).map((h) => h.range);
}

export interface WordCut {
  timeline: Timeline;
  /** Word ranges actually cut. */
  ranges: WordRange[];
  frames: FrameRange[];
  removedFrames: number;
  words: number;
}

/** `tl` with the words of `ranges` cut out of every unlocked track. */
export function cutTranscriptWords(tl: Timeline, compId: string, transcript: Transcript, ranges: WordRange[], paddingMs = DEFAULT_WORD_PADDING_MS): WordCut {
  const comp = tl.compositions.find((c) => c.id === compId);
  const list = normalizeWordRanges(transcript.words, ranges);
  if (!comp || list.length === 0) return { timeline: tl, ranges: [], frames: [], removedFrames: 0, words: 0 };
  const frames = wordRangesToFrames(transcript.words, list, comp.fps, paddingMs);
  const { timeline, removedFrames } = cutRanges(tl, compId, frames);
  return { timeline, ranges: list, frames, removedFrames, words: list.reduce((n, [a, b]) => n + b - a + 1, 0) };
}

/** The words of `ranges` as text, for messages. */
export function wordRangesText(words: TranscriptWord[], ranges: WordRange[]): string[] {
  return ranges.map(([a, b]) => words.slice(a, b + 1).map((w) => w.text).join(" "));
}

/** m:ss of a composition time. */
export function formatTranscriptTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The transcript as the agent reads it: one paragraph per line, each word after its index. */
export function transcriptListing(t: Transcript, from = 0, to = t.words.length - 1): string {
  return transcriptParagraphs(t.words)
    .filter(([a, b]) => b >= from && a <= to)
    .map(([a, b]) => {
      const s = Math.max(a, from);
      const e = Math.min(b, to);
      return `${formatTranscriptTime(t.words[s].startMs)} ${t.words.slice(s, e + 1).map((w) => `[${w.index}]${w.text}`).join(" ")}`;
    })
    .join("\n");
}
