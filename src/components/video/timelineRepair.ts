import { clipEnd, newId, validateTimeline, type Asset, type Clip, type Track } from "@/lib/video/timelineSchema";
import { assetFramesInComp, sliceSpeedCurve } from "@/lib/video/timelineOps";
import { fitSpeedCurve } from "@/lib/video/speedCurve";

/**
 * Fixes the timeline.json mistakes the editor can fix without guessing: clips out of order on a
 * track (sorted by `from`), and clips that overlap on a track (each overlapping clip moves to a
 * new track of the same kind, right above, so nothing is lost or retimed), and video or audio
 * clips that read past the end of their file (a speed or a speed curve that needs more frames
 * than it has): they're shortened to what the file holds, a curve keeping its shape. Returns the
 * repaired document and whether it now validates.
 */
export function repairTimelineJson(text: string): { json: string; ok: boolean; errors: string[] } {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return { json: text, ok: false, errors: [e instanceof Error ? e.message : String(e)] };
  }
  const comps = (doc as { compositions?: unknown }).compositions;
  const assets = (doc as { assets?: unknown }).assets;
  const assetOf = (id: unknown) => (Array.isArray(assets) ? (assets as Asset[]).find((a) => a?.id === id) : undefined);
  if (Array.isArray(comps)) {
    for (const comp of comps as { tracks?: Track[]; fps?: number }[]) {
      if (!Array.isArray(comp.tracks)) continue;
      for (const track of comp.tracks) if (Array.isArray(track?.clips)) track.clips = track.clips.map((c) => fitToSource(c, assetOf, comp.fps ?? 30));
      const out: Track[] = [];
      for (const track of comp.tracks) {
        if (!track || !Array.isArray(track.clips)) {
          out.push(track);
          continue;
        }
        const sorted = [...track.clips].sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
        // Greedy lanes: a clip goes on the first lane where it doesn't overlap.
        const lanes: Clip[][] = [];
        for (const clip of sorted) {
          const lane = lanes.find((l) => clipEnd(l[l.length - 1]) <= clip.from);
          if (lane) lane.push(clip);
          else lanes.push([clip]);
        }
        out.push({ ...track, clips: lanes[0] ?? [] });
        lanes.slice(1).forEach((clips, i) => out.push({ ...track, id: newId("track"), name: `${track.name} ${i + 2}`, clips }));
      }
      comp.tracks = out;
    }
  }
  const json = JSON.stringify(doc, null, 2) + "\n";
  const v = validateTimeline(JSON.parse(json));
  return { json, ok: v.ok, errors: v.ok ? [] : v.errors };
}

/** A video or audio clip shortened to the frames its file has left after the trim. */
function fitToSource(clip: Clip, assetOf: (id: unknown) => Asset | undefined, fps: number): Clip {
  if (!clip || (clip.type !== "video" && clip.type !== "audio")) return clip;
  const available = assetFramesInComp(assetOf(clip.assetId), fps) - (clip.trimStart ?? 0);
  if (!Number.isFinite(available) || available <= 0 || !(clip.durationInFrames > 0)) return clip;
  if (clip.type === "video" && clip.speedCurve) {
    // A curve with points past the clip's end (a clip cut before splits carried curves) keeps
    // only its part under the clip.
    if (clip.speedCurve.points.some((p) => p.frame > clip.durationInFrames - 1)) {
      clip = { ...clip, speedCurve: sliceSpeedCurve(clip.speedCurve, 0, clip.durationInFrames) };
    }
    const fit = fitSpeedCurve(clip.speedCurve!, clip.durationInFrames, Math.floor(available));
    return fit.frames === clip.durationInFrames ? clip : { ...clip, speedCurve: fit.curve, durationInFrames: fit.frames };
  }
  const rate = clip.type === "video" && clip.playbackRate && clip.playbackRate > 0 ? clip.playbackRate : 1;
  const frames = Math.max(1, Math.floor(available / rate));
  return clip.durationInFrames > frames ? { ...clip, durationInFrames: frames } : clip;
}
