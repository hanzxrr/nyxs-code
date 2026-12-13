// Looking at the edit: frames, sheets, the program's checks and a model that watches it.

import { invoke } from "@/lib/ipc";
import { reportToolProgress } from "@/lib/toolProgress";
import { VideoToolError } from "@/lib/video/agentEdits";
import { check, contactSheet, proxy, type CheckFinding, type ContactSheetRequest } from "@/lib/video/videoApi";
import { boundsOf, slowShadersSince, shellOnScreen, targetFor } from "@/lib/video/videoControl";
import { clipLimit, lookPrompt, pickVideoModel, stretchesOf, watchClip, watchSettings } from "@/lib/video/watchTool";
import { type VideoToolDef, schema } from "./toolDef";
import { clip, compOf, frameArg, inComposition, rangeArg, wait, waitedLine, noticeLine } from "./shared";
import { ensureRuntime, withJob } from "./jobs";
import { frames, captureArea, SLOW_CAPTURE_MS, capturePlayer, renderFrame } from "./capture";

const MAX_FINDINGS = 60;

function findingLine(x: CheckFinding): string {
  const at = x.from === x.to ? `frame ${x.from}` : `frames ${x.from}-${x.to}`;
  return `${x.severity} ${x.code}, ${at}${x.shot === undefined || x.to - x.from > 600 ? "" : ` (shot ${x.shot})`}: ${x.what}${x.more ? `, and ${x.more} more at the same time` : ""}`;
}

/** What the directed scenes said about their own plan before a frame was looked at (`direct` of @nyxs/3d). */
export function planText(plan: readonly CheckFinding[] | undefined): string {
  if (!plan?.length) return "";
  const shown = plan.slice(0, MAX_FINDINGS).map(findingLine);
  const left = plan.length - shown.length;
  return `\nThe scenes' own plan says, from their marks and framings (fix these in the plan first: they cost no drawing):\n${shown.join("\n")}${left > 0 ? `\n… and ${left} more` : ""}`;
}

/** What the frames loaded from the asset library, and what it still has to look at before a render. */
function assetsText(assets: { id: string; status?: string; missing?: boolean }[] | undefined): string {
  if (!assets?.length) return "";
  const pending = assets.filter((a) => a.status === "pending").map((a) => a.id);
  const missing = assets.filter((a) => a.missing).map((a) => a.id);
  return [
    `\nAsset library: ${assets.map((a) => a.id).join(", ")}.`,
    pending.length ? `PENDING review (look at their textures and logos, then asset_library review before the render): ${pending.join(", ")}.` : "",
    missing.length ? `NOT in the library (the render can't credit them): ${missing.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export const REVIEW_TOOLS: VideoToolDef[] = [
  {
    name: "screenshot",
    description:
      "Shows you a frame of the composition as an image. With the editor on screen it comes from the live player (this seeks there and pauses it); otherwise, or with source \"render\", Remotion renders the frame from the saved timeline, as an export would (slower). Use it after each meaningful change.",
    inputSchema: schema({
      frame: { type: "number", description: "The frame; the playhead's by default." },
      timecode: { type: "string", description: "Or a timecode: HH:MM:SS:FF, 12.5s." },
      source: { type: "string", enum: ["player", "render"], description: "\"player\" (default) or \"render\"." },
    }),
    readOnly: true,
    image: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      const frame = inComposition(frameArg(input, comp, t.playhead()), comp);
      if (input.source === "render") return renderFrame(t, comp, frame, "", ctx);
      const started = Date.now();
      const shot = await capturePlayer(t, comp, frame).catch(() => null);
      // A freeze is known a moment after it ends: the PC's load is read first.
      if (shot && Date.now() - started > SLOW_CAPTURE_MS) await wait(600);
      const slow = shot && slowShadersSince(t.workspace, t.slug, started);
      if (slow) return { ...shot, text: `${shot.text}\n${slow}` };
      return shot ?? renderFrame(t, comp, frame, ", since the player isn't on screen or is too small to judge", ctx);
    },
  },
  {
    name: "screenshot_editor",
    description: "Shows you the whole Video view as the user sees it (timeline, inspector, player), to check the interface. It needs the editor on screen; for the video's own picture use screenshot.",
    inputSchema: schema({}),
    readOnly: true,
    image: true,
    run: async (_input, ctx) => {
      const t = await targetFor(ctx);
      const shell = shellOnScreen(t);
      if (!shell) throw new VideoToolError("The Video view isn't on screen (the panel is closed, or the user is on another chat). Call open_project to show it; screenshot still works.");
      await frames(2);
      const area = boundsOf(shell.root());
      if (!area) throw new VideoToolError("The Video view takes no room on screen.");
      const shot = await captureArea(area, 1600);
      return { text: `The Video view of "${t.slug}", ${shot.width}x${shot.height}, captured from the app's webview.`, image: { data: shot.data, mediaType: "image/jpeg" } };
    },
  },
  {
    name: "contact_sheet",
    description: "Shows you many frames as ONE image with a timecode on each tile: the way to review a whole edit or a stretch of it (count frames spread over frame_range, exact frames, or per_shot: one of each shot with the words said over it, the storyboard). After check, the frames it drew come at once. Of the composition, saved first, or of a media file (asset_id). Much cheaper than many screenshots. Scenes directed with @nyxs/3d's direct() also say here what their plan gets wrong (someone cut by the edge, hidden, inside the furniture, popping in), before you look.",
    inputSchema: schema({
      count: { type: "number", description: "Default 12." },
      frames: { type: "array", items: { type: "number" }, description: "Exact frames, over count." },
      frame_range: { type: "array", items: { type: "number" }, description: "[first, last]." },
      per_shot: { type: "boolean", description: "One frame of each shot (shots.json, or the scenes and footage in order)." },
      columns: { type: "number" },
      thumb_width: { type: "number" },
      crop: {
        type: "array",
        items: { type: "number" },
        description: "[left, top, right, bottom] as shares 0..1: only that box, drawn from full-size frames. With consecutive `frames` it shows one place frame by frame (something that flickers, a hand, a foot on a seat).",
      },
      asset_id: { type: "string", description: "A media file instead of the composition." },
    }),
    readOnly: true,
    image: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const assetId = typeof input.asset_id === "string" ? input.asset_id : undefined;
      if (assetId) {
        const asset = t.timeline().assets.find((a) => a.id === assetId);
        if (!asset) throw new VideoToolError(`No asset "${assetId}". Assets: ${t.timeline().assets.map((a) => a.id).join(", ") || "none"}.`);
        if (asset.kind !== "video") throw new VideoToolError(`Asset "${assetId}" is a ${asset.kind}: a contact sheet only reads video assets.`);
      }
      const sheet = await withJob(ctx, (jobId) =>
        contactSheet(t.workspace, t.slug, { ...(assetId ? { assetId } : { compositionId: t.compositionId() }), count: input.count, frames: input.frames, frameRange: input.frame_range, perShot: input.per_shot === true, columns: input.columns, thumbWidth: input.thumb_width, crop: input.crop } as ContactSheetRequest, jobId),
      );
      const img = await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path: sheet.path, scope: null });
      return { text: `${sheet.frames.length} frames, ${sheet.width}x${sheet.height}, rendered from the saved timeline: ${sheet.frames.map((f) => `${f.frame} (${f.timecode})`).join(", ")}.${noticeLine(sheet.notices)}${waitedLine(sheet.waitedSecs)}${planText(sheet.plan)}`, image: { data: img.base64, mediaType: img.mediaType }, thumbnail: sheet.path };
    },
  },
  {
    name: "check",
    description:
      "Draws every frame of the composition once and finds faults with a program: heads and hands cut by the edge, captions over a face or left over from the last shot, arms that jump, feet that slide, characters that appear or vanish inside a shot, black, frozen or stray frames, sound that rises at the end, shots too short, too many or all in one place. Faults of characters need the 3D kit (@nyxs/3d). Answers the list and one image of the frames to look at. Run it before looking at a draft frame by frame, and again after fixing. It doesn't see whether the story is understood or a drawing is ugly: that is still looked at.",
    inputSchema: schema({ frame_range: { type: "array", items: { type: "number" }, description: "[first, last]; everything without it." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const range = rangeArg(input, compOf(t));
      const r = await withJob(ctx, (jobId) => check(t.workspace, t.slug, { compositionId: t.compositionId(), frameRange: range }, jobId));
      const count = (s: CheckFinding["severity"]) => r.findings.filter((x) => x.severity === s).length;
      const shown = r.findings.slice(0, MAX_FINDINGS).map(findingLine);
      const left = r.findings.length - shown.length;
      const head = `${r.frames} frames (${r.frameRange[0]} to ${r.frameRange[1]}), ${r.shots} shots, ${r.characters} characters measured, in ${Math.round(r.elapsedMs / 1000)} s.${noticeLine(r.notices)}${waitedLine(r.waitedSecs)}`;
      const body = r.findings.length
        ? `${count("high")} high, ${count("medium")} medium, ${count("low")} low. Each is a place to look at, not always a fault:\n${shown.join("\n")}${left > 0 ? `\n… and ${left} more` : ""}`
        : "Nothing found by the program. Look at it anyway.";
      const img = r.path ? await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path: r.path, scope: null }) : null;
      return {
        text: clip(`${head}\n${body}${img ? `\nThe image has frames ${r.framesShown.join(", ")}.` : ""}${planText(r.plan)}${assetsText(r.assets)}`),
        ...(img ? { image: { data: img.base64, mediaType: img.mediaType }, thumbnail: r.path } : {}),
      };
    },
  },
  {
    name: "second_look",
    description:
      "Has a model that takes video (Qwen, Gemini) WATCH the draft moving and say what looks wrong: movement, things that jump or vanish, moments nobody would understand. Without sound. The draft is sent to that model's company and uses the user's key, so pass only a model the user named for this. Use it once, after check is clean and before showing the draft: it sees what frames don't, but it also makes mistakes, so look at each thing it says before changing anything.",
    inputSchema: schema({
      model: { type: "string", description: "The user's model, as they call it (\"qwen4-max\")." },
      frame_range: { type: "array", items: { type: "number" }, description: "[first, last]; everything without it." },
    }),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const settings = await watchSettings();
      const model = pickVideoModel(settings, input.model);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const comp = compOf(t);
      const parts: string[] = [];
      const stretches = stretchesOf(rangeArg(input, comp), comp.fps);
      for (const [i, s] of stretches.entries()) {
        ctx.signal?.throwIfAborted();
        const p = await withJob(ctx, (jobId) => proxy(t.workspace, t.slug, { compositionId: comp.id, frameRange: [s.from, s.to], height: 720, fps: 10 }, jobId));
        const { size } = await invoke<{ size: number }>("agent_read_video", { path: p.path, maxBytes: clipLimit(model) });
        reportToolProgress(ctx.toolCallId, `${model.apiModel} ${i + 1}/${stretches.length} (${Math.round(size / 1024)} KB)`);
        const said = await watchClip(model, settings, p.path, lookPrompt(comp, s), ctx.signal);
        const start = s.from / comp.fps;
        parts.push(`Seconds ${start.toFixed(1)} to ${((s.to + 1) / comp.fps).toFixed(1)} (frames ${s.from}-${s.to}; add ${start.toFixed(1)} to its times):\n${said || "(no answer)"}`);
      }
      return { text: clip(`${model.apiModel} watched ${stretches.length} stretch${stretches.length === 1 ? "" : "es"} of "${comp.id}" at 720 px, 10 fps, without sound. It can be wrong: look at each one before changing anything.\n\n${parts.join("\n\n")}`) };
    },
  },
];
