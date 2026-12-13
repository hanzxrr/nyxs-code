// Driving the editor the user sees: its panels, the player, the playhead and the in/out range.

import { fitZoom, HEADER_WIDTH } from "@/components/video/timeline/geometry";
import * as edits from "@/lib/video/agentEdits";
import { VideoToolError } from "@/lib/video/agentEdits";
import * as ops from "@/lib/video/timelineOps";
import { revealClipSection } from "@/lib/video/inspectorFocus";
import { playerOf, shellOf, shellOnScreen, targetFor } from "@/lib/video/videoControl";
import { LIBRARY_SECTIONS, libraryListing, playLibrarySound } from "@/lib/video/libraryTool";
import { LIBRARY_TABS, setLibraryTab, type LibraryTab } from "@/components/video/library/libraryTab";
import { getLanguage } from "@/lib/i18n";
import { getTimelineState, timelineActions, getPlayhead, subscribePlayhead } from "@/lib/video/timelineStore";
import { DEFAULT_SPLIT, clipOf, getCompare, setCompare } from "@/lib/video/compare";
import type { TrackSize } from "@/lib/video/trackHeights";
import { type VideoToolDef, schema } from "./toolDef";
import { compOf, frameArg, atTime, wait } from "./shared";

export const VIEW_TOOLS: VideoToolDef[] = [
  {
    name: "library",
    description:
      "Lists what the editor's media panel offers ready made, by id, with the tool that puts each in the video: sound effects (sfx) and music moods (music), camera moves (keyframe preset), transitions (set_transition), text templates (add_clip template), colour styles (effect style) and caption styles (captions style). Filter by section or a query (an id or a name in English or the user's language). play \"sfx:<kind>\" or \"music:<mood>\" plays it for the user in the editor, as hovering it does; \"stop\" stops it. Use these when they fit; nothing obliges you to.",
    inputSchema: schema({
      section: { type: "string", enum: [...LIBRARY_SECTIONS] },
      category: { type: "string", description: "Only this category of a section, by its id (as the listing shows it)." },
      query: { type: "string" },
      play: { type: "string", description: "\"sfx:thunder\", \"music:calm\" or \"stop\": for the user to hear; you don't hear it." },
    }),
    readOnly: true,
    run: async (input) => {
      if (typeof input.play === "string") return { text: await playLibrarySound(input.play) };
      return { text: await libraryListing(input, getLanguage()) };
    },
  },
  {
    name: "set_view",
    description: "Changes how the editor looks: the composition shown, the media and inspector panels and the media panel's tab, timeline zoom, snapping, track size, the player's zoom, safe areas and grid, and which clip row the inspector shows (the clip menu's Speed entry does the same). Never changes the video.",
    inputSchema: schema({
      composition: { type: "string", description: "Composition id to show." },
      media_panel: { type: "boolean" },
      inspector_panel: { type: "boolean" },
      inspector_section: { type: "string", enum: ["speed"], description: "Opens the inspector on a clip's speed row (its curve, if it has one)." },
      clip_id: { type: "string", description: "With inspector_section: which clip; the selected one by default." },
      timeline_zoom: { description: "Pixels per frame, or \"fit\"." },
      snapping: { type: "boolean" },
      track_size: { type: "string", enum: ["S", "M", "L"] },
      player_zoom: { description: "\"fit\", or 0.5, 1, 2." },
      safe_areas: { type: "boolean" },
      grid: { type: "boolean" },
      media_tab: { type: "string", enum: [...LIBRARY_TABS], description: "Opens this tab of the media panel." },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      if (typeof input.composition === "string") {
        edits.requireComp(t.timeline(), input.composition);
        t.setComposition(input.composition);
      }
      const shell = shellOf(t);
      const wantsEditor = ["media_panel", "inspector_panel", "inspector_section", "timeline_zoom", "snapping", "track_size", "player_zoom", "safe_areas", "grid", "media_tab"].some((k) => input[k] !== undefined);
      if (wantsEditor && !shell) throw new VideoToolError("The project isn't in the Video view right now, so there is no view to change. Call open_project to show it.");
      if (shell) {
        const panels = shell.panels();
        if (typeof input.media_panel === "boolean" && input.media_panel !== panels.bin) shell.togglePanel("bin");
        if (typeof input.inspector_panel === "boolean" && input.inspector_panel !== panels.inspector) shell.togglePanel("inspector");
        if (typeof input.media_tab === "string") {
          if (!(LIBRARY_TABS as readonly string[]).includes(input.media_tab)) throw new VideoToolError(`media_tab must be one of ${LIBRARY_TABS.join(", ")}.`);
          if (!shell.panels().bin) shell.togglePanel("bin");
          setLibraryTab(input.media_tab as LibraryTab);
        }
        if (input.inspector_section !== undefined) {
          const id = typeof input.clip_id === "string" ? input.clip_id : t.selection()[0];
          if (!id) throw new VideoToolError("There is no clip to show in the inspector: select one or pass clip_id.");
          const loc = ops.locateClip(compOf(t), id);
          if (!loc) throw new VideoToolError(`No clip with id "${id}".`);
          if (loc.clip.type !== "video") throw new VideoToolError(`Only video clips have a speed; "${id}" is ${loc.clip.type}.`);
          if (!shell.panels().inspector) shell.togglePanel("inspector");
          revealClipSection(id, "speed");
        }
        if (input.timeline_zoom === "fit") timelineActions.setZoom(fitZoom(compOf(t).durationInFrames, shell.timelineWidth() - HEADER_WIDTH));
        else if (typeof input.timeline_zoom === "number") timelineActions.setZoom(input.timeline_zoom);
        if (typeof input.snapping === "boolean") timelineActions.setSnapping(input.snapping);
        if (typeof input.track_size === "string") timelineActions.setTrackSize(input.track_size as TrackSize);
        const player = input.player_zoom !== undefined || input.safe_areas !== undefined || input.grid !== undefined ? playerOf(t).actions() : null;
        if (player) {
          if (input.player_zoom === "fit" || typeof input.player_zoom === "number") player.setZoom(input.player_zoom);
          if (typeof input.safe_areas === "boolean") player.setSafeAreas(input.safe_areas);
          if (typeof input.grid === "boolean") player.setGrid(input.grid);
        }
      }
      return { text: `View updated. Composition "${t.compositionId()}"${shell ? `, timeline zoom ${Math.round(getTimelineState().zoom * 100) / 100} px/frame` : ""}.` };
    },
  },
  {
    name: "transport",
    description: "Controls playback in the live player: play or pause, and its loop, rate, volume and mute. It needs the project in the view (open_project).",
    inputSchema: schema({
      action: { type: "string", enum: ["play", "pause", "toggle"] },
      loop: { type: "boolean" },
      rate: { type: "number", description: "0.25, 0.5, 1, 1.5, 2 or 4; negative plays backwards." },
      volume: { type: "number", description: "0 to 1." },
      muted: { type: "boolean" },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const player = playerOf(t);
      const a = player.actions();
      if (typeof input.loop === "boolean") a.setLoop(input.loop);
      if (typeof input.rate === "number") {
        if (!input.rate || Math.abs(input.rate) > 4) throw new VideoToolError(`rate must be between -4 and 4 and not 0, got ${input.rate}.`);
        a.setRate(input.rate);
      }
      if (typeof input.volume === "number") {
        if (input.volume < 0 || input.volume > 1) throw new VideoToolError(`volume must be between 0 and 1, got ${input.volume}.`);
        a.setVolume(input.volume);
      }
      if (typeof input.muted === "boolean") a.setMuted(input.muted);
      if (input.action === "play") a.play();
      else if (input.action === "pause") a.pause();
      else if (input.action === "toggle") a.toggle();
      await wait(80);
      const st = player.state();
      const span = getTimelineState();
      const loopSpan = span.inPoint !== null && span.outPoint !== null ? ` (In ${span.inPoint}–Out ${span.outPoint})` : "";
      return { text: `Player ${st.playing ? "playing" : "paused"} at ${atTime(getPlayhead(), compOf(t).fps)}; loop ${st.loop ? `on${loopSpan}` : "off"}, rate ${st.rate}, volume ${st.volume}${st.muted ? " muted" : ""}.` };
    },
  },
  {
    name: "compare",
    description: "Shows the selected clip (or clip_id) on the viewer with its effects on the right and without them on the left, cut by a curtain at `split` (0.25..0.75). Both sides show the same frame. It is the user's own before/after button; turn it off with on: false. Needs the Video view on screen.",
    inputSchema: schema({
      on: { type: "boolean", description: "Default true." },
      clip_id: { type: "string", description: "Default: the one clip selected on the timeline." },
      split: { type: "number", description: "Share of the picture showing the clip without effects, 0.25..0.75. Default 0.5." },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      if (input.on === false) {
        setCompare(null);
        return { text: "Comparison off." };
      }
      if (!shellOnScreen(t)) throw new VideoToolError("The Video view isn't on screen, so there's nothing to compare in: open_project shows it, and the user sees the comparison there.");
      const selected = t.selection();
      const chosen = typeof input.clip_id === "string" ? input.clip_id : selected.length === 1 ? selected[0] : null;
      if (!chosen) throw new VideoToolError(`Select one clip on the timeline first (${selected.length} selected), or pass clip_id.`);
      const clip = clipOf(comp, chosen);
      if (!clip) throw new VideoToolError(`No clip "${chosen}" in "${comp.id}".`);
      const effects = clip.effects?.length ?? 0;
      if (!effects) throw new VideoToolError(`Clip "${chosen}" has no effects: both sides of the curtain would look the same.`);
      setCompare({ clipId: chosen, split: typeof input.split === "number" ? input.split : (getCompare()?.split ?? DEFAULT_SPLIT) });
      const state = getCompare();
      return { text: `Comparing "${chosen}" with and without its ${effects} effect${effects === 1 ? "" : "s"} at ${atTime(t.playhead(), comp.fps)}; the curtain sits at ${Math.round((state?.split ?? DEFAULT_SPLIT) * 100)}% of the viewer.` };
    },
  },
  {
    name: "seek",
    description: "Moves the playhead to a frame or timecode, or by a number of frames (step, which also pauses). Out-of-range frames stop at the ends.",
    inputSchema: schema({
      frame: { type: "number" },
      timecode: { type: "string", description: "HH:MM:SS:FF, MM:SS:FF, SS:FF or 12.5s." },
      step: { type: "number", description: "Frames to move by, negative goes back." },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      if (typeof input.step === "number") {
        if (t.kind === "live") {
          try {
            playerOf(t).actions().pause();
          } catch {
            // No player yet: moving the playhead is all there is to do.
          }
        }
        t.setPlayhead(t.playhead() + input.step);
      } else t.setPlayhead(frameArg(input, comp));
      return { text: `Playhead at ${atTime(t.playhead(), comp.fps)} of ${comp.durationInFrames} frames.` };
    },
  },
  {
    name: "set_in_out",
    description: "Sets or clears the in and out points (the range render's range \"inout\" and trim_to_in_out use). Frames, or null to clear.",
    inputSchema: schema({ in: { description: "In frame, or null." }, out: { description: "Out frame (exclusive), or null." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      const cur = t.inOut();
      const pick = (v: unknown, keep: number | null, name: string) => {
        if (v === undefined) return keep;
        if (v === null) return null;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > comp.durationInFrames) throw new VideoToolError(`${name} must be between 0 and ${comp.durationInFrames}, or null, got ${JSON.stringify(v)}.`);
        return Math.round(n);
      };
      const a = pick(input.in, cur.inPoint, "in");
      const b = pick(input.out, cur.outPoint, "out");
      if (a !== null && b !== null && a >= b) throw new VideoToolError(`in (${a}) must be before out (${b}).`);
      t.setInOut(a, b);
      return { text: `In ${a ?? "–"}, out ${b ?? "–"}.` };
    },
  },
  {
    name: "wait_for_frame",
    description: "While the player plays, waits until the playhead reaches a frame (or playback ends), to look at a moment in real time. It refuses when the player is paused before that frame.",
    inputSchema: schema({ frame: { type: "number" }, timeout_ms: { type: "number", description: "Default 30000, at most 120000." } }, ["frame"]),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const player = playerOf(t);
      const frame = Math.round(Number(input.frame));
      const fps = compOf(t).fps;
      if (getPlayhead() >= frame) return { text: `The playhead is already at ${atTime(getPlayhead(), fps)}.` };
      if (!player.state().playing) throw new VideoToolError(`The player is paused at frame ${getPlayhead()}, before frame ${frame}. Start it with transport {action: "play"}.`);
      const timeout = Math.min(120_000, Number(input.timeout_ms) || 30_000);
      const reached = await new Promise<string>((resolve) => {
        const finish = (text: string) => {
          clearTimeout(timer);
          clearInterval(poll);
          off();
          resolve(text);
        };
        const off = subscribePlayhead((f) => {
          if (f >= frame) finish(`Reached ${atTime(f, fps)}.`);
        });
        const timer = setTimeout(() => finish(`Timed out at ${atTime(getPlayhead(), fps)}, before frame ${frame}.`), timeout);
        const poll = setInterval(() => {
          if (!player.state().playing) finish(`Playback stopped at ${atTime(getPlayhead(), fps)}, before frame ${frame}.`);
        }, 200);
        ctx.signal?.addEventListener("abort", () => finish("Cancelled."), { once: true });
      });
      return { text: reached };
    },
  },
];
