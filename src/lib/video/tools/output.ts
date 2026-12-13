// Rendering and exporting.

import { invoke } from "@/lib/ipc";
import { reportToolProgress } from "@/lib/toolProgress";
import { cancelRender, getRenderJobs, isRenderActive, startRender, type RenderJob } from "@/components/video/render/renderJobs";
import { buildRenderOptions, CRF, FORMATS, type Quality, type RenderFormat } from "@/components/video/render/renderOptions";
import * as edits from "@/lib/video/agentEdits";
import { VideoToolError } from "@/lib/video/agentEdits";
import { panSourcesFor } from "@/lib/video/panSources";
import { exportStandalone, still } from "@/lib/video/videoApi";
import { logVideoEvent, targetFor, type VideoCallContext } from "@/lib/video/videoControl";
import { type VideoToolResult, type VideoToolDef, type Json, schema } from "./toolDef";
import { compOf, frameArg, inComposition, absolute, wait } from "./shared";
import { ensureRuntime } from "./jobs";
import { renderLine } from "./describe";

/** Waits for a render's end, whatever it comes to; null if it's still going at `until`. */
async function renderEnd(id: string, signal: AbortSignal | undefined, until: number): Promise<RenderJob | null> {
  while (Date.now() < until) {
    const job = getRenderJobs().find((j) => j.id === id);
    if (!job || !isRenderActive(job)) return job ?? null;
    if (signal?.aborted) {
      await cancelRender(id).catch(() => undefined);
      return getRenderJobs().find((j) => j.id === id) ?? null;
    }
    await wait(250);
  }
  return null;
}

const RENDER_WAIT_MS = 10 * 60_000;

/** What the queue's leveling of a finished render left, as a sentence to end the tool's text. */
async function loudnessLine(id: string): Promise<string> {
  const until = Date.now() + 5 * 60_000;
  while (Date.now() < until) {
    const j = getRenderJobs().find((x) => x.id === id);
    if (j?.loudness) {
      const { before, after } = j.loudness;
      return ` Leveled: ${before.lufs.toFixed(1)} → ${(after?.lufs ?? before.lufs).toFixed(1)} LUFS.`;
    }
    if (j?.loudnessError) return ` Could not level it: ${j.loudnessError}`;
    await new Promise((r) => setTimeout(r, 250));
  }
  return " Leveling it is still running: follow it with render_status.";
}

async function startRenderTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  await ensureRuntime(ctx.toolCallId);
  const t = await targetFor(ctx);
  const comp = input.composition !== undefined ? edits.requireComp(t.timeline(), String(input.composition)) : compOf(t);
  const format = String(input.format ?? "h264") as RenderFormat;
  if (!FORMATS.includes(format) || format === "png") throw new VideoToolError(`format must be one of ${FORMATS.filter((f) => f !== "png").join(", ")} (use still for one PNG), got ${JSON.stringify(input.format)}.`);
  const quality = String(input.quality ?? "high") as Quality;
  if (!["high", "medium", "low"].includes(quality)) throw new VideoToolError(`quality must be high, medium or low, got ${JSON.stringify(input.quality)}.`);
  const { inPoint, outPoint } = t.inOut();
  let frameRange: [number, number] | null = null;
  if (Array.isArray(input.frame_range)) {
    const [a, b] = input.frame_range.map(Number);
    if (!(a >= 0 && b >= a && b < comp.durationInFrames)) throw new VideoToolError(`frame_range must be [first, last] inside 0–${comp.durationInFrames - 1}, got ${JSON.stringify(input.frame_range)}.`);
    frameRange = [Math.round(a), Math.round(b)];
  } else if (input.range === "inout") {
    if (inPoint === null && outPoint === null) throw new VideoToolError("There is no in/out range: set it with set_in_out, or pass frame_range.");
    frameRange = [inPoint ?? 0, (outPoint ?? comp.durationInFrames) - 1];
  } else if (input.range === "markers") {
    const marks = comp.markers.map((m) => m.frame).sort((a, b) => a - b);
    if (marks.length < 2) throw new VideoToolError("That takes two markers: the first and last mark the range.");
    frameRange = [marks[0], marks[marks.length - 1]];
  }
  const scale = input.scale === undefined ? 1 : Number(input.scale);
  if (!(scale >= 0.1 && scale <= 4)) throw new VideoToolError(`scale must be between 0.1 and 4, got ${JSON.stringify(input.scale)}.`);
  const outputName = typeof input.output_name === "string" && input.output_name.trim() ? input.output_name.trim() : comp.id;
  const opts = buildRenderOptions({
    format: format as Exclude<RenderFormat, "png">,
    quality,
    scale,
    range: frameRange,
    includeAudio: input.include_audio !== false,
    normalize: input.normalize_lufs === true,
    panSources: panSourcesFor(t.workspace, t.slug),
    compositionId: comp.id,
    outputName,
    gifFps: typeof input.gif_fps === "number" ? input.gif_fps : undefined,
  });
  if (typeof input.crf === "number" && CRF[format]) opts.crf = input.crf;
  const crfIgnored = typeof input.crf === "number" && !CRF[format];
  const crfNote = crfIgnored ? ` crf was ignored: only ${Object.keys(CRF).join(", ")} use it.` : "";
  await t.flush();
  const id = await startRender(t.workspace, t.slug, `${comp.name || comp.id} · ${format}`, opts);
  const started = `Render ${id} started (${comp.id}, ${format}${frameRange ? `, frames ${frameRange[0]}–${frameRange[1]}` : ""}), in the editor's queue.${crfNote}`;
  const leveled = input.normalize_lufs === true ? ", leveled to -14 LUFS when it ends" : "";
  if (input.wait === false) return { text: `${started}${leveled} Follow it with render_status.` };
  const startedAt = Date.now();
  const progress = setInterval(() => {
    const j = getRenderJobs().find((x) => x.id === id);
    if (j && isRenderActive(j)) reportToolProgress(ctx.toolCallId, `${j.stage} ${Math.round(j.progress * 100)}%${j.etaSecs ? ` · ${j.etaSecs} s left` : ""}`);
  }, 500);
  try {
    const end = await renderEnd(id, ctx.signal, startedAt + RENDER_WAIT_MS);
    if (!end) return { text: `${started} Still running after ${RENDER_WAIT_MS / 60_000} minutes: follow it with render_status.` };
    if (end.stage === "cancelled") return { text: `Render ${id} was cancelled.` };
    if (end.stage === "error" || !end.outputPath) {
      logVideoEvent(t.workspace, t.slug, { level: "error", source: "render", message: end.error ?? "no output file" });
      throw new VideoToolError(`Render ${id} failed: ${end.error ?? "no output file"}`);
    }
    // The chip's thumbnail: a third of the way in (frame 0 is often black).
    const [a, b] = frameRange ?? [0, comp.durationInFrames - 1];
    const thumbnail = await still(t.workspace, t.slug, comp.id, Math.round(a + (b - a) / 3)).catch(() => undefined);
    const sound = input.normalize_lufs === true ? await loudnessLine(id) : "";
    return { text: `Rendered "${comp.id}" (${end.totalFrames || comp.durationInFrames} frames, ${format}) in ${Math.round((Date.now() - startedAt) / 1000)} s: ${end.outputPath}${sound}.${crfNote}`, thumbnail };
  } finally {
    clearInterval(progress);
  }
}

export const OUTPUT_TOOLS: VideoToolDef[] = [
  {
    name: "render",
    description:
      "Renders the composition to a file in out/, through the editor's queue, with the render dialog's options, and waits for it (wait: false returns at once; follow it with render_status). Only when the user wants the file: screenshots check frames for free.",
    inputSchema: schema({
      composition: { type: "string", description: "The one shown by default." },
      format: { type: "string", enum: ["h264", "h265", "webm", "prores", "gif"], description: "h264 (.mp4) by default." },
      quality: { type: "string", enum: ["high", "medium", "low"] },
      crf: { type: "number", description: "Exact quality for h264/h265/webm, over quality." },
      scale: { type: "number", description: "Resolution multiplier, 0.5 for a quick draft." },
      range: { type: "string", enum: ["all", "inout", "markers"] },
      frame_range: { type: "array", items: { type: "number" }, description: "[first, last] frame, inclusive." },
      include_audio: { type: "boolean" },
      normalize_lufs: { type: "boolean", description: "Bring the finished mix to -14 LUFS after the render, the level video platforms use; the answer says what was measured before and after. Works for out/ and drafts/." },
      gif_fps: { type: "number" },
      output_name: { type: "string", description: "File name in out/, without extension. A draft or a test starts with \"drafts/\" (drafts/draft-1): it goes to the project's drafts/ folder, which is emptied when the video goes to YouTube. out/ is for finished files." },
      wait: { type: "boolean" },
    }),
    readOnly: false,
    run: startRenderTool,
  },
  {
    name: "render_status",
    description: "The renders of this project: stage, progress and output file. cancel: a render's id stops it.",
    inputSchema: schema({ cancel: { type: "string", description: "The id of a render to cancel." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const mine = getRenderJobs().filter((j) => j.slug === t.slug && j.workspace === t.workspace);
      if (typeof input.cancel === "string") {
        if (!mine.some((j) => j.id === input.cancel)) throw new VideoToolError(`No render "${input.cancel}". Renders: ${mine.map((j) => j.id).join(", ") || "none"}.`);
        await cancelRender(input.cancel);
      }
      const now = getRenderJobs().filter((j) => j.slug === t.slug && j.workspace === t.workspace);
      return { text: now.length ? now.map(renderLine).join("\n") : "No renders in this run of the app." };
    },
  },
  {
    name: "still",
    description: "Saves one frame as out/<output_name>.png, and shows it to you. A picture to compare or decide (an opening, a test) goes to drafts/: output_name \"drafts/<name>\".",
    inputSchema: schema({ frame: { type: "number" }, timecode: { type: "string" }, composition: { type: "string" }, output_name: { type: "string" } }, ["output_name"]),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = input.composition !== undefined ? edits.requireComp(t.timeline(), String(input.composition)) : compOf(t);
      const frame = inComposition(frameArg(input, comp, t.playhead()), comp);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const path = await still(t.workspace, t.slug, comp.id, frame, String(input.output_name));
      const img = await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path, scope: null }).catch(() => null);
      return { text: `Saved frame ${frame} of "${comp.id}": ${path}`, thumbnail: path, ...(img ? { image: { data: img.base64, mediaType: img.mediaType } } : {}) };
    },
  },
  {
    name: "export_standalone",
    description: "Copies the project and the engine into a folder (new or empty), so it runs outside Nyxs with npm install && npx remotion studio.",
    inputSchema: schema({ dest: { type: "string", description: "The folder." } }, ["dest"]),
    readOnly: false,
    run: async ({ dest }, ctx) => {
      const t = await targetFor(ctx);
      await t.flush();
      const out = await exportStandalone(t.workspace, t.slug, absolute(ctx, t.workspace, String(dest ?? "")));
      return { text: `Exported to ${out}.` };
    },
  },
];
