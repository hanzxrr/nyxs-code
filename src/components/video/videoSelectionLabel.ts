import type { Translations } from "@/lib/i18n";
import { selectionSpan, type VideoSelection } from "@/lib/video/editorSelection";

type T = Translations["videoTimeline"];

/** What the selection is, in words: "2 clips", "Marker «Intro»", "In/out", "Frame". */
export function selectionWhat(sel: VideoSelection, t: T): string {
  if (sel.clips.length) return sel.clips.length === 1 ? t.selOneClip : t.selClips.replace("{n}", String(sel.clips.length));
  if (sel.marker) return sel.marker.label ? `${t.marker} «${sel.marker.label}»` : t.marker;
  if (sel.point && (sel.inPoint !== null || sel.outPoint !== null)) return t.selInOut;
  return t.selFrame;
}

/** The frames it covers, written with `format` ("0:04 – 0:07"); empty when it covers none. */
export function selectionWhen(sel: VideoSelection, format: (frame: number, fps: number) => string): string {
  const span = selectionSpan(sel);
  if (!span) return "";
  return span.to === null ? format(span.from, sel.fps) : `${format(span.from, sel.fps)} – ${format(span.to, sel.fps)}`;
}
