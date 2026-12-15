// Where an edit starts: the guide, reading the project, and laying out many changes at once.

import * as edits from "@/lib/video/agentEdits";
import { clipEnd } from "@/lib/video/timelineSchema";
import { noteSeen, targetFor } from "@/lib/video/videoControl";
import { loadVideoGuide } from "@/lib/video/videoSkill";
import { type VideoToolDef, schema } from "./toolDef";
import { clip, compOf, edit } from "./shared";
import { clipLine, snapshotText } from "./describe";

/** The skill, whole or one section ("schema", "remotion", "footage"…). */
function guideText(body: string, topic: unknown): string {
  const sections = body.split(/^(?=## )/m);
  const heads = sections.slice(1).map((s) => s.slice(3, s.indexOf("\n")).trim());
  const wanted = typeof topic === "string" ? topic.trim().toLowerCase() : "";
  if (!wanted) return body;
  const hit = sections.filter((s) => s.startsWith("## ") && s.slice(0, s.indexOf("\n")).toLowerCase().includes(wanted));
  return hit.length ? hit.join("\n") : `No section about "${topic as string}". Sections: ${heads.join("; ")}.`;
}

export const OVERVIEW_TOOLS: VideoToolDef[] = [
  {
    name: "guide",
    description: "How to make videos here: the workflow, the document's schema (clip fields, tracks, keyframes, effects), scenes and Remotion's rules, design and pacing. Read it before your first edit, instead of looking inside the runtime. topic narrows it to a section: \"schema\", \"remotion\", \"3d\" (drawn characters in a 3D world), \"footage\", \"professional\", \"captions\", \"channel\" (what to make next and what the channel learned: read it first for any short), \"shorts\" (the recipe for an animated story short, from the idea to the render).",
    inputSchema: schema({ topic: { type: "string", description: "A section; the whole guide without it." } }),
    readOnly: true,
    run: async ({ topic }) => ({ text: guideText(await loadVideoGuide(), topic) }),
  },
  {
    name: "apply",
    description:
      "Many edits in ONE call, all or nothing, one undo step: the way to lay out a whole edit or change many clips. composition: settings. tracks: [{id?, name, kind, clips: [clip...]}] creates tracks or adds to those with that id; a clip with no from follows the previous one. clips: [{track_id?, ...clip}]. markers: [{frame, label, color}]. changes: [{where, set, unset, shift, delete, ripple}], where selects by ids, type, track_id, text, from, to, animated (true or a path), has (a field). E.g. remove all zooms: {changes: [{where: {animated: \"transform.scale\"}, unset: [\"transform.scale\"]}, {where: {has: \"kenBurns\"}, unset: [\"kenBurns\"]}]}; restyle captions: {changes: [{where: {type: \"captions\"}, set: {style: {fontSize: 64}}}]}. Clip fields are in guide.",
    inputSchema: schema({
      composition: { type: "object", description: "name, width, height, fps, durationInFrames, background." },
      tracks: { type: "array", items: { type: "object" } },
      clips: { type: "array", items: { type: "object" } },
      markers: { type: "array", items: { type: "object" } },
      changes: { type: "array", items: { type: "object" } },
    }),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c, t) => edits.applyEdits(tl, c, input as edits.ApplyInput, t.playhead())),
  },
  {
    name: "snapshot",
    description:
      "Reads the open video project as text: compositions, assets, tracks and clips with their ids and frames, the user's selection (the same \"Video editor selection\" block a message sent with Ask Nyxs carries), playhead, in/out, markers, the user's comments with their state, zoom, panels, player state, unsaved edits and save errors, renders. Start here; edits report what they changed, so you rarely need it again. clip_id returns one clip's full JSON.",
    inputSchema: schema({ clip_id: { type: "string", description: "Return this clip's full JSON." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      noteSeen(ctx, t);
      if (input.clip_id !== undefined) return { text: JSON.stringify(edits.requireClip(compOf(t), input.clip_id).clip, null, 2) };
      return { text: snapshotText(t) };
    },
  },
  {
    name: "find",
    description: "Finds clips of the composition by words (in their text, name, file or id), by type, by track, or by what plays in a frame range.",
    inputSchema: schema({
      query: { type: "string", description: "Words that must all appear. Case doesn't matter." },
      type: { type: "string", description: "video, image, audio, text, shape, scene or captions." },
      from: { type: "number", description: "With to: clips that play within these frames." },
      to: { type: "number", description: "End of the range, exclusive." },
      track_id: { type: "string" },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      const words = String(input.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const a = typeof input.from === "number" ? input.from : 0;
      const b = typeof input.to === "number" ? input.to : Infinity;
      const hits = comp.tracks.flatMap((tr) =>
        tr.clips
          .filter((c) => {
            if (input.type !== undefined && c.type !== input.type) return false;
            if (input.track_id !== undefined && tr.id !== input.track_id) return false;
            if (!(c.from < b && a < clipEnd(c))) return false;
            const text = JSON.stringify({ id: c.id, name: c.name, text: "text" in c ? c.text : undefined, file: "file" in c ? c.file : undefined, captions: "captions" in c ? c.captions.map((x) => x.text).join("") : undefined }).toLowerCase();
            return words.every((w) => text.includes(w));
          })
          .map((c) => `${clipLine(c)} · track ${tr.id}`),
      );
      return { text: clip(hits.length ? hits.join("\n") : `No clips match in "${comp.id}".`) };
    },
  },
];
