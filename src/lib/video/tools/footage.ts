// Cutting footage: speed, silences, reframing, the transcript and captions.

import { reportToolProgress } from "@/lib/toolProgress";
import * as edits from "@/lib/video/agentEdits";
import { VideoToolError, type EditResult } from "@/lib/video/agentEdits";
import { captionsClipFor, insertCaptionsClip, type CaptionsMode } from "@/lib/video/captions";
import { FILLER_WORDS, type FrameRange } from "@/lib/video/cutRanges";
import { cutSilences, framesSeconds, silenceFrames, SILENCE_DEFAULTS, type MediaClip } from "@/lib/video/silences";
import { applyReframe, planReframe, REFRAME_DEFAULTS, REFRAME_SAMPLE_FPS, type ReframeAnalysis, type ReframeMode } from "@/lib/video/reframe";
import { detectFaces } from "@/lib/video/reframeApi";
import { cutTranscriptWords, DEFAULT_WORD_PADDING_MS, phraseWordRanges, wordRangesText, type WordRange } from "@/lib/video/transcript";
import * as ops from "@/lib/video/timelineOps";
import { type Clip, clipEnd } from "@/lib/video/timelineSchema";
import { assetFrame, detectSilences, importMedia, onToolProgress, still } from "@/lib/video/videoApi";
import { targetFor, type VideoCallContext } from "@/lib/video/videoControl";
import { CAPTION_STYLE_IDS, captionStyleById, withCaptionStyle } from "@/lib/video/captionStyles";
import { type VideoToolResult, type VideoToolDef, type Json, schema } from "./toolDef";
import { compOf, frameArg, edit, transcriptFor } from "./shared";
import { ensureRuntime } from "./jobs";

/** Frames of the clip to freeze at, and the picture of its media at that moment. */
async function freezeFrame(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const comp = compOf(t);
  const loc = edits.requireClip(comp, input.clip_id);
  if (loc.clip.type !== "video") throw new VideoToolError(`Only a video clip can freeze; "${loc.clip.id}" is ${loc.clip.type}.`);
  const frame = frameArg(input, comp, t.playhead());
  if (frame < loc.clip.from || frame >= clipEnd(loc.clip)) throw new VideoToolError(`Frame ${frame} isn't inside "${loc.clip.id}" (${loc.clip.from}–${clipEnd(loc.clip)}). Seek there or pass a frame inside it.`);
  const rate = loc.clip.playbackRate ?? 1;
  const secs = (loc.clip.trimStart + (frame - loc.clip.from) * rate) / comp.fps;
  await ensureRuntime(ctx.toolCallId);
  const path = await assetFrame(t.workspace, t.slug, loc.clip.assetId, secs).catch(async () => {
    await t.flush();
    return still(t.workspace, t.slug, comp.id, frame, `${loc.clip.id}-hold-${frame}`);
  });
  const [image] = await importMedia(t.workspace, t.slug, [path]);
  if (!image) throw new VideoToolError("The frozen frame couldn't be imported.");
  const hold = input.hold_frames === undefined ? Math.round(comp.fps * 2) : Math.max(1, Math.round(Number(input.hold_frames)));
  return edit(ctx, (tl, compId) => {
    const r = ops.freezeFrame(tl, compId, loc.clip.id, frame, image, hold);
    if (!r.holdClipId) throw new VideoToolError(`"${loc.clip.id}" couldn't be frozen at frame ${frame}: its track may be locked, or the frame left the clip while this was running.`);
    return { timeline: r.timeline, clipIds: [loc.clip.id, r.holdClipId], select: [r.holdClipId], message: `Froze "${loc.clip.id}" at frame ${frame} for ${hold} frames (image clip ${r.holdClipId}); later clips moved right.` };
  });
}

async function removeSilences(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const comp = compOf(t);
  const media = comp.tracks.flatMap((tr) => (tr.locked ? [] : tr.clips)).filter((c) => c.type === "video" || c.type === "audio");
  const chosen = input.clip_id !== undefined ? edits.requireClip(comp, input.clip_id).clip : media.length === 1 ? media[0] : undefined;
  if (!chosen || (chosen.type !== "video" && chosen.type !== "audio")) {
    throw new VideoToolError(`Pick the video or audio clip with clip_id. Clips: ${media.map((c) => c.id).join(", ") || "none"}.`);
  }
  const threshold = typeof input.threshold_db === "number" ? input.threshold_db : SILENCE_DEFAULTS.thresholdDb;
  const minMs = typeof input.min_silence_ms === "number" ? input.min_silence_ms : SILENCE_DEFAULTS.minMs;
  const paddingMs = typeof input.padding_ms === "number" ? input.padding_ms : SILENCE_DEFAULTS.paddingMs;
  await ensureRuntime(ctx.toolCallId);
  const asset = t.timeline().assets.find((a) => a.id === chosen.assetId);
  const silences = (await detectSilences(t.workspace, t.slug, chosen.assetId, threshold, minMs)) as FrameRange[];
  // The Silence button previews through this same pair (detectSilences then silenceFrames), so
  // its marks and this tool's cut are the same frames for the same settings.
  if (input.preview === true) {
    const compNow = edits.requireComp(t.timeline(), comp.id);
    const clipNow = edits.requireClip(compNow, chosen.id).clip;
    if (clipNow.type !== "video" && clipNow.type !== "audio") return { text: `"${chosen.id}" is no longer video or audio; nothing would be cut.` };
    const ranges = silenceFrames(clipNow as MediaClip, compNow.fps, asset?.fps || compNow.fps, silences, paddingMs);
    if (ranges.length === 0) return { text: `Preview, nothing cut: no silences of ${minMs} ms or more under ${threshold} dB in "${chosen.id}".` };
    return {
      text: `Preview, nothing cut: would remove ${ranges.length} silences (${framesSeconds(ranges, compNow.fps).toFixed(2)} s) from "${chosen.id}" on every unlocked track: frames ${ranges.map(([s, e]) => `${s}–${e}`).join(", ")} (before the cut). With the same threshold_db, min_silence_ms and padding_ms, remove_silences without preview cuts exactly these unless the timeline changes first.`,
    };
  }
  return edit(ctx, (tl, compId) => {
    const c = edits.requireComp(tl, compId);
    const cut = cutSilences(tl, compId, chosen.id, asset?.fps || c.fps, silences, paddingMs);
    if (!cut) return { timeline: tl, message: "That clip is no longer video or audio." };
    if (cut.ranges.length === 0) return { timeline: tl, message: `No silences of ${minMs} ms or more under ${threshold} dB in "${chosen.id}".` };
    return { timeline: cut.timeline, message: `Removed ${cut.ranges.length} silences (${(cut.removedFrames / c.fps).toFixed(2)} s) on every unlocked track: frames ${cut.ranges.map(([s, e]) => `${s}–${e}`).join(", ")} (before the cut).` };
  });
}

/**
 * Turns the composition vertical and follows a face (or the subject, or the center) through the
 * chosen video clips: the same plan the editor's "Reframe to 9:16" dialog makes from the same
 * detection, so the same settings give the same keyframes.
 */
async function reframeVertical(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const tl = t.timeline();
  const comp = compOf(t);
  const videos = comp.tracks.flatMap((tr) => tr.clips).filter((c): c is Extract<Clip, { type: "video" }> => c.type === "video");
  if (!videos.length) throw new VideoToolError("This composition has no video clips: the 9:16 reframe needs one.");
  const asked = Array.isArray(input.clip_ids) ? input.clip_ids.filter((v): v is string => typeof v === "string") : t.selection();
  const clips = asked.length ? videos.filter((c) => asked.includes(c.id)) : [videos[0]];
  if (!clips.length) throw new VideoToolError(`No video clip matches. Video clips: ${videos.map((c) => c.id).join(", ")}.`);
  const mode: ReframeMode = input.follow === "subject" || input.follow === "center" ? input.follow : "face";
  const smoothingMs = typeof input.smoothing_ms === "number" ? Math.max(0, Math.min(3000, input.smoothing_ms)) : REFRAME_DEFAULTS.smoothingMs;
  const zoom = typeof input.zoom === "number" ? Math.round(input.zoom) : REFRAME_DEFAULTS.zoom;
  await ensureRuntime(ctx.toolCallId);
  // One detection per distinct asset, over the union of that asset's clips.
  const ranges = new Map<string, { fromMs: number; toMs: number }>();
  for (const c of clips) {
    const fromMs = (c.trimStart / comp.fps) * 1000;
    const toMs = ((c.trimStart + c.durationInFrames * (c.playbackRate ?? 1)) / comp.fps) * 1000;
    const was = ranges.get(c.assetId);
    ranges.set(c.assetId, was ? { fromMs: Math.min(was.fromMs, fromMs), toMs: Math.max(was.toMs, toMs) } : { fromMs, toMs });
  }
  const analyses = new Map<string, ReframeAnalysis>();
  let tookMs = 0;
  for (const [assetId, range] of ranges) {
    const jobId = `${ctx.toolCallId}-reframe-${analyses.size}`;
    const un = onToolProgress((p) => {
      if (p.jobId === jobId) reportToolProgress(ctx.toolCallId, `Looking for faces${typeof p.progress === "number" ? ` ${Math.round(p.progress * 100)}%` : ""}`);
    });
    try {
      const analysis = await detectFaces(t.workspace, t.slug, { assetId, fromMs: range.fromMs, toMs: range.toMs, fps: REFRAME_SAMPLE_FPS }, jobId);
      analyses.set(assetId, analysis);
      tookMs += analysis.tookMs ?? 0;
    } finally {
      void un.then((fn) => fn());
    }
  }
  const options = { clipIds: clips.map((c) => c.id), mode, smoothingMs, zoom };
  const total = (plan: NonNullable<ReturnType<typeof planReframe>>) => plan.clips.reduce((n, c) => n + c.keyframes.length, 0);
  if (input.preview === true) {
    const plan = planReframe(tl, comp.id, options, analyses);
    if (!plan) throw new VideoToolError("Nothing to reframe: those clips are no longer there.");
    return {
      text: `Preview, nothing changed: would make the composition ${plan.width}×${plan.height} and add ${total(plan)} keyframes to ${plan.clips.length} clip(s) (${plan.clips.map((c) => c.clipId).join(", ")}), following the ${plan.followed}${plan.followed !== mode ? ` (asked for the ${mode}: nothing to follow of that kind)` : ""}, zoom ${plan.zoom}%, smoothing ${smoothingMs} ms. Detection took ${(tookMs / 1000).toFixed(1)} s. With the same settings, reframe without preview applies exactly this unless the timeline changes first.`,
    };
  }
  return edit(ctx, (next, compId) => {
    const plan = planReframe(next, compId, options, analyses);
    if (!plan) return { timeline: next, message: "Nothing to reframe: those clips are no longer there." };
    return {
      timeline: applyReframe(next, compId, plan),
      message: `The composition is now ${plan.width}×${plan.height}; ${plan.clips.length} clip(s) follow the ${plan.followed}${plan.followed !== mode ? ` (asked for the ${mode}, none found)` : ""} with ${total(plan)} keyframes, zoom ${plan.zoom}%: ${plan.clips.map((c) => c.clipId).join(", ")}. Every other clip (captions, titles, footage not reframed) keeps its place relative to the new frame. Detection took ${(tookMs / 1000).toFixed(1)} s.`,
    };
  });
}

function wordRangesArg(value: unknown, count: number): WordRange[] {
  if (!Array.isArray(value)) throw new VideoToolError("words must be a list of [first, last] word indexes from transcript, like [[12, 15], [40, 40]].");
  return value.map((r) => {
    const pair = Array.isArray(r) ? r.map(Number) : [Number(r), Number(r)];
    const [a, b = a] = pair;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= count || b >= count) {
      throw new VideoToolError(`Word range ${JSON.stringify(r)} isn't inside the transcript (indexes 0–${count - 1}): read transcript again, earlier cuts renumber it.`);
    }
    return [a, b] as WordRange;
  });
}

function cutByTranscript(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const given = Array.isArray(input.phrases) ? input.phrases.map(String) : [];
  const phrases = [...given, ...(input.remove_fillers === true ? FILLER_WORDS : [])];
  if (phrases.length === 0 && input.words === undefined) throw new VideoToolError("Give words (index ranges from transcript), phrases to cut, or remove_fillers: true.");
  const padding = typeof input.padding_ms === "number" ? Math.max(0, input.padding_ms) : DEFAULT_WORD_PADDING_MS;
  return edit(ctx, (tl, compId) => {
    const c = edits.requireComp(tl, compId);
    const transcript = transcriptFor(c, input.captions_clip_id);
    const ranges: WordRange[] = input.words !== undefined ? wordRangesArg(input.words, transcript.words.length) : [];
    const hits = phraseWordRanges(transcript.words, phrases, { firstOnly: input.first_only === true });
    ranges.push(...hits.map((h) => h.range));
    if (ranges.length === 0) return { timeline: tl, message: `None of these phrases are in the captions: ${phrases.slice(0, 12).join(", ")}.` };
    const cut = cutTranscriptWords(tl, compId, transcript, ranges, padding);
    const said = wordRangesText(transcript.words, cut.ranges);
    return {
      timeline: cut.timeline,
      message: [
        `Cut ${cut.words} words in ${cut.ranges.length} places, ${(cut.removedFrames / c.fps).toFixed(2)} s in total, on every unlocked track: ${cut.ranges.map(([a, b], i) => `[${a}–${b}] "${said[i]}"`).join("; ")}. Frames removed (before the cut): ${cut.frames.map(([s, e]) => `${s}–${e}`).join(", ")}.`,
        "Word indexes after these changed: read transcript again before cutting more by index.",
      ].join("\n"),
    };
  });
}

async function addCaptions(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const comp = compOf(t);
  const source = edits.requireClip(comp, input.clip_id).clip;
  await ensureRuntime(ctx.toolCallId);
  reportToolProgress(ctx.toolCallId, "Transcribing…");
  // The same style module the Subtitles tab uses, so both build exactly the same clip.
  const def = typeof input.style === "string" && input.style ? captionStyleById(input.style) : undefined;
  if (typeof input.style === "string" && input.style && !def) {
    throw new VideoToolError(`Unknown caption style "${input.style}". List them with library {section: "captions"}; the ids are ${CAPTION_STYLE_IDS.join(", ")}.`);
  }
  const res = await captionsClipFor(t.timeline(), {
    workspace: t.workspace,
    slug: t.slug,
    compositionId: comp.id,
    clipId: source.id,
    language: typeof input.language === "string" && input.language ? input.language : "multi",
    mode: def ? undefined : typeof input.mode === "string" ? (input.mode as CaptionsMode) : undefined,
    signal: ctx.signal,
  });
  const built = def ? withCaptionStyle(res.clip, def, comp) : res.clip;
  return edit(ctx, (tl, compId) => {
    const text = built.captions.map((c) => c.text).join("").trim();
    return {
      timeline: insertCaptionsClip(tl, compId, built),
      clipIds: [built.id],
      select: [built.id],
      message: [
        `Added captions clip "${res.clip.id}" (${res.words} words, frames ${res.clip.from}–${clipEnd(res.clip)}).`,
        res.timing === "estimated" ? "Word times are estimated over the speech (the transcription gave none): check the sync with a screenshot." : "",
        `Transcript: ${text.length > 600 ? `${text.slice(0, 600)}…` : text}`,
      ].filter(Boolean).join("\n"),
    };
  });
}

export const FOOTAGE_TOOLS: VideoToolDef[] = [
  {
    name: "detach_audio",
    description: "Moves a video clip's sound to an audio clip in sync with it, and silences the video clip.",
    inputSchema: schema({ clip_id: { type: "string" }, new_track_name: { type: "string" } }, ["clip_id"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.detachAudio(tl, c, input)),
  },
  {
    name: "freeze_frame",
    description: "Holds one frame of a video clip (the playhead's by default): the clip is cut there, an image of that frame fills hold_frames (2 s by default), and later clips move right.",
    inputSchema: schema({ clip_id: { type: "string" }, frame: { type: "number" }, timecode: { type: "string" }, hold_frames: { type: "number" } }, ["clip_id"]),
    readOnly: false,
    run: freezeFrame,
  },
  {
    name: "set_speed",
    description:
      "Changes a video clip's speed. rate is one fixed speed (0.25 to 4) and the clip's length follows, with later clips on its track moving with it. curve is a speed that changes inside the clip, as [[frame, speed], …] (frames of the clip, 0.25 to 4): the clip keeps its length and plays more or less source, like the editor's speed curve; it needs as many source frames as it consumes, so a clip already near the end of its asset can't slow down further. clear: true removes the curve and brings back the fixed speed.",
    inputSchema: schema(
      {
        clip_id: { type: "string" },
        rate: { type: "number" },
        curve: { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[frame, speed], …], at least two pairs; speed 0.25 to 4." },
        clear: { type: "boolean", description: "Remove the curve." },
      },
      ["clip_id"],
    ),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.setSpeed(tl, c, input)),
  },
  {
    name: "trim_to_in_out",
    description: "Trims the given clips to the in/out range, or, with none given, the whole composition to it (everything is cut and moved to start at 0).",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } } }),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c, t) => {
        const comp = edits.requireComp(tl, c);
        const { inPoint, outPoint } = t.inOut();
        if (inPoint === null && outPoint === null) throw new VideoToolError("There is no in/out range: set it with set_in_out first.");
        const a = inPoint ?? 0;
        const b = outPoint ?? comp.durationInFrames;
        const ids = Array.isArray(input.clip_ids) ? input.clip_ids.map(String) : [];
        for (const id of ids) edits.requireClip(comp, id);
        if (ids.length) return { timeline: ops.trimClipsToRange(tl, c, ids, a, b), clipIds: ids, message: `Trimmed ${ids.join(", ")} to frames ${a}–${b}.` };
        const result: EditResult = { timeline: ops.trimCompositionToRange(tl, c, a, b), message: `Trimmed "${c}" to frames ${a}–${b}, which now start at 0.` };
        t.setInOut(null, null);
        t.setPlayhead(t.playhead() - a);
        return result;
      }),
  },
  {
    name: "remove_silences",
    description:
      "Cuts the silent pauses of a video or audio clip out of EVERY unlocked track, closing the gaps, so captions and music stay in sync (the editor's Remove silences button makes the same cut). preview: true says which frames it would cut and changes nothing, for the user to approve first. Lower padding_ms for a tighter jump cut, raise threshold_db for a noisy room.",
    inputSchema: schema({
      clip_id: { type: "string", description: "Needed when there is more than one video or audio clip." },
      threshold_db: { type: "number", description: "Default -40." },
      min_silence_ms: { type: "number", description: "Shortest pause to cut, default 600." },
      padding_ms: { type: "number", description: "Silence kept each side, default 150." },
      preview: { type: "boolean", description: "Only say what would be cut, and where; change nothing." },
    }),
    readOnly: false,
    run: removeSilences,
  },
  {
    name: "reframe",
    description:
      "Turns the composition into 1080×1920 (a vertical short) and keeps the chosen video clips' face (or subject, or center) in frame with x/y keyframes: the editor's Reframe to 9:16 dialog makes the same plan. preview: true says which keyframes it would add and changes nothing, for the user to approve first. follow: face (a face per shot), subject (movement, when there are no faces) or center. Without a face it falls back to the subject, then the center, and says so.",
    inputSchema: schema({
      clip_ids: { type: "array", items: { type: "string" }, description: "Video clips to follow. The selected ones, or the first video clip." },
      follow: { type: "string", enum: ["face", "subject", "center"], description: "Default face." },
      smoothing_ms: { type: "number", description: "How calm the move is, default 500." },
      zoom: { type: "number", description: "100–140 % on top of the cover crop, default 110." },
      preview: { type: "boolean", description: "Only say what it would do; change nothing." },
    }),
    readOnly: false,
    run: reframeVertical,
  },
  {
    name: "cut_by_transcript",
    description:
      "Cuts spoken words out of EVERY unlocked track by the captions' word times (run captions first), the same cut as selecting them in the editor's Transcript tab and pressing Delete. words: [first, last] index ranges from transcript, exact; phrases: cut wherever they are said; remove_fillers: um, eh… Pass a whole sentence's words as one phrase to remove it.",
    inputSchema: schema({
      words: { type: "array", items: { type: "array", items: { type: "integer" } }, description: "Inclusive [first, last] word indexes from transcript, like [[12, 15]]." },
      phrases: { type: "array", items: { type: "string" } },
      remove_fillers: { type: "boolean" },
      captions_clip_id: { type: "string" },
      first_only: { type: "boolean" },
      padding_ms: { type: "number", description: "Default 40." },
    }),
    readOnly: false,
    run: cutByTranscript,
  },
  {
    name: "captions",
    description:
      "Transcribes a video or audio clip's speech and adds a captions clip over it. style: a ready-made look from the editor's Subtitles tab (library {section: \"captions\"} lists them with what each fits); it sets the fonts, colours and mode, so mode is then ignored. Without style: mode word-highlight (default), karaoke or line; language: a code like \"es\", detected by default. Returns the transcript. Any field, including animation and uppercase, changes later with update_clip {patch}.",
    inputSchema: schema(
      { clip_id: { type: "string" }, language: { type: "string" }, mode: { type: "string", enum: ["word-highlight", "karaoke", "line"] }, style: { type: "string", enum: [...CAPTION_STYLE_IDS] } },
      ["clip_id"],
    ),
    readOnly: false,
    run: addCaptions,
  },
];
