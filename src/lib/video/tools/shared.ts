// What the video tools share: reading their arguments, editing the project and wording an answer.

import { formatTimecode, parseTimecode } from "@/components/video/timecode";
import * as edits from "@/lib/video/agentEdits";
import { VideoToolError } from "@/lib/video/agentEdits";
import { transcriptOf, type Transcript } from "@/lib/video/transcript";
import * as ops from "@/lib/video/timelineOps";
import type { Composition } from "@/lib/video/timelineSchema";
import type { RenderNotice } from "@/lib/video/videoApi";
import { runEdit, type VideoCallContext, type VideoTarget } from "@/lib/video/videoControl";
import type { VideoToolResult, Json } from "./toolDef";

const MAX_TEXT = 40_000;
export const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut at ${MAX_TEXT} characters: use find, or pass composition/clip_id)` : text);
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const compOf = (t: VideoTarget): Composition => {
  const comp = ops.getComposition(t.timeline(), t.compositionId());
  if (!comp) throw new VideoToolError(`The project has no composition "${t.compositionId()}".`);
  return comp;
};

/** A frame from `frame` or `timecode`, or `fallback`. */
export function frameArg(input: Json, comp: Composition, fallback?: number): number {
  if (typeof input.timecode === "string") {
    const f = parseTimecode(input.timecode, comp.fps);
    if (f === null) throw new VideoToolError(`"${input.timecode}" isn't a timecode: use HH:MM:SS:FF, MM:SS:FF, SS:FF, 12.5s or a frame number.`);
    return f;
  }
  if (input.frame !== undefined) {
    const f = Number(input.frame);
    if (!Number.isFinite(f) || f < 0) throw new VideoToolError(`frame must be 0 or more, got ${JSON.stringify(input.frame)}.`);
    return Math.round(f);
  }
  if (fallback === undefined) throw new VideoToolError("Pass frame or timecode.");
  return fallback;
}

export function inComposition(frame: number, comp: Composition): number {
  if (frame >= comp.durationInFrames) throw new VideoToolError(`Frame ${frame} is past the end of "${comp.id}", which has frames 0 to ${comp.durationInFrames - 1}.`);
  return frame;
}

export const atTime = (frame: number, fps: number) => `frame ${frame} (${formatTimecode(frame, fps)})`;

/** A review that waited its turn says so: starting another meanwhile only queues it behind. */
export function waitedLine(waitedSecs: number | undefined): string {
  return waitedSecs ? ` It waited ${waitedSecs} s for another render or review on this computer to finish first.` : "";
}

/** What a render, a proxy or a sheet couldn't do on the graphics card, for the agent. */
export function noticeLine(notices: readonly RenderNotice[] | undefined): string {
  const words: Record<RenderNotice, string> = {
    graphicsCpu: "drawn on the CPU (no usable graphics card: slower, same picture)",
    graphicsOnePage: "the graphics card ran short, so it was drawn one frame at a time (slower, same picture)",
    graphicsPlain: "the graphics card ran short of memory, so 3D was drawn without its extra-fine edges",
    graphicsFailed: "the graphics card failed while drawing, so it was drawn on the CPU",
    encoderCpu: "encoded on the CPU (the graphics card can't encode this)",
    encoderFailed: "the graphics card failed to encode, so the CPU did it",
  };
  return notices?.length ? ` Note: ${notices.map((n) => words[n] ?? n).join("; ")}.` : "";
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const absolute = (ctx: VideoCallContext, workspace: string, p: string) =>
  ctx.resolve ? ctx.resolve(p) : /^([A-Za-z]:[\\/]|[\\/])/.test(p) ? p : `${workspace.replace(/[\\/]+$/, "")}/${p}`;

export const edit = (ctx: VideoCallContext, fn: Parameters<typeof runEdit>[1]) => runEdit(ctx, fn).then((text): VideoToolResult => ({ text }));

/** The transcript the Transcript tab shows: the track of `captions_clip_id`, or the first track
 *  with captions. */
export function transcriptFor(c: Composition, captionsClipId: unknown): Transcript {
  let trackId: string | undefined;
  if (captionsClipId !== undefined) {
    const loc = edits.requireClip(c, captionsClipId);
    if (loc.clip.type !== "captions") throw new VideoToolError(`"${loc.clip.id}" is ${loc.clip.type}, not captions.`);
    trackId = loc.track.id;
  }
  const t = transcriptOf(c, trackId);
  if (!t || t.words.length === 0) throw new VideoToolError("There are no captions to cut by: run captions on the clip first.");
  return t;
}

export function rangeArg(input: Json, comp: Composition): [number, number] {
  const last = comp.durationInFrames - 1;
  if (!Array.isArray(input.frame_range)) return [0, last];
  const [a, b] = input.frame_range.map((f) => Math.min(Math.max(0, Math.round(Number(f))), last));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) throw new VideoToolError(`frame_range must be [first, last], got ${JSON.stringify(input.frame_range)}.`);
  return [a, b];
}
