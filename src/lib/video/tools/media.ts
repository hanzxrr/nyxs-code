// The sound and footage of the edit: how loud it is, what is said, and recordings, music and effects made for it.

import * as edits from "@/lib/video/agentEdits";
import { VideoToolError } from "@/lib/video/agentEdits";
import { transcriptListing } from "@/lib/video/transcript";
import * as ops from "@/lib/video/timelineOps";
import type { Asset, Timeline } from "@/lib/video/timelineSchema";
import { music, proxy, record, type MusicMood, type RecordRequest, waveform } from "@/lib/video/videoApi";
import { targetFor } from "@/lib/video/videoControl";
import { loudness, placeCues, readCues, sfx, SFX_KINDS, soundLibrary } from "@/lib/video/sfxTool";
import { placeMusic, voiceRangesOf } from "@/lib/video/soundPresets";
import { type VideoToolDef, schema } from "./toolDef";
import { compOf, edit, waitedLine, noticeLine, transcriptFor } from "./shared";
import { ensureRuntime, withJob } from "./jobs";

const addAsset = (tl: Timeline, asset: Asset): Timeline => ops.addAssetOnce(tl, asset);

export const MEDIA_TOOLS: VideoToolDef[] = [
  {
    name: "audio_levels",
    description: "Reads how loud a clip's media is over time, in dB per stretch, to find speech, pauses and silence before cutting. It changes nothing: use it instead of probing with remove_silences, and instead of decoding files yourself.",
    inputSchema: schema({ clip_id: { type: "string" }, asset_id: { type: "string" }, buckets: { type: "number", description: "How many stretches, default 60, at most 400." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const assets = t.timeline().assets;
      const clip = input.clip_id !== undefined ? edits.requireClip(compOf(t), input.clip_id).clip : undefined;
      if (clip && clip.type !== "video" && clip.type !== "audio") throw new VideoToolError(`"${clip.id}" is ${clip.type}, which has no sound.`);
      const assetId = clip && "assetId" in clip ? clip.assetId : typeof input.asset_id === "string" ? input.asset_id : "";
      const asset = assets.find((a) => a.id === assetId);
      if (!asset) throw new VideoToolError(`Pass clip_id or asset_id. Assets: ${assets.map((a) => `${a.id} (${a.kind})`).join(", ") || "none"}.`);
      await ensureRuntime(ctx.toolCallId);
      const buckets = Math.max(4, Math.min(400, Math.round(Number(input.buckets) || 60)));
      const peaks = await waveform(t.workspace, t.slug, asset.id, buckets);
      const seconds = (asset.durationInFrames ?? 0) / (asset.fps || compOf(t).fps);
      const step = seconds ? seconds / peaks.length : 0;
      const levels = peaks.map((p) => (p > 0 ? Math.round(20 * Math.log10(p)) : -99));
      return { text: `Peak level of "${asset.name}" in dB, ${peaks.length} stretches${step ? ` of ${step.toFixed(2)} s from the start of the file` : ""} (-99 is silence): ${levels.join(" ")}` };
    },
  },
  {
    name: "transcript",
    description:
      "Reads the speech of the composition from its captions as numbered words, one paragraph per line with its m:ss, the text the Transcript tab shows. It changes nothing: cut the words you want with cut_by_transcript's words ranges.",
    inputSchema: schema({
      captions_clip_id: { type: "string", description: "Its track's transcript; the first track with captions by default." },
      from_word: { type: "integer" },
      to_word: { type: "integer" },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const tr = transcriptFor(compOf(t), input.captions_clip_id);
      const last = tr.words.length - 1;
      const from = Math.max(0, Math.min(last, Math.round(Number(input.from_word) || 0)));
      const to = input.to_word === undefined ? last : Math.max(from, Math.min(last, Math.round(Number(input.to_word))));
      return { text: `Transcript of track "${tr.trackId}" (captions ${tr.clipIds.join(", ")}): ${tr.words.length} words, [index] before each.\n${transcriptListing(tr, from, to)}` };
    },
  },
  {
    name: "proxy",
    description: "Renders a fast low-resolution preview of a range to the cache (not out/), to check motion and timing before a real render.",
    inputSchema: schema({ frame_range: { type: "array", items: { type: "number" } }, height: { type: "number", description: "Default 360." }, fps: { type: "number", description: "Default 12." }, audio: { type: "boolean" } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const p = await withJob(ctx, (jobId) => proxy(t.workspace, t.slug, { compositionId: t.compositionId(), frameRange: input.frame_range as [number, number] | undefined, height: input.height as number | undefined, fps: input.fps as number | undefined, audio: input.audio as boolean | undefined }, jobId));
      return { text: `Preview ready in ${Math.round(p.elapsedMs / 100) / 10} s: ${p.path} (${p.width}x${p.height}, ${p.fps} fps, ${p.frames} frames).${noticeLine(p.notices)}${waitedLine(p.waitedSecs)}` };
    },
  },
  {
    name: "record",
    description:
      "Records a scripted browser session of a site or app (never by hand, and never install Playwright): steps [{type: goto, url} | {type: click|hover, selector|text} | {type: type, text, selector?} | {type: press, key} | {type: scroll, y|selector} | {type: wait, ms|selector|text} | {type: eval, js}]. The video lands in media/ as an asset; events says when each step happened, for placing cuts. Requests other than GET are blocked unless allow_writes names them; routes fakes responses. Add it to the timeline with add_clip or apply.",
    inputSchema: schema(
      {
        steps: { type: "array", items: { type: "object" } },
        viewport: { type: "object", description: "{width, height, scale}." },
        color_scheme: { type: "string", enum: ["light", "dark"] },
        name: { type: "string" },
        fps: { type: "number" },
        cursor: { type: "boolean" },
        allow_writes: { type: "array", items: { type: "string" }, description: "URL globs that may write." },
        routes: { type: "array", items: { type: "object" }, description: "[{url, method?, status?, json?|body?, contentType?}]." },
        init_script: { type: "string" },
        local_storage: { type: "object" },
        forbid_text: { type: "array", items: { type: "string" }, description: "Fails if this text ever shows." },
        dry_run: { type: "boolean", description: "Runs the steps without filming and returns a screenshot of how they end." },
      },
      ["steps"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      const r = await withJob(ctx, (jobId) =>
        record(t.workspace, t.slug, { steps: input.steps, viewport: input.viewport, colorScheme: input.color_scheme, name: input.name, fps: input.fps, cursor: input.cursor, allowWrites: input.allow_writes, routes: input.routes, initScript: input.init_script, localStorage: input.local_storage, forbidText: input.forbid_text, dryRun: input.dry_run } as RecordRequest, jobId),
      );
      const asset = r.asset;
      if (!asset) return { text: `Dry run, nothing filmed. Screenshot of how the steps end: ${r.path}${r.blocked.length ? `\nBlocked requests: ${r.blocked.join(", ")}` : ""}${r.warnings.length ? `\nWarnings: ${r.warnings.join("; ")}` : ""}`, thumbnail: r.path };
      return edit(ctx, (tl) => ({
        timeline: addAsset(tl, asset),
        message: [
          `Recorded asset ${asset.id} "${asset.name}", ${(r.durationSecs ?? 0).toFixed(1)} s at ${r.capturedFps ?? "?"} fps (no clip yet; add it with add_clip or apply).`,
          r.events.length ? `Events: ${r.events.map((e) => `${e.t.toFixed(2)}s ${e.type}${e.label ? ` "${e.label}"` : ""}`).join("; ")}` : "",
          r.blocked.length ? `Blocked requests: ${r.blocked.join(", ")}` : "",
          r.warnings.length ? `Warnings: ${r.warnings.join("; ")}` : "",
        ].filter(Boolean).join("\n"),
      }));
    },
  },
  {
    name: "music",
    description: "Composes a music track for the video (never write your own synth) and puts it on an audio track from frame 0, with volume keyframes ducking under voice_ranges (the \"Voice\" tracks' clips when omitted). mood, duration_seconds (the composition's by default), bpm, cuts: seconds to hit on the beat. Returns its bar lines for placing cuts.",
    inputSchema: schema(
      {
        mood: { type: "string", enum: ["confident", "uplifting", "calm", "tense", "playful", "ambient"] },
        duration_seconds: { type: "number" },
        bpm: { type: "number" },
        cuts: { type: "array", items: { type: "number" }, description: "Seconds of the cuts, for it to land on." },
        voice_ranges: { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[start, end]] in seconds where someone speaks." },
        seed: { type: "number" },
        name: { type: "string" },
        add_markers: { type: "boolean", description: "Also mark its bar lines on the timeline." },
      },
      ["mood"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      await ensureRuntime(ctx.toolCallId);
      const durationSecs = typeof input.duration_seconds === "number" ? input.duration_seconds : comp.durationInFrames / comp.fps;
      // Without voice_ranges it ducks under the "Voice" tracks, as a mood dropped from the media bin does.
      const voiceRanges = Array.isArray(input.voice_ranges) ? (input.voice_ranges as [number, number][]) : voiceRangesOf(comp);
      const m = await withJob(ctx, (jobId) =>
        music(t.workspace, t.slug, { mood: input.mood as MusicMood, durationSecs, bpm: input.bpm as number | undefined, cuts: input.cuts as number[] | undefined, seed: input.seed as number | undefined, voiceRanges, name: input.name as string | undefined }, jobId),
      );
      return edit(ctx, (tl, c, target) => {
        const { clipId, ...r } = placeMusic(tl, c, m, target.playhead(), input.add_markers === true);
        return { ...r, select: [clipId], message: `Added music clip ${clipId} (asset ${m.asset.id}, ${m.bpm} bpm). Bar lines, the clean places to cut, in seconds: ${m.barTimes.slice(0, 80).map((v) => v.toFixed(2)).join(", ")}.${m.warnings.length ? ` Warnings: ${m.warnings.join("; ")}.` : ""}` };
      });
    },
  },
  {
    name: "sfx",
    description: "Makes sound effects and puts them on SFX audio tracks, many in one call, each with its hit exactly on its frame (a whoosh's peak, a riser's end). They are real recordings from the user's sound library, made once with their ElevenLabs key and reused by every project (synthesized when there is no key and no take yet). describe asks for a sound no kind covers, in English words; its kind still sets how loud it sits. They come leveled to sit under a voice; volume trims one. Beds (water, rain, wind, fire, crowd, birds, crickets, sea, leaves, suspense) are backgrounds: give them seconds. Repeats of a kind vary on their own.",
    inputSchema: schema(
      {
        sounds: {
          type: "array",
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: [...SFX_KINDS] },
              frame: { type: "number", description: "Composition frame of the hit (0 to 3 frames before its word)." },
              at_seconds: { type: "number", description: "Instead of frame." },
              seconds: { type: "number", description: "Length, for those that can be longer or shorter." },
              pitch: { type: "number", description: "1 by default; 0.7 is bigger and lower, 1.4 smaller and higher." },
              volume: { type: "number", description: "0 to 2, 1 by default." },
              seed: { type: "number" },
              describe: { type: "string", description: "Only for a sound no kind covers: what it is, in English (\"a wooden ship's mast snapping in a storm\"). Recorded once and kept." },
            },
            required: ["kind"],
          },
        },
        replace: { type: "boolean", description: "First removes the effects this tool placed before, to lay them out again." },
      },
      ["sounds"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const { cues, sounds } = readCues(input.sounds, compOf(t));
      await ensureRuntime(ctx.toolCallId);
      const made = await withJob(ctx, (jobId) => sfx(t.workspace, t.slug, sounds, jobId));
      return edit(ctx, (tl, c, target) => placeCues(tl, c, cues, made, input.replace === true, target.playhead()));
    },
  },
  {
    name: "sound_library",
    description: "The user's sound library, which sfx plays from: list what it has (and the kinds still missing), make the missing takes with the user's ElevenLabs key (kinds to limit it; more: one more take of each), remove takes by id when the user didn't like them. Making spends the user's ElevenLabs credits: only when they asked for it.",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["list", "make", "remove"] },
        kinds: { type: "array", items: { type: "string", enum: [...SFX_KINDS] } },
        more: { type: "boolean" },
        ids: { type: "array", items: { type: "string" } },
      },
      ["action"],
    ),
    readOnly: false,
    run: async (input) => {
      const action = String(input.action ?? "list");
      const r =
        action === "make"
          ? await soundLibrary({ action, kinds: input.kinds as string[] | undefined, more: input.more === true })
          : action === "remove"
            ? await soundLibrary({ action, ids: (input.ids as string[] | undefined) ?? [] })
            : await soundLibrary({ action: "list" });
      if (action === "list") {
        const takes = r.takes ?? [];
        const lines = takes.map((t) => `${t.id} (${t.kind}${t.describe ? `: ${t.describe}` : ""}) ${t.file}`);
        return { text: [`${takes.length} takes in ${r.dir}:`, ...lines, `Missing: ${(r.missing ?? []).join(", ") || "none"}.`].join("\n") };
      }
      if (action === "remove") return { text: `Removed ${(r.removed ?? []).join(", ") || "nothing"}.` };
      return { text: `Made ${(r.made ?? []).length}: ${(r.made ?? []).join(", ") || "none"}.${r.failed?.length ? ` Failed: ${r.failed.join("; ")}.` : ""} In ${r.dir}.` };
    },
  },
  {
    name: "loudness",
    description: "Measures a finished render in out/ (LUFS and peak) and brings the whole mix to target_lufs, in place, without touching the picture: -14 for YouTube, Shorts and TikTok. Run it after render on what will be published.",
    inputSchema: schema(
      {
        path: { type: "string", description: "The render, as render returned it." },
        target_lufs: { type: "number", description: "-14 by default." },
        measure_only: { type: "boolean" },
      },
      ["path"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      const r = await withJob(ctx, (jobId) => loudness(t.workspace, t.slug, { file: String(input.path ?? ""), targetLufs: input.target_lufs as number | undefined, measureOnly: input.measure_only === true }, jobId));
      const was = `${r.before.lufs} LUFS, peak ${r.before.peakDb} dB`;
      return { text: r.after ? `Leveled ${r.path}: was ${was}; now ${r.after.lufs} LUFS, peak ${r.after.peakDb} dB (${r.durationSecs} s).` : `${r.path}: ${was} (${r.durationSecs} s).` };
    },
  },
];
